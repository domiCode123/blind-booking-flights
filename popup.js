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

const ids = {
  blindMode: document.getElementById("blindMode"),
  hideMap: document.getElementById("hideMap"),
  hideTimes: document.getElementById("hideTimes"),
  shuffleCards: document.getElementById("shuffleCards"),
  forceNonstop: document.getElementById("forceNonstop"),
  forceStarAlliance: document.getElementById("forceStarAlliance"),
  whitelistEnabled: document.getElementById("whitelistEnabled"),
  whitelistInput: document.getElementById("whitelistInput"),
  whitelistCount: document.getElementById("whitelistCount"),
  saveWhitelist: document.getElementById("saveWhitelist"),
  clearWhitelist: document.getElementById("clearWhitelist"),
  pickRandom: document.getElementById("pickRandom"),
  statusText: document.getElementById("statusText"),
  matchInfo: document.getElementById("matchInfo"),
  pageBadge: document.getElementById("pageBadge")
};

function parseWhitelist(raw) {
  const seen = new Set();
  const result = [];
  for (const part of raw.split(/[\n,;]+/)) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

function updateCountLabel(list) {
  const n = list.length;
  ids.whitelistCount.textContent = n === 1 ? "1 Ziel" : `${n} Ziele`;
}

function setStatus(text, isError = false) {
  ids.statusText.textContent = text;
  ids.statusText.style.color = isError ? "#fca5a5" : "#86efac";
  if (text) {
    window.setTimeout(() => {
      if (ids.statusText.textContent === text) {
        ids.statusText.textContent = "";
      }
    }, 2500);
  }
}

function queryActiveTab(callback) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    callback(tabs && tabs[0] ? tabs[0] : null);
  });
}

function refreshTabStatus() {
  queryActiveTab((tab) => {
    if (!tab || !tab.id) return;
    chrome.tabs.sendMessage(tab.id, { type: "GET_STATUS" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        ids.pageBadge.textContent = "Nicht auf Flights";
        ids.pageBadge.classList.remove("is-active");
        ids.matchInfo.textContent = "Öffne Google Flights oder Explore.";
        return;
      }

      if (response.page === "explore") {
        ids.pageBadge.textContent = "Explore aktiv";
        ids.pageBadge.classList.add("is-active");
        ids.matchInfo.textContent = `${response.visibleCards} von ${response.totalCards} Zielen sichtbar.`;
      } else if (response.page === "flights") {
        ids.pageBadge.textContent = "Suche aktiv";
        ids.pageBadge.classList.add("is-active");
        ids.matchInfo.textContent = "Zeiten & Codes werden ausgeblendet.";
      } else {
        ids.pageBadge.textContent = "Inaktiv";
        ids.pageBadge.classList.remove("is-active");
        ids.matchInfo.textContent = "";
      }
    });
  });
}

function init() {
  chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
    const s = { ...DEFAULT_SETTINGS, ...stored };
    ids.blindMode.checked = s.blindMode;
    ids.hideMap.checked = s.hideMap;
    ids.hideTimes.checked = s.hideTimes;
    ids.shuffleCards.checked = s.shuffleCards;
    ids.forceNonstop.checked = s.forceNonstop;
    ids.forceStarAlliance.checked = s.forceStarAlliance;
    ids.whitelistEnabled.checked = s.whitelistEnabled;
    ids.whitelistInput.value = (s.whitelist || []).join("\n");
    updateCountLabel(s.whitelist || []);
    refreshTabStatus();
  });

  for (const key of ["blindMode", "hideMap", "hideTimes", "shuffleCards", "forceNonstop", "forceStarAlliance", "whitelistEnabled"]) {
    ids[key].addEventListener("change", () => {
      chrome.storage.local.set({ [key]: ids[key].checked }, () => {
        window.setTimeout(refreshTabStatus, 250);
      });
    });
  }

  ids.saveWhitelist.addEventListener("click", () => {
    const list = parseWhitelist(ids.whitelistInput.value);
    ids.whitelistInput.value = list.join("\n");
    updateCountLabel(list);
    chrome.storage.local.set({ whitelist: list }, () => {
      setStatus(`Gespeichert (${list.length} Ziele).`);
      window.setTimeout(refreshTabStatus, 250);
    });
  });

  ids.clearWhitelist.addEventListener("click", () => {
    ids.whitelistInput.value = "";
    updateCountLabel([]);
    chrome.storage.local.set({ whitelist: [] }, () => {
      setStatus("Whitelist geleert.");
      window.setTimeout(refreshTabStatus, 250);
    });
  });

  ids.pickRandom.addEventListener("click", () => {
    queryActiveTab((tab) => {
      if (!tab || !tab.id) return;
      chrome.tabs.sendMessage(tab.id, { type: "PICK_RANDOM" }, (response) => {
        if (chrome.runtime.lastError || !response) {
          setStatus("Kein Google-Flights-Tab aktiv.", true);
          return;
        }
        if (!response.ok) {
          setStatus(response.reason || "Kein Ziel verfügbar.", true);
          return;
        }
        window.close();
      });
    });
  });
}

init();
