(() => {
  "use strict";

  const DEFAULT_SETTINGS = {
    blindMode: true,
    hideMap: true,
    hideTimes: true,
    whitelistEnabled: false,
    shuffleCards: true,
    forceNonstop: true,
    forceStarAlliance: true,
    whitelist: []
  };

  const PRICE_REGEX = /(?:€|EUR|\$|USD|CHF|£|GBP)\s*\d|\d[\d.,\s]*\s*(?:€|EUR|\$|USD|CHF|£|GBP)/i;
  const TIME_REGEX = /\b\d{1,2}:\d{2}(?:\s*(?:AM|PM|am|pm))?(?:\s*[–—-]\s*\d{1,2}:\d{2}(?:\s*(?:AM|PM|am|pm))?)?(?:\s*\+\d)?\b/;
  const TIME_RANGE_REGEX = /^(\s*)(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)(\s*[–—-]\s*)(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?(?:\s*\+\d)?)(\s*)$/i;
  const SINGLE_TIME_REGEX = /\b\d{1,2}:\d{2}(?:\s*(?:AM|PM))?(?:\s*\+\d)?\b/i;
  const DURATION_REGEX = /\b\d+\s*(?:Std\.?|h|hr|hrs)(?:\s*\d+\s*(?:Min\.?|m|min))?\b/i;
  const ROUTE_PAIR_REGEX = /\b[A-Z]{3}\s*[–—-]\s*[A-Z]{3}\b/;
  const AIRPORT_NAME_REGEX = /\([A-Z]{3}\)|\b(?:airport|flughafen|aeropuerto|aéroport|aeroporto)\b/i;
  const TRIP_DEST_PHRASE_REGEX = /\b((?:similar\s+)?trips?\s+to|flights?\s+to|ähnliche\s+reisen?\s+nach|reisen?\s+nach|flüge?\s+nach)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s'’-]{1,40}?)(?=\s+(?:usually|typically|are|cost|often|start|from|in|for|on|zwischen|kosten|liegen|sind|ab|im|am)\b|[.,;:!?()]|$)/i;
  const FLIGHT_NUMBER_REGEX = /\b(?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\s?\d{2,4}\b/;
  const AIRCRAFT_LINE_REGEX = /\b(?:airbus|boeing|embraer|bombardier|atr|economy|business|first)\b/i;
  const TEMP_CELL_REGEX = /^-?\d{1,2}\s*°(?:\s*\/\s*-?\d{1,2}\s*°)?\s*[CF]?$/i;
  const QUESTIONS_MARKER_REGEX = /popular\s+questions\s+from\s+google|beliebte\s+fragen|häufig\s+gestellte\s+fragen/i;
  const TEMPS_MARKER_REGEX = /^when\s+to\s+visit$|^beste\s+reisezeit$|hi\s*\/\s*lo|höchst.*tiefst/i;
  const TRAINS_MARKER_REGEX = /trains?\s+to\s+consider|see\s+more\s+train\s+options|züge?\s+als\s+alternative|weitere\s+zugverbindungen/i;
  const AIRLINE_NAME_REGEX = /\b(?:turkish\s+airlines|lufthansa|swiss|austrian|brussels\s+airlines|tap\s+air|aegean|lot\s+polish|\blot\b|croatia\s+airlines|air\s+canada|united|sas|scandinavian|singapore\s+airlines|thai\s+airways|ana|all\s+nippon|asiana|eva\s+air|air\s+china|shenzhen|ethiopian|egyptair|south\s+african|air\s+india|copa|avianca|air\s+new\s+zealand|easyjet|ryanair|wizz\s*air|eurowings|ita\s+airways|\bita\b|klm|air\s+france|british\s+airways|iberia|vueling|finnair|aer\s+lingus|icelandair|norwegian|condor|pegasus|sunexpress|transavia|volotea|discover\s+airlines|air\s+dolomiti|air\s+baltic|air\s+europa|air\s+serbia|tarom|bulgaria\s+air|airlines|airways)\b/i;
  const DATE_RANGE_REGEX = /\b\d{1,2}\.\s*(?:Jan|Feb|Mär|Mrz|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)\.?|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\b/i;
  const AIRPORT_IGNORE = new Set(["EUR", "USD", "CHF", "GBP", "NON", "STD", "MIN", "MAX", "VIA", "UND", "AND", "VON", "NACH", "TOP", "NEU", "NEW", "PRO", "PER"]);

  const DETAIL_GENERIC_HEADINGS = /^(flights?\s+from|flüge?\s+ab|when\s+to\s+visit|beste\s+reisezeit|price|preise?|about\s+these\s+results|explore|entdecken|hotels?|vacation\s+rentals|ferienunterkünfte|things\s+to\s+do|sehenswürdigkeiten|view\s+flights)/i;

  let isDetailView = false;
  let isEnforcingFilters = false;
  let enforcedFiltersForUrl = "";

  let settings = { ...DEFAULT_SETTINGS };
  let lastUrl = location.href;
  let originalTitle = null;
  let observer = null;
  let applyRafId = null;
  let transitionTimer = null;
  let cardOrderMap = new WeakMap();
  let lastCardCount = 0;
  let lastVisibleCount = 0;

  // Sofortiges Boot-Blocking gegen kurzes Aufblitzen der Explore-Karte
  document.documentElement.classList.add("bb-booting");

  function normalizeText(value) {
    return (value || "")
      .toString()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function isExplorePage() {
    return /\/travel\/explore/i.test(location.pathname);
  }

  function isFlightsPage() {
    return /\/travel\/flights/i.test(location.pathname);
  }

  function isBookingComFlightsPage() {
    return (
      /(?:^|\.)booking\.com$/i.test(location.hostname) &&
      (location.hostname.startsWith("flights.") || /\/flights/i.test(location.pathname))
    );
  }

  function isSupportedPage() {
    return isExplorePage() || isFlightsPage() || isBookingComFlightsPage();
  }

  function isBookingPage() {
    if (isBookingComFlightsPage()) return false;
    if (/\/travel\/flights\/booking/i.test(location.pathname)) return true;
    const text = (document.body && document.body.innerText) || "";
    return /\bselected\s+flights\b|\bausgewählte\s+flüge\b/i.test(text);
  }

  function maskAirlinesIn(root) {
    // 1. <img>-Logos
    root.querySelectorAll("img").forEach((img) => {
      if (img.closest(".gm-style") || img.closest(".bb-map-overlay")) return;
      const src = img.getAttribute("src") || "";
      const rect = img.getBoundingClientRect();
      if (
        /airline_logos/i.test(src) ||
        (rect.width >= 14 && rect.width <= 96 && rect.height >= 14 && rect.height <= 96)
      ) {
        img.classList.add("bb-masked-img");
      }
    });

    // 2. CSS background-image & Themeable-Variable Airline-Logos (z. B. --travel-primitives-themeable-image-*)
    root.querySelectorAll("[style*='airline_logos'], [style*='themeable-image']").forEach((el) => {
      if (el.closest(".gm-style") || el.closest(".bb-map-overlay") || el.closest("#bb-status-pill")) return;
      el.classList.add("bb-masked-img");
    });

    root.querySelectorAll("div, span, i").forEach((el) => {
      if (el.closest(".gm-style") || el.closest(".bb-map-overlay") || el.closest("#bb-status-pill")) return;
      if (el.classList.contains("bb-masked-img")) return;
      if (el.dataset.bbBgChecked === "1") return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 16 || rect.width > 56 || rect.height < 16 || rect.height > 56) return;
      if (el.children.length > 0) return;
      el.dataset.bbBgChecked = "1";
      const bg = window.getComputedStyle(el).backgroundImage;
      const bgBefore = window.getComputedStyle(el, "::before").backgroundImage;
      const bgAfter = window.getComputedStyle(el, "::after").backgroundImage;
      if (
        (bg && bg !== "none") ||
        (bgBefore && bgBefore !== "none") ||
        (bgAfter && bgAfter !== "none")
      ) {
        el.classList.add("bb-masked-img");
      }
    });

    // 3. Airline-Namen in Leaf-Elementen UND als reine Textknoten (z. B. "Book with Lufthansa" + Badge)
    root.querySelectorAll("span, div, p, a, h1, h2, h3, h4, button").forEach((el) => {
      if (el.closest(".gm-style") || el.closest(".bb-map-overlay") || el.closest("#bb-status-pill")) return;
      if (el.closest("[data-bb-orig-text]") || el.closest("[data-bb-wrapped-airline]")) return;
      if (el.classList.contains("bb-masked-heading")) return;

      if (el.children.length === 0) {
        const text = (el.textContent || "").trim();
        if (!text || text.length > 80) return;
        if (PRICE_REGEX.test(text)) return;
        if (AIRLINE_NAME_REGEX.test(text)) {
          el.classList.add("bb-masked-text");
        }
        return;
      }

      const textNodes = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE);
      for (const tn of textNodes) {
        const val = (tn.nodeValue || "").trim();
        if (!val || val.length > 80) continue;
        if (PRICE_REGEX.test(val)) continue;
        if (AIRLINE_NAME_REGEX.test(val)) {
          const wrap = document.createElement("span");
          wrap.className = "bb-masked-text";
          wrap.setAttribute("data-bb-wrapped-airline", "true");
          wrap.textContent = tn.nodeValue;
          tn.parentNode.replaceChild(wrap, tn);
        }
      }
    });
  }

  function matchesWhitelist(cityName, whitelist) {
    if (!cityName || !Array.isArray(whitelist) || whitelist.length === 0) {
      return false;
    }
    const normCity = normalizeText(cityName);
    if (!normCity) return false;

    for (const rawEntry of whitelist) {
      const entry = normalizeText(rawEntry);
      if (!entry) continue;
      if (normCity === entry) return true;
      const re = new RegExp(`(?:^|[\\s,;/\\-()])${escapeRegex(entry)}(?:$|[\\s,;/\\-()])`, "i");
      if (re.test(normCity)) return true;
    }
    return false;
  }

  function extractCityFromCard(card) {
    if (card.dataset.bbOrigCity) {
      return card.dataset.bbOrigCity;
    }

    const heading = card.querySelector("h3, h2, [role='heading']");
    if (heading) {
      const text = (heading.textContent || "").trim();
      if (text && !PRICE_REGEX.test(text)) {
        card.dataset.bbOrigCity = text;
        return text;
      }
    }

    // Fallback: erste sinnvolle Textzeile ohne Preis / Zeit / Datum
    const lines = (card.innerText || "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (
        PRICE_REGEX.test(line) ||
        TIME_REGEX.test(line) ||
        DURATION_REGEX.test(line) ||
        DATE_RANGE_REGEX.test(line) ||
        /^(nonstop|\d+\s*stopp?s?|direktflug|ab|from)$/i.test(line)
      ) {
        continue;
      }
      if (line.length >= 2 && line.length <= 60) {
        card.dataset.bbOrigCity = line;
        return line;
      }
    }

    return "";
  }

  function getExploreCardImageNodes(root) {
    const imgs = Array.from(root.querySelectorAll("img")).filter((img) => {
      if (img.closest(".gm-style")) return false;
      const rect = img.getBoundingClientRect();
      return rect.width >= 48 && rect.height >= 40;
    });

    const bgDivs = Array.from(root.querySelectorAll("div, span")).filter((el) => {
      if (el.closest(".gm-style")) return false;
      const bg = el.style && el.style.backgroundImage;
      if (!bg || bg === "none") return false;
      const rect = el.getBoundingClientRect();
      return rect.width >= 48 && rect.height >= 40;
    });

    return [...imgs, ...bgDivs];
  }

  function findCardAncestorForImage(mediaEl) {
    let node = mediaEl.parentElement;
    for (let depth = 0; depth < 8 && node && node !== document.body; depth += 1) {
      const rect = node.getBoundingClientRect();
      if (rect.width > window.innerWidth * 0.65 || rect.height > 360) {
        break;
      }
      const text = node.innerText || "";
      if (PRICE_REGEX.test(text) && rect.height >= 55) {
        // Prüfen, dass wir nicht schon den Listen-Container mit mehreren Karten erwischt haben
        const mediaCount = getExploreCardImageNodes(node).length;
        if (mediaCount <= 2) {
          return node;
        }
        break;
      }
      node = node.parentElement;
    }
    return null;
  }

  function getExploreCards() {
    // 1. Klassische <li>-Karten prüfen
    const liCandidates = Array.from(document.querySelectorAll("li")).filter((li) => {
      if (li.closest(".gm-style")) return false;
      if (!li.querySelector("img")) return false;
      const text = li.innerText || "";
      return PRICE_REGEX.test(text);
    });

    if (liCandidates.length > 0) {
      return liCandidates.filter(
        (el) => !liCandidates.some((other) => other !== el && el.contains(other))
      );
    }

    // 2. Fallback für <div>-basierte Explore-Karten (über Vorschaubild + Preis)
    const found = new Set();
    const mediaNodes = getExploreCardImageNodes(document);
    for (const media of mediaNodes) {
      const card = findCardAncestorForImage(media);
      if (card) {
        found.add(card);
      }
    }

    const candidates = Array.from(found);
    return candidates.filter(
      (el) => !candidates.some((other) => other !== el && el.contains(other))
    );
  }

  function findCityElementInCard(card, cityName) {
    const heading = card.querySelector("h3, h2, [role='heading']");
    if (heading) return heading;

    if (!cityName) return null;
    const normCity = normalizeText(cityName);
    const leaves = Array.from(card.querySelectorAll("div, span, a, p")).filter(
      (el) => el.children.length === 0
    );
    for (const el of leaves) {
      const text = (el.textContent || "").trim();
      if (text && normalizeText(text) === normCity) {
        return el;
      }
    }
    return null;
  }

  function getFlightResultCards() {
    const main = document.querySelector("[role='main']") || document.body;
    const candidates = Array.from(main.querySelectorAll("li")).filter((li) => {
      const text = li.innerText || "";
      return PRICE_REGEX.test(text) && (TIME_REGEX.test(text) || DURATION_REGEX.test(text));
    });

    return candidates.filter(
      (el) => !candidates.some((other) => other !== el && el.contains(other))
    );
  }

  function saveAndMaskAttr(el, attr, replacement) {
    const dataKey = `bbOrig_${attr}`;
    if (!el.hasAttribute(`data-${dataKey}`)) {
      if (el.hasAttribute(attr)) {
        el.setAttribute(`data-${dataKey}`, el.getAttribute(attr));
      } else {
        return;
      }
    }
    el.setAttribute(attr, replacement);
  }

  function restoreAttr(el, attr) {
    const dataKey = `data-bbOrig_${attr}`;
    if (el.hasAttribute(dataKey)) {
      el.setAttribute(attr, el.getAttribute(dataKey));
      el.removeAttribute(dataKey);
    }
  }

  function maskCardTextNodes(card, mode) {
    // mode: { maskTimes: boolean, maskRoutes: boolean }
    const candidates = card.querySelectorAll("span, div");
    for (const el of candidates) {
      if (el.closest("[data-bb-orig-text]")) continue;
      if (el.classList.contains("bb-masked-heading")) continue;
      const text = (el.textContent || "").trim();
      if (!text || text.length > 100) continue;
      if (PRICE_REGEX.test(text)) continue;

      // Auch Elemente mit 1-2 Kind-Spans maskieren, wenn es ein reiner Flughafenname + "(BUD)" ist
      if (el.children.length > 0) {
        if (
          mode.maskRoutes &&
          el.children.length <= 2 &&
          AIRPORT_NAME_REGEX.test(text) &&
          !TIME_REGEX.test(text) &&
          !DURATION_REGEX.test(text)
        ) {
          el.classList.add("bb-masked-text");
        }
        continue;
      }

      let shouldMask = false;

      if (mode.maskTimes) {
        if (TIME_REGEX.test(text) || DURATION_REGEX.test(text)) {
          shouldMask = true;
        }
      }

      if (mode.maskRoutes && !shouldMask) {
        // 3-stellige IATA-Codes, Streckenkürzel ("FRA–FCO"), Flughafennamen ("... (FCO)") und Flugnummern ("U2 2994")
        if (
          ROUTE_PAIR_REGEX.test(text) ||
          AIRPORT_NAME_REGEX.test(text) ||
          (FLIGHT_NUMBER_REGEX.test(text) && !DATE_RANGE_REGEX.test(text)) ||
          (AIRCRAFT_LINE_REGEX.test(text) && text.includes("·")) ||
          (/^[A-Z]{3}$/.test(text) && !AIRPORT_IGNORE.has(text))
        ) {
          shouldMask = true;
        }
      }

      if (shouldMask) {
        el.classList.add("bb-masked-text");
      } else {
        el.classList.remove("bb-masked-text");
      }
    }
  }

  function maskAirportTextNodes(card) {
    const containers = card.querySelectorAll("div, span");
    for (const el of containers) {
      if (el.closest("[data-bb-orig-text]")) continue;
      if (el.closest("[data-bb-wrapped-airport]")) continue;
      const fullText = el.textContent || "";
      if (!AIRPORT_NAME_REGEX.test(fullText)) continue;

      const textNodes = Array.from(el.childNodes).filter(
        (n) => n.nodeType === Node.TEXT_NODE
      );
      for (const tn of textNodes) {
        const val = (tn.nodeValue || "").trim();
        if (!val || val.length < 3) continue;
        if (PRICE_REGEX.test(val) || TIME_REGEX.test(val)) continue;
        if (AIRPORT_NAME_REGEX.test(val) || /\([A-Z]{3}\)/.test(fullText)) {
          const wrap = document.createElement("span");
          wrap.className = "bb-masked-text";
          wrap.setAttribute("data-bb-wrapped-airport", "true");
          wrap.textContent = tn.nodeValue;
          tn.parentNode.replaceChild(wrap, tn);
        }
      }
    }
  }

  function maskTripDestinationPhrases(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let current;
    while ((current = walker.nextNode())) {
      const parent = current.parentElement;
      if (!parent) continue;
      if (
        parent.closest(".gm-style") ||
        parent.closest(".bb-map-overlay") ||
        parent.closest("#bb-status-pill") ||
        parent.closest("[data-bb-wrapped-dest]") ||
        parent.closest("[data-bb-orig-text]")
      ) {
        continue;
      }
      if (parent.tagName === "SCRIPT" || parent.tagName === "STYLE") continue;
      if (TRIP_DEST_PHRASE_REGEX.test(current.nodeValue || "")) {
        nodes.push(current);
      }
    }

    for (const tn of nodes) {
      const text = tn.nodeValue || "";
      const match = text.match(TRIP_DEST_PHRASE_REGEX);
      if (!match || match.index === undefined) continue;

      const prefix = match[1];
      const dest = match[2];
      const startOfDest = match.index + prefix.length + match[0].slice(prefix.length).indexOf(dest);
      const before = text.slice(0, startOfDest);
      const after = text.slice(startOfDest + dest.length);

      const frag = document.createDocumentFragment();
      if (before) frag.appendChild(document.createTextNode(before));
      const wrap = document.createElement("span");
      wrap.className = "bb-masked-text";
      wrap.setAttribute("data-bb-wrapped-dest", "true");
      wrap.textContent = dest;
      frag.appendChild(wrap);
      if (after) frag.appendChild(document.createTextNode(after));

      tn.parentNode.replaceChild(frag, tn);
    }
  }

  function clearMaskingInside(root) {
    root.querySelectorAll("[data-bb-wrapped-airport], [data-bb-wrapped-airline], [data-bb-wrapped-dest]").forEach((el) => {
      const parent = el.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(el.textContent || ""), el);
        parent.normalize();
      }
    });
    root.querySelectorAll("[data-bb-orig-text]").forEach((el) => {
      el.textContent = el.getAttribute("data-bb-orig-text");
      el.removeAttribute("data-bb-orig-text");
    });
    root.querySelectorAll(".bb-masked-img").forEach((el) => el.classList.remove("bb-masked-img"));
    root.querySelectorAll("[data-bb-bg-checked]").forEach((el) => delete el.dataset.bbBgChecked);
    root.querySelectorAll(".bb-section-hidden").forEach((el) => el.classList.remove("bb-section-hidden"));
    root.querySelectorAll(".bb-masked-heading").forEach((el) => {
      el.classList.remove("bb-masked-heading");
      el.removeAttribute("data-bb-label");
    });
    root.querySelectorAll(".bb-masked-text").forEach((el) => el.classList.remove("bb-masked-text"));
    root.querySelectorAll("[data-bbOrig_aria-label]").forEach((el) => restoreAttr(el, "aria-label"));
    root.querySelectorAll("[data-bbOrig_title]").forEach((el) => restoreAttr(el, "title"));
  }

  function updateDocumentTitle() {
    if (settings.blindMode && isSupportedPage()) {
      if (originalTitle === null) {
        originalTitle = document.title;
      }
      if (document.title !== "Blind Booking – Überraschungsziel") {
        document.title = "Blind Booking – Überraschungsziel";
      }
    } else if (originalTitle !== null) {
      document.title = originalTitle;
      originalTitle = null;
    }
  }

  function updateMapOverlay() {
    const gmNodes = Array.from(document.querySelectorAll(".gm-style"));
    const shouldHide = settings.blindMode && settings.hideMap && isExplorePage();

    if (!shouldHide) {
      document.querySelectorAll(".bb-map-overlay").forEach((el) => el.remove());
      document.querySelectorAll(".bb-map-blurred").forEach((el) => el.classList.remove("bb-map-blurred"));
      document.querySelectorAll(".bb-map-container").forEach((el) => el.classList.remove("bb-map-container"));
      return;
    }

    for (const gm of gmNodes) {
      gm.classList.add("bb-map-blurred");
      const container = gm.parentElement;
      if (!container) continue;
      container.classList.add("bb-map-container");

      if (!container.querySelector(".bb-map-overlay")) {
        const overlay = document.createElement("div");
        overlay.className = "bb-map-overlay";
        overlay.innerHTML = `
          <span class="bb-map-overlay-badge">Blind Mode aktiv</span>
          <p class="bb-map-overlay-title">Karte ausgeblendet</p>
          <p class="bb-map-overlay-sub">
            Die Position der Pins verrät sonst sofort das Reiseziel.
            Wähle einfach links eines deiner freigegebenen Ziele aus.
          </p>
        `;
        container.appendChild(overlay);
      }
    }
  }

  function updateDestinationInputs() {
    const inputs = Array.from(
      document.querySelectorAll("input[aria-label], input[placeholder]")
    ).filter((input) => {
      const meta = `${input.getAttribute("aria-label") || ""} ${input.getAttribute("placeholder") || ""}`;
      return /wohin|ziel|where to|destination/i.test(meta);
    });

    for (const input of inputs) {
      if (settings.blindMode && isFlightsPage()) {
        input.classList.add("bb-masked-input");
      } else {
        input.classList.remove("bb-masked-input");
      }
    }
  }

  function ensureEmptyNotice(listParent, show, message) {
    if (!listParent) return;
    let notice = listParent.querySelector(".bb-empty-notice");
    if (!show) {
      if (notice) notice.remove();
      return;
    }
    if (!notice) {
      notice = document.createElement("div");
      notice.className = "bb-empty-notice";
      listParent.prepend(notice);
    }
    notice.textContent = message;
  }

  function updateExploreList() {
    const cards = getExploreCards();
    lastCardCount = cards.length;
    if (cards.length === 0) {
      lastVisibleCount = 0;
      document.querySelectorAll(".bb-empty-notice").forEach((el) => el.remove());
      return;
    }

    const parent = cards[0].parentElement;
    if (parent) {
      if (settings.blindMode && settings.shuffleCards) {
        if (!parent.dataset.bbOrigDisplay) {
          parent.dataset.bbOrigDisplay = parent.style.display || "";
          parent.dataset.bbOrigFlexDir = parent.style.flexDirection || "";
        }
        parent.style.display = "flex";
        parent.style.flexDirection = "column";
      } else if (parent.dataset.bbOrigDisplay !== undefined) {
        parent.style.display = parent.dataset.bbOrigDisplay;
        parent.style.flexDirection = parent.dataset.bbOrigFlexDir;
        delete parent.dataset.bbOrigDisplay;
        delete parent.dataset.bbOrigFlexDir;
      }
    }

    let visibleIndex = 0;
    const whitelistActive = settings.whitelistEnabled;

    for (const card of cards) {
      const city = extractCityFromCard(card);
      const allowed = !whitelistActive || matchesWhitelist(city, settings.whitelist);

      if (!allowed) {
        card.classList.add("bb-card-hidden");
        continue;
      }

      card.classList.remove("bb-card-hidden");
      visibleIndex += 1;

      if (settings.blindMode && settings.shuffleCards) {
        if (!cardOrderMap.has(card)) {
          cardOrderMap.set(card, Math.floor(Math.random() * 10000));
        }
        card.style.order = String(cardOrderMap.get(card));
      } else {
        card.style.order = "";
      }

      if (settings.blindMode) {
        // Vorschaubilder maskieren (<img> und background-image Divs)
        card.querySelectorAll("img").forEach((img) => {
          img.classList.add("bb-masked-img");
        });
        card.querySelectorAll("div, span").forEach((el) => {
          if (el.style && el.style.backgroundImage && el.style.backgroundImage !== "none") {
            el.classList.add("bb-masked-img");
          }
        });

        // Stadtname / Überschrift maskieren
        const heading = findCityElementInCard(card, city);
        if (heading) {
          heading.classList.add("bb-masked-heading");
          heading.setAttribute("data-bb-label", `Überraschung #${visibleIndex}`);
        }

        // Tooltips / aria-labels neutralisieren
        if (card.hasAttribute("aria-label") || card.hasAttribute("data-bbOrig_aria-label")) {
          saveAndMaskAttr(card, "aria-label", `Überraschungsziel ${visibleIndex}`);
        }
        if (card.hasAttribute("title") || card.hasAttribute("data-bbOrig_title")) {
          saveAndMaskAttr(card, "title", `Überraschungsziel ${visibleIndex}`);
        }
        card.querySelectorAll("[aria-label], [title]").forEach((el) => {
          const origAria = el.getAttribute("data-bbOrig_aria-label") || el.getAttribute("aria-label") || "";
          const origTitle = el.getAttribute("data-bbOrig_title") || el.getAttribute("title") || "";
          if (city && (normalizeText(origAria).includes(normalizeText(city)) || normalizeText(origTitle).includes(normalizeText(city)))) {
            if (el.hasAttribute("aria-label") || el.hasAttribute("data-bbOrig_aria-label")) {
              saveAndMaskAttr(el, "aria-label", `Überraschungsziel ${visibleIndex}`);
            }
            if (el.hasAttribute("title") || el.hasAttribute("data-bbOrig_title")) {
              saveAndMaskAttr(el, "title", `Überraschungsziel ${visibleIndex}`);
            }
          }
        });

        // Zeiten & Dauer innerhalb der Karte maskieren
        maskCardTextNodes(card, {
          maskTimes: settings.hideTimes,
          maskRoutes: true
        });
      } else {
        clearMaskingInside(card);
      }
    }

    lastVisibleCount = visibleIndex;

    if (whitelistActive && visibleIndex === 0) {
      const msg =
        settings.whitelist.length === 0
          ? "Deine Ziel-Whitelist ist noch leer. Öffne das Extension-Popup und trage die erlaubten Städte ein (oder deaktiviere den Whitelist-Filter)."
          : `Keines der ${cards.length} gefundenen Ziele auf dieser Ansicht passt zur Whitelist (${settings.whitelist.length} Einträge).`;
      ensureEmptyNotice(parent, true, msg);
    } else {
      ensureEmptyNotice(parent, false, "");
    }
  }

  function detectFlightLegType() {
    const main = document.querySelector("[role='main']") || document.body;
    const markers = Array.from(main.querySelectorAll("h1, h2, h3, [role='heading'], div, span"))
      .filter((el) => el.children.length === 0)
      .slice(0, 120);

    for (const el of markers) {
      const text = (el.textContent || "").trim();
      if (!text || text.length > 60) continue;
      if (/\b(?:returning\s+(?:flights?|options?)|return\s+(?:flights?|options?)|rückflüg?e?|rückflug)\b/i.test(text) || /^return\s*[·•]/i.test(text)) {
        return "return";
      }
      if (/\b(?:departing\s+(?:flights?|options?)|departure\s+(?:flights?|options?)|hinflüg?e?|hinflug)\b/i.test(text) || /^departure\s*[·•]/i.test(text)) {
        return "outbound";
      }
    }

    return "unknown";
  }

  function applyPartialTimeRange(el, legType) {
    if (el.hasAttribute("data-bb-orig-text")) return;
    const text = el.textContent || "";
    const match = text.match(TIME_RANGE_REGEX);
    if (!match) return;

    const [, lead, startTime, sep, endTime, trail] = match;
    el.setAttribute("data-bb-orig-text", text);
    el.classList.remove("bb-masked-text");
    el.textContent = "";

    if (lead) el.appendChild(document.createTextNode(lead));

    const startSpan = document.createElement("span");
    startSpan.textContent = startTime;
    if (legType !== "outbound") {
      startSpan.classList.add("bb-masked-text");
    }
    el.appendChild(startSpan);

    el.appendChild(document.createTextNode(sep));

    const endSpan = document.createElement("span");
    endSpan.textContent = endTime;
    if (legType !== "return") {
      endSpan.classList.add("bb-masked-text");
    }
    el.appendChild(endSpan);

    if (trail) el.appendChild(document.createTextNode(trail));
  }

  function applySmartFlightTimes(card, legType) {
    if (!settings.hideTimes) return;

    // 1. Zeitbereiche in einem einzelnen Knoten aufteilen (z. B. "10:15 – 12:05")
    const rangeCandidates = Array.from(card.querySelectorAll("span, div")).filter(
      (el) => el.children.length === 0 && !el.hasAttribute("data-bb-orig-text")
    );
    for (const el of rangeCandidates) {
      const text = (el.textContent || "").trim();
      if (TIME_RANGE_REGEX.test(text)) {
        applyPartialTimeRange(el, legType);
      }
    }

    // 2. Einzelne Zeit-Elemente (z. B. separate Spans oder aufgeklappte Timeline)
    const timeNodes = Array.from(card.querySelectorAll("span, div")).filter((el) => {
      if (el.children.length > 0) return false;
      if (el.closest("[data-bb-orig-text]")) return false;
      const text = (el.textContent || "").trim();
      if (!text || text.length > 24) return false;
      if (DURATION_REGEX.test(text) || PRICE_REGEX.test(text)) return false;
      return SINGLE_TIME_REGEX.test(text);
    });

    timeNodes.forEach((el, idx) => {
      const aria = `${el.getAttribute("data-bbOrig_aria-label") || el.getAttribute("aria-label") || ""} ${
        el.parentElement
          ? el.parentElement.getAttribute("data-bbOrig_aria-label") || el.parentElement.getAttribute("aria-label") || ""
          : ""
      }`;

      let role = null;
      if (/departure\s*time|abflugzeit|departs/i.test(aria)) {
        role = "departure";
      } else if (/arrival\s*time|ankunftszeit|arrives/i.test(aria)) {
        role = "arrival";
      } else if (timeNodes.length >= 2 && timeNodes.length % 2 === 0) {
        // Paarweise Zuordnung: 0 = Abflug, 1 = Ankunft (gilt auch bei Header + Timeline)
        role = idx % 2 === 0 ? "departure" : "arrival";
      } else if (idx === 0) {
        role = "departure";
      }

      const shouldShow =
        (legType === "outbound" && role === "departure") ||
        (legType === "return" && role === "arrival");

      if (shouldShow) {
        el.classList.remove("bb-masked-text");
      } else {
        el.classList.add("bb-masked-text");
      }
    });
  }

  function hideTrainsSectionOnFlights() {
    const main = document.querySelector("[role='main']") || document.body;
    if (!settings.blindMode) {
      main.querySelectorAll(".bb-section-hidden").forEach((el) => el.classList.remove("bb-section-hidden"));
      return;
    }

    const leaves = Array.from(main.querySelectorAll("h1, h2, h3, h4, div, span, p, button, a")).filter(
      (el) => el.children.length === 0 && !el.closest(".bb-section-hidden")
    );
    for (const el of leaves) {
      const text = (el.textContent || "").trim();
      if (!text || text.length > 100) continue;
      if (TRAINS_MARKER_REGEX.test(text)) {
        let section = el;
        let current = el.parentElement;
        for (let depth = 0; depth < 6 && current && current !== main && current !== document.body; depth += 1) {
          const ct = current.innerText || "";
          if (
            /top\s+departing|other\s+departing|top\s+returning|other\s+returning|prices\s+are\s+currently|price\s+history|track\s+prices/i.test(ct)
          ) {
            break;
          }
          section = current;
          current = current.parentElement;
        }
        if (section && section !== main && section !== document.body) {
          section.classList.add("bb-section-hidden");
        }
      }
    }
  }

  function maskHeaderRouteBadges() {
    const main = document.querySelector("[role='main']") || document.body;
    const leaves = Array.from(main.querySelectorAll("div, span")).filter(
      (el) => el.children.length === 0 && !el.closest("#bb-status-pill")
    );
    for (const el of leaves) {
      const text = (el.textContent || "").trim();
      if (!text || text.length > 25) continue;
      if (ROUTE_PAIR_REGEX.test(text)) {
        el.classList.add("bb-masked-text");
      }
    }
  }

  function updateBookingPage() {
    const main = document.querySelector("[role='main']") || document.body;
    if (!settings.blindMode) {
      clearMaskingInside(main);
      return;
    }

    // 1. Zielstadt in der großen Kopfzeile (z. B. "Frankfurt am Main ⇄ Istanbul") maskieren
    const headingEls = Array.from(main.querySelectorAll("h1, h2, [role='heading'], div, span")).filter((el) => {
      if (el.closest("#bb-status-pill")) return false;
      const rect = el.getBoundingClientRect();
      if (rect.top < 40 || rect.top > 240 || rect.height === 0) return false;
      const fontSize = parseFloat(window.getComputedStyle(el).fontSize || "0");
      return fontSize >= 20;
    });

    // Nach Pfeil-Element / Kopfzeilen-Container suchen, in dem "Start ⇄ Ziel" steht
    const arrowRow = headingEls.find((el) => {
      const txt = (el.textContent || "").trim();
      return txt.includes("⇄") || txt.includes("↔") || (el.children.length >= 2 && el.children.length <= 5 && el.querySelector("svg"));
    });
    if (arrowRow) {
      const parts = Array.from(arrowRow.children).filter((ch) => (ch.textContent || "").trim().length >= 2);
      if (parts.length >= 2) {
        const destPart = parts[parts.length - 1];
        if (!PRICE_REGEX.test(destPart.textContent || "")) {
          destPart.classList.add("bb-masked-heading");
          destPart.setAttribute("data-bb-label", "Überraschungsziel");
        }
      }
    } else {
      // Fallback: zweites großes Text-Element im Header ohne Preis
      const cityCandidates = headingEls.filter(
        (el) => el.children.length === 0 && (el.textContent || "").trim().length >= 2 && !PRICE_REGEX.test(el.textContent || "")
      );
      if (cityCandidates.length >= 2) {
        const destEl = cityCandidates[1];
        destEl.classList.add("bb-masked-heading");
        destEl.setAttribute("data-bb-label", "Überraschungsziel");
      }
    }

    // 2. Streckencodes ("FRA–IST", "IST–FRA"), Flughäfen, Airlines & Zieltexte im Preis-Banner maskieren
    maskHeaderRouteBadges();
    maskAirportTextNodes(main);
    maskAirlinesIn(main);
    maskTripDestinationPhrases(main);

    // 3. "Selected flights"-Zeilen finden (Hinflug = 0, Rückflug = 1)
    const rowCandidates = Array.from(main.querySelectorAll("div, li")).filter((el) => {
      if (el.closest("#bb-status-pill")) return false;
      const rect = el.getBoundingClientRect();
      if (rect.height < 40 || rect.height > 260 || rect.width < 300) return false;
      const text = el.innerText || "";
      return TIME_REGEX.test(text) && (DURATION_REGEX.test(text) || ROUTE_PAIR_REGEX.test(text));
    });
    const selectedRows = rowCandidates.filter(
      (el) => !rowCandidates.some((other) => other !== el && el.contains(other))
    );

    selectedRows.forEach((row, idx) => {
      const legType = idx === 0 ? "outbound" : "return";
      maskCardTextNodes(row, {
        maskTimes: settings.hideTimes,
        maskRoutes: true
      });
      maskAirportTextNodes(row);
      maskAirlinesIn(row);
      applySmartFlightTimes(row, legType);
      row.querySelectorAll("[aria-label]").forEach((el) => {
        saveAndMaskAttr(el, "aria-label", "Flugverbindung (ausgeblendet)");
      });
    });
  }

  function updateFlightsResults() {
    const main = document.querySelector("[role='main']") || document.body;
    if (!settings.blindMode) {
      clearMaskingInside(main);
      return;
    }
    if (isBookingPage()) {
      updateBookingPage();
      return;
    }
    hideTrainsSectionOnFlights();
    maskHeaderRouteBadges();
    maskTripDestinationPhrases(main);
    const legType = detectFlightLegType();
    const cards = getFlightResultCards();
    for (const card of cards) {
      if (settings.blindMode) {
        maskCardTextNodes(card, {
          maskTimes: settings.hideTimes,
          maskRoutes: true
        });
        maskAirportTextNodes(card);
        maskAirlinesIn(card);
        applySmartFlightTimes(card, legType);
        card.querySelectorAll("[aria-label]").forEach((el) => {
          saveAndMaskAttr(el, "aria-label", "Flugverbindung (ausgeblendet)");
        });
      } else {
        clearMaskingInside(card);
      }
    }
  }

  function detectExploreDetailPanel() {
    if (!isExplorePage()) return null;
    if (getExploreCards().length > 0) return null;

    // Prüfen, ob wir in der Ziel-Detailansicht sind (z. B. "Flights from", "When to visit", "Flüge ab", "Zurück"-Button)
    const bodyText = document.body.innerText || "";
    const hasDetailSignals =
      /flights?\s+from\s+/i.test(bodyText) ||
      /flüge?\s+ab\s+/i.test(bodyText) ||
      /when\s+to\s+visit/i.test(bodyText) ||
      /beste\s+reisezeit/i.test(bodyText) ||
      /view\s+flights/i.test(bodyText) ||
      /flüge?\s+ansehen/i.test(bodyText);

    if (!hasDetailSignals) return null;

    // Linke Spalte (nicht die rechte Map) finden
    const main = document.querySelector("[role='main']") || document.body;
    return main;
  }

  function hideDetailSectionContaining(markerEl, stopRoot) {
    // Steige bis zum eigenen Section-Container hoch, ohne den Flugpreis-Bereich oder Footer mitzunehmen
    let section = markerEl;
    let current = markerEl.parentElement;
    for (let depth = 0; depth < 8 && current && current !== stopRoot && current !== document.body; depth += 1) {
      const text = current.innerText || "";
      const containsFlightsBlock =
        /view\s+flights|flüge?\s+ansehen|flights?\s+from\s+|flüge?\s+ab\s+/i.test(text);
      const containsFooter = /\babout\b.*\bprivacy\b.*\bterms\b/i.test(text);
      if (containsFlightsBlock || containsFooter) {
        break;
      }
      section = current;
      current = current.parentElement;
    }
    if (section && section !== stopRoot && section !== document.body) {
      section.classList.add("bb-section-hidden");
    }
  }

  function updateExploreDetailPanel() {
    const panel = detectExploreDetailPanel();
    if (!panel) {
      isDetailView = false;
      return;
    }

    isDetailView = true;

    if (!settings.blindMode) {
      clearMaskingInside(panel);
      return;
    }

    const leftMaxX = window.innerWidth * 0.55;

    // 1. Hero-Bild, weitere Zielfotos und Airline-Logos links maskieren
    panel.querySelectorAll("img").forEach((img) => {
      if (img.closest(".gm-style") || img.closest(".bb-map-overlay")) return;
      const rect = img.getBoundingClientRect();
      if (rect.left > leftMaxX) return;
      if (rect.width >= 20 && rect.height >= 20) {
        img.classList.add("bb-masked-img");
      }
    });

    panel.querySelectorAll("div, span").forEach((el) => {
      if (el.closest(".gm-style") || el.closest(".bb-map-overlay")) return;
      if (!el.style || !el.style.backgroundImage || el.style.backgroundImage === "none") return;
      const rect = el.getBoundingClientRect();
      if (rect.left > leftMaxX) return;
      if (rect.width >= 60 && rect.height >= 40) {
        el.classList.add("bb-masked-img");
      }
    });

    // 2. Stadt- & Ländername (Überschriften im oberen Bereich links) maskieren
    const headingCandidates = Array.from(
      panel.querySelectorAll("h1, h2, h3, [role='heading']")
    ).filter((el) => {
      if (el.closest(".gm-style") || el.closest(".bb-map-overlay")) return false;
      if (el.closest("#bb-status-pill")) return false;
      const rect = el.getBoundingClientRect();
      if (rect.left > leftMaxX || rect.height === 0) return false;
      const text = (el.textContent || "").trim();
      if (!text || text.length > 50) return false;
      if (DETAIL_GENERIC_HEADINGS.test(text) || PRICE_REGEX.test(text)) return false;
      return true;
    });

    let maskedHeroCity = null;
    if (headingCandidates.length > 0) {
      maskedHeroCity = headingCandidates[0];
      maskedHeroCity.classList.add("bb-masked-heading");
      maskedHeroCity.setAttribute("data-bb-label", "Überraschungsziel");

      // Direkt darunterliegender Ländername (z. B. "Italy") ebenfalls maskieren
      const parent = maskedHeroCity.parentElement;
      if (parent) {
        Array.from(parent.querySelectorAll("div, span, p")).forEach((el) => {
          if (el === maskedHeroCity || el.children.length > 0) return;
          const text = (el.textContent || "").trim();
          if (!text || text.length > 40) return;
          if (DATE_RANGE_REGEX.test(text) || PRICE_REGEX.test(text)) return;
          if (DETAIL_GENERIC_HEADINGS.test(text)) return;
          el.classList.add("bb-masked-text");
        });
      }
    }

    // 3. Fallback: Falls Stadt/Land nicht in h1/h2 stehen, über Textzeilen im oberen Hero-Bereich maskieren
    if (!maskedHeroCity) {
      const heroTextCandidates = Array.from(panel.querySelectorAll("div, span, p")).filter((el) => {
        if (el.children.length > 0) return false;
        if (el.closest(".gm-style") || el.closest(".bb-map-overlay")) return false;
        if (el.closest("header, nav, button, [role='button']")) return false;
        const rect = el.getBoundingClientRect();
        if (rect.left > leftMaxX || rect.top < 60 || rect.top > 340 || rect.height === 0) return false;
        const text = (el.textContent || "").trim();
        if (!text || text.length > 40) return false;
        if (DATE_RANGE_REGEX.test(text) || PRICE_REGEX.test(text)) return false;
        if (DETAIL_GENERIC_HEADINGS.test(text)) return false;
        return true;
      });

      heroTextCandidates.forEach((el, idx) => {
        if (idx === 0) {
          el.classList.add("bb-masked-heading");
          el.setAttribute("data-bb-label", "Überraschungsziel");
        } else {
          el.classList.add("bb-masked-text");
        }
      });
    }

    // 4. Temperatur- / "When to visit"-Bereich und "Popular questions"-Bereich ausblenden
    const leftLeaves = Array.from(panel.querySelectorAll("h1, h2, h3, h4, div, span, p")).filter((el) => {
      if (el.children.length > 0) return false;
      if (el.closest(".gm-style") || el.closest(".bb-map-overlay") || el.closest("#bb-status-pill")) return false;
      if (el.closest(".bb-section-hidden")) return false;
      const text = (el.textContent || "").trim();
      return text.length > 0 && text.length <= 120;
    });

    for (const el of leftLeaves) {
      if (el.closest(".bb-section-hidden")) continue;
      const text = (el.textContent || "").trim();
      if (QUESTIONS_MARKER_REGEX.test(text) || TEMPS_MARKER_REGEX.test(text)) {
        hideDetailSectionContaining(el, panel);
        continue;
      }
      // Fallback: einzelne Temperaturwerte wie "5° / 0°" blurren
      if (TEMP_CELL_REGEX.test(text)) {
        el.classList.add("bb-masked-text");
      }
    }

    // 5. Flugdauer, Zeiten & Streckencodes (z. B. "Nonstop · 1 hr 50 min · FRA–FCO") maskieren
    maskAirlinesIn(panel);
    panel.querySelectorAll("span, div").forEach((el) => {
      if (el.children.length > 0) return;
      if (el.closest(".gm-style") || el.closest(".bb-map-overlay") || el.closest("#bb-status-pill")) return;
      if (el.classList.contains("bb-masked-heading")) return;
      const rect = el.getBoundingClientRect();
      if (rect.left > leftMaxX || rect.height === 0) return;
      const text = (el.textContent || "").trim();
      if (!text || text.length > 90) return;
      if (PRICE_REGEX.test(text)) return;

      const hasRoute = ROUTE_PAIR_REGEX.test(text) || (/^[A-Z]{3}$/.test(text) && !AIRPORT_IGNORE.has(text));
      const hasTimeOrDuration = settings.hideTimes && (TIME_REGEX.test(text) || DURATION_REGEX.test(text));
      if (hasRoute || hasTimeOrDuration) {
        el.classList.add("bb-masked-text");
      }
    });
  }

  function maskRouteHeadingPhrases(root, isOriginText) {
    // z. B. "Von Frankfurt am Main nach Amsterdam" -> "Amsterdam" maskieren
    //       "Von Amsterdam nach Frankfurt am Main" -> "Amsterdam" maskieren
    //       "Hinflug (FRA nach AMS)"               -> "(FRA nach AMS)" maskieren
    const ROUTE_HEADING_REGEX = /^(\s*(?:von|from)\s+)(.+?)(\s+(?:nach|to)\s+)(.+?)(\s*)$/i;
    const PAREN_ROUTE_REGEX = /^(.{0,40}?\()([A-Z]{3}\s+(?:nach|to|[-–—])\s+[A-Z]{3})(\).*)$/i;
    const checkOrigin = typeof isOriginText === "function" ? isOriginText : (t) => /\bfrankfurt\b|\bfra\b/i.test(t);

    const makeWrap = (val) => {
      const s = document.createElement("span");
      s.className = "bb-masked-text";
      s.setAttribute("data-bb-wrapped-dest", "true");
      s.textContent = val;
      return s;
    };

    const replaceRouteInTextNode = (tn) => {
      const text = tn.nodeValue || "";
      const trimmed = text.trim();
      if (!trimmed || trimmed.length > 100 || PRICE_REGEX.test(trimmed)) return false;

      const match = text.match(ROUTE_HEADING_REGEX);
      if (match) {
        const [, p1, partA, p2, partB, p3] = match;
        const aIsOrigin = checkOrigin(partA);
        const bIsOrigin = checkOrigin(partB);

        const frag = document.createDocumentFragment();
        frag.appendChild(document.createTextNode(p1));
        if (!aIsOrigin && bIsOrigin) {
          frag.appendChild(makeWrap(partA));
          frag.appendChild(document.createTextNode(p2 + partB + p3));
        } else {
          frag.appendChild(document.createTextNode(partA + p2));
          frag.appendChild(makeWrap(partB));
          if (p3) frag.appendChild(document.createTextNode(p3));
        }
        tn.parentNode.replaceChild(frag, tn);
        return true;
      }

      const parenMatch = text.match(PAREN_ROUTE_REGEX);
      if (parenMatch) {
        const [, before, routePair, after] = parenMatch;
        const frag = document.createDocumentFragment();
        frag.appendChild(document.createTextNode(before));
        frag.appendChild(makeWrap(routePair));
        frag.appendChild(document.createTextNode(after));
        tn.parentNode.replaceChild(frag, tn);
        return true;
      }

      return false;
    };

    const candidates = root.querySelectorAll(
      "h1, h2, h3, h4, [role='heading'], div, span, p, button, [role='tab'], a"
    );
    for (const el of candidates) {
      if (el.closest(".gm-style") || el.closest(".bb-map-overlay") || el.closest("#bb-status-pill")) continue;
      if (el.closest("[data-bb-orig-text]") || el.closest("[data-bb-wrapped-dest]")) continue;
      if (el.classList.contains("bb-masked-heading")) continue;

      // aria-label an Sitzplatz-Tabs neutralisieren (z. B. "Von Frankfurt am Main nach Amsterdam")
      if (el.matches("[data-testid^='seat_map_tab_']") && el.hasAttribute("aria-label")) {
        saveAndMaskAttr(el, "aria-label", "Flugverbindung (ausgeblendet)");
      }

      // Direkte Textknoten prüfen (funktioniert auch, wenn ein Geschwister-<div> wie "✓" daneben steht)
      const textNodes = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE);
      for (const tn of textNodes) {
        replaceRouteInTextNode(tn);
      }
    }
  }

  function updateBookingComPage() {
    if (!settings.blindMode) {
      clearMaskingInside(document.body);
      return;
    }

    const main = document.querySelector("main, [role='main']") || document.body;

    // Origin-Stadt aus dem "Abflugort"-Button lesen (damit "Flug nach Frankfurt am Main" lesbar bleibt)
    const originBtn = document.querySelector("[data-ui-name='input_location_from_segment_0'] b");
    const originCity = normalizeText(originBtn ? originBtn.textContent : "");

    const isOriginText = (txt) => {
      const norm = normalizeText(txt);
      if (originCity && norm.includes(originCity)) return true;
      return /\bfrankfurt\b|\bfra\b/i.test(txt);
    };

    // 1. Ergebniskarten
    document.querySelectorAll("[data-testid='searchresults_card']").forEach((card) => {
      // Destination-Flughafen & Airline
      card.querySelectorAll(
        "[data-testid='flight_card_segment_destination_airport_0'], [data-testid='flight_card_segment_departure_airport_1'], [data-testid='flight_card_carriers']"
      ).forEach((el) => el.classList.add("bb-masked-text"));

      card.querySelectorAll("img[src*='airlines_logo']").forEach((img) => {
        img.classList.add("bb-masked-img");
      });

      // Zeiten & Dauer (Hinflug-Abflug _0 und Rückflug-Ankunft _1 bleiben sichtbar!)
      const timeMaskSel =
        "[data-testid='flight_card_segment_destination_time_0'], [data-testid='flight_card_segment_departure_time_1'], [data-testid='flight_card_segment_duration_0'], [data-testid='flight_card_segment_duration_1']";
      card.querySelectorAll(timeMaskSel).forEach((el) => {
        if (settings.hideTimes) {
          el.classList.add("bb-masked-text");
        } else {
          el.classList.remove("bb-masked-text");
        }
      });

      // Sicherstellen, dass Hinflug-Abflug & Rückflug-Ankunft sichtbar bleiben
      card.querySelectorAll(
        "[data-testid='flight_card_segment_departure_time_0'], [data-testid='flight_card_segment_destination_time_1']"
      ).forEach((el) => el.classList.remove("bb-masked-text"));
    });

    // 2. Filter-Spoiler & KI-Zusammenfassung
    document.querySelectorAll("[class*='AiSummary-desktop-module__root'], [data-testid='airlines_filter']").forEach((el) => {
      el.classList.add("bb-section-hidden");
    });
    document.querySelectorAll("[data-testid='flight_times_filter_v2_arrival_label']").forEach((el) => {
      el.classList.add("bb-masked-text");
    });

    // 2b. Tarifauswahl-/Checkout-Seiten: "Von X nach Y", "(FRA nach AMS)", "Flug nach Y", Flughäfen, Airline-Namen, Flugnummern, Dauer & Zeiten
    maskRouteHeadingPhrases(main, isOriginText);
    maskTripDestinationPhrases(main);
    maskAirlinesIn(main);

    const outsideCardOrModal = (el) =>
      !el.closest("[data-testid='searchresults_card']") &&
      !el.closest("[role='dialog']") &&
      !el.closest("[aria-modal='true']") &&
      !el.closest("#bb-status-pill");

    // "Flug nach <Ziel>" außerhalb des Modals (z. B. im Bereich "Gepäck" auf Schritt 5)
    main.querySelectorAll("h1, h2, h3, h4, [role='heading'], div, span, p").forEach((el) => {
      if (!outsideCardOrModal(el) || el.children.length > 0) return;
      if (el.classList.contains("bb-masked-heading") || el.hasAttribute("data-bb-orig-text")) return;
      const t = (el.textContent || "").trim();
      if (!t || t.length > 80) return;
      const flightToMatch = t.match(/^(?:ihr\s+|your\s+)?(?:flug\s+nach|flight\s+to)\s+(.+)$/i);
      if (flightToMatch && !isOriginText(flightToMatch[1])) {
        el.classList.add("bb-masked-heading");
        el.setAttribute("data-bb-label", "Überraschungsziel");
      }
    });

    // Flughafenzeilen wie "AMS · Schiphol Airport" (Container bis 3 Kind-Elemente)
    main.querySelectorAll("div, span, p").forEach((el) => {
      if (!outsideCardOrModal(el)) return;
      if (el.classList.contains("bb-masked-heading") || el.classList.contains("bb-masked-text")) return;
      if (el.children.length > 3) return;
      const t = (el.textContent || "").trim();
      if (!t || t.length > 90) return;
      if (PRICE_REGEX.test(t) || TIME_REGEX.test(t) || DURATION_REGEX.test(t)) return;
      if (isOriginText(t)) return;
      if (AIRPORT_NAME_REGEX.test(t) || /^[A-Z]{3}\s*[·•]\s*\S/.test(t)) {
        el.classList.add("bb-masked-text");
      }
    });

    // Flugnummern ("LH1002 · Economy") & Flugdauer ("Flugdauer: 1 Std. 10 Min.", "1h 10m", "Direkt · 1 Std. 10 Min. · Economy")
    const inlineDurationRe = /(\d+\s*(?:Std\.?|h)(?:\s*\d+\s*(?:Min\.?|m))?)/i;
    main.querySelectorAll("span, div, p").forEach((el) => {
      if (!outsideCardOrModal(el) || el.children.length > 0) return;
      if (el.classList.contains("bb-masked-heading") || el.hasAttribute("data-bb-orig-text")) return;
      const t = (el.textContent || "").trim();
      if (!t || t.length > 60 || PRICE_REGEX.test(t)) return;

      if (FLIGHT_NUMBER_REGEX.test(t) && !DATE_RANGE_REGEX.test(t)) {
        el.classList.add("bb-masked-text");
        return;
      }

      if (!settings.hideTimes) return;

      if (/^flugdauer\s*:|^duration\s*:|^\d+\s*(?:std\.?|h)\s*(?:\d+\s*(?:min\.?|m))?$/i.test(t)) {
        el.classList.add("bb-masked-text");
        return;
      }

      // Nur den Dauer-Teil in "Direkt · 1 Std. 10 Min. · Economy" maskieren
      if (inlineDurationRe.test(t) && t.includes("·")) {
        const m = t.match(inlineDurationRe);
        if (m && m.index !== undefined) {
          el.setAttribute("data-bb-orig-text", t);
          el.textContent = "";
          if (m.index > 0) el.appendChild(document.createTextNode(t.slice(0, m.index)));
          const wrap = document.createElement("span");
          wrap.className = "bb-masked-text";
          wrap.setAttribute("data-bb-wrapped-dest", "true");
          wrap.textContent = m[1];
          el.appendChild(wrap);
          const after = t.slice(m.index + m[1].length);
          if (after) el.appendChild(document.createTextNode(after));
        }
      }
    });

    // Zeiten in Checkout-"Ihre Flüge"-Karten: Hinflug-Abflug (0) & Rückflug-Ankunft (3) zeigen, Rest blurren
    if (settings.hideTimes) {
      const checkoutTimeLeaves = Array.from(main.querySelectorAll("div, span")).filter((el) => {
        if (!outsideCardOrModal(el) || el.children.length > 0) return false;
        const t = (el.textContent || "").trim();
        if (!t || t.length > 35) return false;
        if (/flugdauer|duration|std\.|min\./i.test(t) || PRICE_REGEX.test(t)) return false;
        return SINGLE_TIME_REGEX.test(t);
      });
      if (checkoutTimeLeaves.length === 4) {
        checkoutTimeLeaves[0].classList.remove("bb-masked-text");
        checkoutTimeLeaves[1].classList.add("bb-masked-text");
        checkoutTimeLeaves[2].classList.add("bb-masked-text");
        checkoutTimeLeaves[3].classList.remove("bb-masked-text");
      }
    }

    // 3. Detail-Modal ("Ihr Flug nach Amsterdam" / "Ihr Erlebnis an Bord")
    document.querySelectorAll("[role='dialog'], [aria-modal='true']").forEach((modal) => {
      const text = modal.innerText || "";
      if (
        !/(?:ihr\s+)?flug\s+nach|your\s+flight\s+to|flugdauer|inbegriffenes\s+gepäck|sitzplätze\s+nach|erlebnis\s+an\s+bord|your\s+seats?\s+to|onboard\s+experience/i.test(
          text
        )
      ) {
        return;
      }

      // Airline-Logos im Modal
      modal.querySelectorAll("img[src*='airlines_logo']").forEach((img) => {
        img.classList.add("bb-masked-img");
      });
      maskAirlinesIn(modal);

      // Flughafenzeilen wie "AMS · Flughafen Schiphol" auch als Container (mit Kind-Spans/<b>) maskieren
      modal.querySelectorAll("div, span, p").forEach((el) => {
        if (el.classList.contains("bb-masked-heading") || el.classList.contains("bb-masked-text")) return;
        if (el.children.length > 3) return;
        const t = (el.textContent || "").trim();
        if (!t || t.length > 90) return;
        if (PRICE_REGEX.test(t) || TIME_REGEX.test(t) || DURATION_REGEX.test(t)) return;
        if (isOriginText(t)) return;
        if (AIRPORT_NAME_REGEX.test(t) || /^[A-Z]{3}\s*[·•]\s*\S/.test(t)) {
          el.classList.add("bb-masked-text");
        }
      });

      // Überschriften "Ihr Flug nach <Stadt>" / "Flug nach <Stadt>" / "Ihre Sitzplätze nach <Stadt>" maskieren (außer Abflugstadt)
      const headings = Array.from(modal.querySelectorAll("h1, h2, h3, h4, [role='heading'], div, span")).filter(
        (el) => el.children.length === 0 && !el.classList.contains("bb-masked-heading")
      );
      for (const el of headings) {
        const t = (el.textContent || "").trim();
        if (!t || t.length > 80) continue;

        const flightToMatch = t.match(
          /^(?:ihr(?:e)?\s+|your\s+)?(?:flug\s+nach|flight\s+to|sitzplätze\s+nach|seats?\s+to)\s+(.+)$/i
        );
        if (flightToMatch) {
          if (!isOriginText(flightToMatch[1])) {
            el.classList.add("bb-masked-heading");
            el.setAttribute("data-bb-label", "Überraschungsziel");
          }
          continue;
        }

        // Flughäfen (z. B. "AMS · Flughafen Schiphol"), Flugnummern ("LH1002 · Economy"), Flugzeugtyp ("Airbus A319"), Flugdauer
        if (
          ROUTE_PAIR_REGEX.test(t) ||
          /flugdauer\s*:|duration\s*:|^direkt\s*[·•]\s*\d/i.test(t) ||
          /^(?:airbus|boeing|embraer|bombardier|atr)\b/i.test(t) ||
          ((AIRPORT_NAME_REGEX.test(t) || /^[A-Z]{3}\s*[·•]\s*\S/.test(t)) && !isOriginText(t)) ||
          (FLIGHT_NUMBER_REGEX.test(t) && !PRICE_REGEX.test(t) && !DATE_RANGE_REGEX.test(t)) ||
          (/^\d+\s*(?:std\.?|h)\s*\d*\s*(?:min\.?|m)?$/i.test(t))
        ) {
          if (settings.hideTimes || !DURATION_REGEX.test(t)) {
            el.classList.add("bb-masked-text");
          }
        }
      }

      // Zeiten im Detail-Modal: Hinflug-Block (0) -> erste Zeit sichtbar, Rückflug-Block (1) -> zweite Zeit sichtbar
      if (settings.hideTimes) {
        const timeLeaves = Array.from(modal.querySelectorAll("div, span")).filter((el) => {
          if (el.children.length > 0) return false;
          const t = (el.textContent || "").trim();
          if (!t || t.length > 35) return false;
          if (/flugdauer|duration|std\.|min\./i.test(t) || PRICE_REGEX.test(t)) return false;
          return SINGLE_TIME_REGEX.test(t);
        });
        // Typische Struktur im Booking-Modal: 4 Zeitzeilen (Hin-Abflug, Hin-Ankunft, Rück-Abflug, Rück-Ankunft)
        if (timeLeaves.length === 4) {
          timeLeaves[0].classList.remove("bb-masked-text"); // Hin Abflug -> zeigen
          timeLeaves[1].classList.add("bb-masked-text");    // Hin Ankunft -> verstecken
          timeLeaves[2].classList.add("bb-masked-text");    // Rück Abflug -> verstecken
          timeLeaves[3].classList.remove("bb-masked-text"); // Rück Ankunft -> zeigen
        } else {
          timeLeaves.forEach((el, idx) => {
            if (idx === 0 || idx === timeLeaves.length - 1) {
              el.classList.remove("bb-masked-text");
            } else {
              el.classList.add("bb-masked-text");
            }
          });
        }
      }
    });
  }

  function updateStatusPill() {
    if (!document.body) return;
    let pill = document.getElementById("bb-status-pill");
    if (!pill) {
      pill = document.createElement("button");
      pill.type = "button";
      pill.id = "bb-status-pill";
      pill.className = "bb-status-pill";
      pill.title = "Klicken, um Blind Mode umzuschalten";
      pill.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        chrome.storage.local.set({ blindMode: !settings.blindMode });
      });
      document.body.appendChild(pill);
    }

    if (!isSupportedPage()) {
      pill.classList.add("bb-status-pill--off");
      return;
    }

    pill.classList.remove("bb-status-pill--off");

    if (!settings.blindMode) {
      pill.classList.add("bb-status-pill--paused");
      pill.textContent = "Blind Mode aus · Aktivieren";
      return;
    }

    pill.classList.remove("bb-status-pill--paused");
    if (isExplorePage() && isDetailView) {
      pill.textContent = "Blind Mode aktiv · Detailansicht (Klick = aus)";
    } else if (isExplorePage() && settings.whitelistEnabled) {
      pill.textContent = `Blind Mode aktiv · ${lastVisibleCount}/${lastCardCount} Ziele (Klick = aus)`;
    } else if (isExplorePage()) {
      pill.textContent = `Blind Mode aktiv · ${lastCardCount} Ziele (Klick = aus)`;
    } else {
      pill.textContent = "Blind Mode aktiv (Klick = aus)";
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function smartClick(el) {
    if (!el) return;
    const opts = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new PointerEvent("pointerdown", opts));
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new PointerEvent("pointerup", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.click();
  }

  async function waitForMatch(finderFn, timeoutMs = 1600, intervalMs = 80) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const result = finderFn();
      if (result) return result;
      await sleep(intervalMs);
    }
    return null;
  }

  function getOpenFilterRoot() {
    const dialogs = Array.from(
      document.querySelectorAll("[role='dialog'], [aria-modal='true'], [role='menu'], [role='listbox']")
    ).filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 120 && rect.height > 80;
    });
    return dialogs.length > 0 ? dialogs[dialogs.length - 1] : document;
  }

  function closeOpenFilterDialog() {
    const root = getOpenFilterRoot();
    const closeBtn = Array.from(root.querySelectorAll("button[aria-label], [role='button'][aria-label]")).find((btn) =>
      /^(close|schließen|done|fertig)$/i.test((btn.getAttribute("aria-label") || "").trim()) &&
      btn.getBoundingClientRect().width > 0
    );
    if (closeBtn) {
      closeBtn.click();
    } else {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  }

  function findFilterChipButton(labelRegex) {
    const buttons = Array.from(document.querySelectorAll("button, [role='button']")).filter((btn) => {
      if (btn.closest(".gm-style") || btn.closest(".bb-map-overlay") || btn.closest("#bb-status-pill")) return false;
      const rect = btn.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.top < 360;
    });
    return buttons.find((btn) => {
      const text = (btn.innerText || "").trim();
      const aria = (btn.getAttribute("aria-label") || "").trim();
      return labelRegex.test(text) || labelRegex.test(aria);
    });
  }

  function findControlInRow(labelEl, selector) {
    let node = labelEl;
    for (let depth = 0; depth < 4 && node && node !== document.body; depth += 1) {
      if (node.matches && node.matches(selector)) return node;
      const found = node.querySelector(selector);
      if (found) return found;
      node = node.parentElement;
    }
    return null;
  }

  async function ensureNonstopFilter() {
    // Schon aktiv?
    const alreadyActive = findFilterChipButton(/^(?:nonstop|nur\s+nonstop|direktflug)$/i);
    if (alreadyActive) return true;

    const stopsBtn = findFilterChipButton(/^(?:stops?|stopps?|zwischenstopps?)\b|\b\d+\s*stop/i);
    if (!stopsBtn) return false;

    smartClick(stopsBtn);

    const target = await waitForMatch(() => {
      const root = getOpenFilterRoot();

      // 1. Direkt per aria-label auf Radio-Input/Role suchen
      const byAria = Array.from(
        root.querySelectorAll("input[type='radio'], [role='radio'], [role='menuitemradio']")
      ).find((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        const aria = (el.getAttribute("aria-label") || "").trim();
        return /nonstop|direktflug/i.test(aria);
      });
      if (byAria) return byAria;

      // 2. Über Text-Label ("Nonstop only" / "Nur Nonstop") das zugehörige Radio suchen
      const labelEl = Array.from(root.querySelectorAll("label, span, div")).find((el) => {
        if (el.children.length > 2) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const text = (el.textContent || "").trim();
        return /^(?:nonstop\s+only|nur\s+nonstop|nur\s+direktflüge)$/i.test(text);
      });
      if (!labelEl) return null;

      return (
        findControlInRow(labelEl, "input[type='radio'], [role='radio'], [role='menuitemradio']") ||
        labelEl.closest("label") ||
        labelEl
      );
    });

    if (target) {
      const alreadyChecked =
        target.checked === true || target.getAttribute("aria-checked") === "true";
      if (!alreadyChecked) {
        smartClick(target);
      }
      await sleep(320);
    }

    closeOpenFilterDialog();
    await sleep(260);
    return Boolean(target);
  }

  async function ensureStarAllianceFilter() {
    // Schon aktiv?
    const alreadyActive = findFilterChipButton(/star\s+alliance/i);
    if (alreadyActive) return true;

    const airlinesBtn = findFilterChipButton(/^(?:airlines?|fluggesellschaften)\b/i);
    if (!airlinesBtn) return false;

    smartClick(airlinesBtn);

    const target = await waitForMatch(() => {
      const root = getOpenFilterRoot();

      // 1. Direkt per aria-label auf Checkbox / Switch suchen
      const byAria = Array.from(
        root.querySelectorAll("input[type='checkbox'], [role='checkbox'], [role='switch'], [role='menuitemcheckbox']")
      ).find((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        const aria = (el.getAttribute("aria-label") || "").trim();
        return /star\s+alliance/i.test(aria);
      });
      if (byAria) return byAria;

      // 2. Über Text-Label ("Star Alliance") den zugehörigen Switch/Checkbox suchen
      const labelEl = Array.from(root.querySelectorAll("label, span, div")).find((el) => {
        if (el.children.length > 2) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const text = (el.textContent || "").trim();
        return /^star\s+alliance$/i.test(text);
      });
      if (!labelEl) return null;

      return (
        findControlInRow(labelEl, "input[type='checkbox'], [role='checkbox'], [role='switch'], [role='menuitemcheckbox']") ||
        labelEl.closest("label") ||
        labelEl
      );
    });

    if (target) {
      const alreadyChecked =
        target.checked === true || target.getAttribute("aria-checked") === "true";
      if (!alreadyChecked) {
        smartClick(target);
      }
      await sleep(320);
    }

    closeOpenFilterDialog();
    await sleep(260);
    return Boolean(target);
  }

  async function enforceGoogleFlightsFilters() {
    if (isEnforcingFilters) return;
    if (!settings.forceNonstop && !settings.forceStarAlliance) return;
    if (!isExplorePage() && !isFlightsPage()) return;
    if (isDetailView) return;
    if (enforcedFiltersForUrl === location.href) return;

    // Nur starten, wenn überhaupt Filter-Chips im DOM sichtbar sind
    const hasFilterBar = Boolean(
      findFilterChipButton(/^(?:stops?|stopps?|nonstop|airlines?|fluggesellschaften)\b/i)
    );
    if (!hasFilterBar) return;

    isEnforcingFilters = true;
    enforcedFiltersForUrl = location.href;
    try {
      if (settings.forceNonstop) {
        await ensureNonstopFilter();
      }
      if (settings.forceStarAlliance) {
        await ensureStarAllianceFilter();
      }
    } finally {
      isEnforcingFilters = false;
      scheduleApply();
    }
  }

  function triggerTransitionBlur(durationMs = 380) {
    if (!settings.blindMode || !isSupportedPage()) return;
    document.documentElement.classList.add("bb-transitioning");
    if (transitionTimer) {
      window.clearTimeout(transitionTimer);
    }
    transitionTimer = window.setTimeout(() => {
      transitionTimer = null;
      document.documentElement.classList.remove("bb-transitioning");
    }, durationMs);
  }

  function applyAll() {
    if (!document.body) return;

    if (location.href !== lastUrl) {
      lastUrl = location.href;
      originalTitle = null;
      enforcedFiltersForUrl = "";
      cardOrderMap = new WeakMap();
      triggerTransitionBlur(220);
    }

    updateDocumentTitle();
    updateDestinationInputs();
    const active = settings.blindMode && isSupportedPage();
    document.documentElement.classList.toggle("bb-blind-off", !active);
    document.documentElement.classList.toggle("bb-blind-active", active);

    if (isExplorePage()) {
      updateMapOverlay();
      updateExploreList();
      updateExploreDetailPanel();
    } else {
      isDetailView = false;
      document.querySelectorAll(".bb-map-overlay").forEach((el) => el.remove());
      document.querySelectorAll(".bb-map-blurred").forEach((el) => el.classList.remove("bb-map-blurred"));
      if (isFlightsPage()) {
        updateFlightsResults();
      } else if (isBookingComFlightsPage()) {
        updateBookingComPage();
      }
    }

    enforceGoogleFlightsFilters();
    updateStatusPill();
  }

  function scheduleApply() {
    if (applyRafId !== null) return;
    applyRafId = window.requestAnimationFrame(() => {
      applyRafId = null;
      applyAll();
    });
  }

  function bindTransitionListeners() {
    document.addEventListener(
      "click",
      (ev) => {
        if (!settings.blindMode || (!isExplorePage() && !isFlightsPage())) return;
        const target = ev.target && ev.target.closest
          ? ev.target.closest("a[href], button, [role='button']")
          : null;
        if (!target || target.closest("#bb-status-pill")) return;
        const text = (target.innerText || target.getAttribute("aria-label") || "").trim();
        if (
          /^(?:view\s+flights|flüge?\s+ansehen|select\s+flight|flug\s+auswählen|change|ändern|choose\s+flight)$/i.test(text) ||
          /change\s+(?:departing|returning)\s+flight/i.test(text)
        ) {
          triggerTransitionBlur(420);
        }
      },
      true
    );
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(() => {
      scheduleApply();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  function loadSettingsAndStart() {
    chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
      settings = { ...DEFAULT_SETTINGS, ...stored };
      document.documentElement.classList.remove("bb-booting");
      startObserver();
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", applyAll, { once: true });
      } else {
        applyAll();
      }
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let shouldReenforce = false;
    for (const key of Object.keys(changes)) {
      settings[key] = changes[key].newValue;
      if ((key === "forceNonstop" || key === "forceStarAlliance") && changes[key].newValue) {
        shouldReenforce = true;
      }
    }
    if (shouldReenforce) {
      enforcedFiltersForUrl = "";
    }
    applyAll();
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;

    if (message.type === "GET_STATUS") {
      sendResponse({
        page: isExplorePage()
          ? "explore"
          : isFlightsPage() || isBookingComFlightsPage()
          ? "flights"
          : "other",
        totalCards: lastCardCount,
        visibleCards: lastVisibleCount
      });
      return true;
    }

    if (message.type === "GET_DETECTED_CITIES") {
      const cities = Array.from(
        new Set(
          getExploreCards()
            .map((card) => extractCityFromCard(card))
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, "de"));
      sendResponse({ cities });
      return true;
    }

    if (message.type === "PICK_RANDOM") {
      const visibleCards = getExploreCards().filter(
        (card) => !card.classList.contains("bb-card-hidden")
      );
      if (visibleCards.length === 0) {
        sendResponse({ ok: false, reason: "Keine sichtbaren Ziele gefunden." });
        return true;
      }
      const chosen = visibleCards[Math.floor(Math.random() * visibleCards.length)];
      const clickTarget = chosen.querySelector("a[href], button, [role='button']") || chosen;
      clickTarget.click();
      sendResponse({ ok: true, count: visibleCards.length });
      return true;
    }
  });

  // SPA-History-Navigation zusätzlich abfangen
  bindTransitionListeners();
  window.addEventListener("popstate", () => {
    triggerTransitionBlur(380);
    scheduleApply();
  });
  window.setInterval(() => {
    if (location.href !== lastUrl) {
      triggerTransitionBlur(220);
      scheduleApply();
    }
  }, 250);

  loadSettingsAndStart();
})();
