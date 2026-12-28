// Public IDs only. Enabling a destination is a separate release decision.
const providers = {
  ga4: { enabled: true, id: "G-XKNYKLZH02" },
  metrika: { enabled: true, id: "116166607" },
};
const destinations = [];
if (providers.ga4.enabled === true && typeof providers.ga4.id === "string" &&
    /^G-[A-Z0-9]{6,16}$/.test(providers.ga4.id)) {
  destinations.push({ label: "Google Analytics", id: providers.ga4.id, start: google });
}
if (providers.metrika.enabled === true && typeof providers.metrika.id === "string" &&
    /^[1-9][0-9]{0,14}$/.test(providers.metrika.id)) {
  destinations.push({ label: "Яндекс Метрика", id: providers.metrika.id, start: yandex });
}

// These functions run inside separate opaque-origin frames, never in the calculator.
// The parent sends only allowlisted event names.
function google(id, root, load) {
  window.dataLayer = [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag("consent", "default", {
    ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
    analytics_storage: "denied",
  });
  gtag("js", new Date());
  gtag("config", id, {
    send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
    page_location: root, page_referrer: "", page_title: "FinCalc",
  });
  load("https://www.googletagmanager.com/gtag/js?id=" + id);
  return name => gtag("event", name, { send_to: id });
}

function yandex(id, root, load) {
  // Inside the isolated document only: prohibit credential-bearing transports.
  if (!window.fetch) return () => {};
  const request = window.fetch.bind(window);
  const pages = [root, "goal://den-2020.github.io/calculator_open",
    "goal://den-2020.github.io/calculation_complete"];
  window.fetch = (url, options) => {
    const target = new URL(url);
    if (!["https://mc.yandex.ru", "https://mc.yandex.com"].includes(target.origin) ||
        target.pathname !== "/watch/" + id || !pages.includes(target.searchParams.get("page-url")) ||
        options?.body || (options?.method && options.method !== "GET")) {
      return Promise.reject(new Error("Unsupported analytics request"));
    }
    // reachGoal adds page-ref even when init.referrer is empty.
    target.searchParams.delete("page-ref");
    return request(target.href, {
      method: "GET", signal: options?.signal, credentials: "omit",
      referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
    });
  };
  Object.defineProperty(navigator, "sendBeacon", { value: undefined });
  window.XMLHttpRequest = undefined;
  window.ym = function () { (window.ym.a ||= []).push(arguments); };
  window.ym.l = Date.now();
  window.ym(Number(id), "init", {
    url: root, referrer: "", sendTitle: false, defer: true, disableYtm: true,
    accurateTrackBounce: false, trackLinks: false, trackHash: false,
    clickmap: false, webvisor: false, ecommerce: false, childIframe: false,
    disableFormAnalytics: true, disableWebsocket: true,
  });
  load("https://mc.yandex.ru/metrika/tag.js");
  // Automatic goals must also stay off in the counter settings.
  return name => {
    if (name === "page_view") window.ym(Number(id), "hit", root, { referer: "", title: "" });
    else window.ym(Number(id), "reachGoal", name);
  };
}

function receive(start, id, root) {
  let send;
  window.addEventListener("message", event => {
    if (event.source !== window.parent || event.origin !== new URL(root).origin) return;
    if (!["page_view", "calculator_open", "calculation_complete"].includes(event.data)) return;
    send ||= start(id, root, url => {
      const tag = document.createElement("script");
      tag.referrerPolicy = "no-referrer";
      if (url === "https://mc.yandex.ru/metrika/tag.js") tag.crossOrigin = "anonymous";
      tag.src = url;
      document.head.append(tag);
    });
    send(event.data);
  });
}

const base = "https://den-2020.github.io/calc/";
const calculators = ["spot", "perp", "invest", "strategy", "car"].map(name => base + name + ".html");
const page = location.href;
const isCalculator = calculators.includes(page);


function permitted() {
  const dnt = [navigator.doNotTrack, navigator.msDoNotTrack, window.doNotTrack];
  return window.top === window && location.href === page &&
    (isCalculator || page === base || page === base + "index.html") &&
    !navigator.globalPrivacyControl &&
    !dnt.some(value => ["1", "yes", "true"].includes(String(value).toLowerCase()));
}

const copy = {
  en: ["Optional analytics", "Count page views, calculator opens and completed calculations without inputs or results.",
    "Allow", "Decline", "Withdraw consent", "Off", "On"],
  ru: ["Необязательная аналитика", "Считать просмотры страниц, открытия калькулятора и завершённые расчёты без исходных данных и результатов.",
    "Разрешить", "Отказаться", "Отозвать согласие", "Выключена", "Включена"],
  fi: ["Valinnainen analytiikka", "Lasketaan sivun katselut, laskurin avaukset ja valmiit laskelmat ilman syötteitä tai tuloksia.",
    "Salli", "Kieltäydy", "Peru suostumus", "Pois", "Käytössä"],
};

function mount(footer, destination) {
  const key = "fincalc:calc:analytics:v3:" + destination.id;
  const grant = "allow";
  let blocked = false;
  let viewed = false;
  function consent() {
    if (blocked || !permitted()) return false;
    try {
      return localStorage.getItem(key) === grant;
    } catch {
      return false;
    }
  }

  function choose(event, value) {
    if (!event.isTrusted || !permitted()) return;
    blocked = true;
    try {
      localStorage.setItem(key, value);
      blocked = false;
    } catch {
      // If storage is full, remove any earlier grant. Never fall back to an in-memory grant.
      try { localStorage.removeItem(key); } catch {}
    }
    refresh();
  }

  const panel = document.createElement("details");
  const title = document.createElement("summary");
  const description = document.createElement("p");
  const accept = document.createElement("button");
  const decline = document.createElement("button");
  accept.type = decline.type = "button";
  accept.addEventListener("click", event => choose(event, grant));
  decline.addEventListener("click", event => choose(event, "deny"));
  panel.append(title, description, accept, decline);
  footer.append(panel);

  function refresh() {
    const allowed = consent();
    if (!allowed) stop();
    let lang = document.getElementById("lang_select")?.value;
    // Release 927fa5e restores the selector after DOMContentLoaded.
    try { lang = localStorage.getItem("lang") || lang; } catch {}
    const words = Object.hasOwn(copy, lang) ? copy[lang] : copy.en;
    panel.hidden = !permitted();
    title.textContent = destination.label + " · " + words[0] + ": " + words[allowed ? 6 : 5];
    description.textContent = words[1];
    accept.textContent = words[2];
    accept.hidden = allowed;
    decline.textContent = words[allowed ? 4 : 3];
    if (allowed && !viewed && document.visibilityState === "visible") emit("page_view");
  }

  function stop() {
    destination.frame?.remove();
    destination.frame = null;
    destination.ready = null;
  }

  function send(name) {
    const fresh = !destination.frame;
    if (fresh) {
      const frame = document.createElement("iframe");
      const metrika = destination.start === yandex;
      if (metrika) {
        if (!("credentialless" in frame)) return;
        frame.credentialless = true;
      }
      frame.hidden = true;
      frame.setAttribute("sandbox", "allow-scripts");
      frame.referrerPolicy = "no-referrer";
      // Only local function source and validated public constants enter srcdoc.
      const policy = metrika
        ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://mc.yandex.ru/metrika/tag.js; connect-src https://mc.yandex.ru/watch/${destination.id} https://mc.yandex.com/watch/${destination.id}; base-uri https://den-2020.github.io/calc/; form-action 'none'">`
        : "";
      frame.srcdoc = '<!doctype html><meta name="referrer" content="no-referrer">' + policy +
        '<base href="' + base + '"><script>(' + receive + ')(' + destination.start +
        ',"' + destination.id + '","' + base + '")</script>';
      destination.frame = frame;
    }
    const frame = destination.frame;
    function post() {
      if (frame !== destination.frame || !consent() || document.visibilityState !== "visible") return;
      // Mark only after load and a fresh consent check, not while the frame is pending.
      if (name === "page_view") {
        if (viewed) return;
        viewed = true;
      }
      // Sandboxed srcdoc has opaque origin, so target this specific WindowProxy.
      frame.contentWindow?.postMessage(name, "*");
    }
    if (destination.ready === frame) post();
    else frame.addEventListener("load", () => {
      if (destination.frame !== frame) return;
      destination.ready = frame;
      post();
    }, { once: true });
    if (fresh) document.body.append(frame);
  }

  function emit(name) {
    if (document.visibilityState !== "visible") return;
    if (name === "page_view" && viewed) return;
    if (!consent()) return stop();
    try {
      send(name);
    } catch {
      // An optional adapter must never break calculation or retry a past event.
    }
  }

  document.addEventListener("change", event => {
    if (event.target.id === "lang_select") refresh();
  });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) refresh();
  });
  window.addEventListener("pageshow", refresh);
  window.addEventListener("pagehide", stop);
  window.addEventListener("hashchange", refresh);
  window.addEventListener("popstate", refresh);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
    else stop();
  });
  refresh();
  if (isCalculator) {
    // No replay when consent is granted after opening the calculator.
    emit("calculator_open");
  }
  return () => emit("calculation_complete");
}

if (destinations.length && permitted()) {
  const footer = document.querySelector("app-footer .container");
  if (footer) {
    const available = destinations.filter(p => p.start !== yandex ||
      "credentialless" in document.createElement("iframe"));
    const complete = available.map(destination => mount(footer, destination));
    if (isCalculator && complete.length) window.finCalcCompleted = () => complete.forEach(notify => notify());
  }
}
