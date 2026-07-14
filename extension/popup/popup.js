const trackingToggle = document.getElementById("trackingToggle");
const rangeSelect = document.getElementById("rangeSelect");
const coverageNote = document.getElementById("coverageNote");
const rewatchList = document.getElementById("rewatchList");
const emptyState = document.getElementById("emptyState");
const resultCount = document.getElementById("resultCount");
const onboarding = document.getElementById("onboarding");
const mainUi = document.getElementById("mainUi");
const dismissOnboarding = document.getElementById("dismissOnboarding");
const showOnboarding = document.getElementById("showOnboarding");
const openDashboard = document.getElementById("openDashboard");

const DAY_MS = 24 * 60 * 60 * 1000;
const ONBOARDING_KEY = "onboardingDismissed";

function rangeToMs(value) {
  if (value === "all") return Infinity;
  return Number(value) * DAY_MS;
}

function formatDate(ts) {
  if (ts == null) return "—";
  return new Date(ts).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function send(type, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response?.ok) {
        reject(new Error(response?.error || "Request failed"));
        return;
      }
      resolve(response);
    });
  });
}

async function getOnboardingDismissed() {
  const data = await chrome.storage.local.get(ONBOARDING_KEY);
  return Boolean(data[ONBOARDING_KEY]);
}

async function setOnboardingDismissed(dismissed) {
  await chrome.storage.local.set({ [ONBOARDING_KEY]: Boolean(dismissed) });
}

function showWelcome(showTips, { firstVisit = false } = {}) {
  if (showTips) {
    onboarding.classList.remove("hidden");
    mainUi.classList.add("hidden");
    dismissOnboarding.textContent = firstVisit
      ? "Got it — turn on tracking"
      : "Got it";
  } else {
    onboarding.classList.add("hidden");
    mainUi.classList.remove("hidden");
  }
}

function renderCoverage(data) {
  coverageNote.classList.remove("warn", "ok");

  if (!data.trackingEnabled) {
    coverageNote.textContent =
      "Tracking is off. Turn it on to start saving watches on this device.";
    coverageNote.classList.add("warn");
    return;
  }

  if (!data.availableFrom) {
    coverageNote.textContent =
      "Tracking is on. Open any YouTube video — it is saved within about a second.";
    return;
  }

  const availableLabel = formatDate(data.availableFrom);
  const requestedLabel = formatDate(data.rangeStart);

  if (data.coverageComplete || rangeSelect.value === "all") {
    coverageNote.textContent = `Local data available since ${availableLabel}.`;
    coverageNote.classList.add("ok");
    return;
  }

  coverageNote.textContent = `Only data since ${availableLabel} is available (you asked for since ${requestedLabel}). Showing rewatches within the available range.`;
  coverageNote.classList.add("warn");
}

function renderList(data) {
  rewatchList.innerHTML = "";
  const allItems = data.rewatches || [];
  const POPUP_LIMIT = 5;
  const items = allItems.slice(0, POPUP_LIMIT);

  if (allItems.length) {
    resultCount.textContent =
      allItems.length > POPUP_LIMIT
        ? `Top ${items.length} of ${allItems.length}`
        : `${allItems.length}`;
  } else {
    resultCount.textContent = "";
  }

  if (!data.trackingEnabled) {
    emptyState.textContent =
      "Enable tracking above, then watch YouTube as usual. Videos watched more than once will appear here.";
    emptyState.classList.remove("hidden");
    return;
  }

  if (!allItems.length) {
    const hasAny = data.totalWatchEvents > 0;
    emptyState.textContent = hasAny
      ? `Tracked ${data.uniqueVideos} video${data.uniqueVideos === 1 ? "" : "s"} (${data.totalWatchEvents} playthroughs) — none watched more than once in this range yet.`
      : "No watches recorded yet. Open a YouTube video (or let a looped one finish) after enabling tracking.";
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  for (const video of items) {
    const li = document.createElement("li");
    li.className = "item";

    const link = document.createElement("a");
    link.className = "item-link";
    link.href = video.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    const thumb = document.createElement("img");
    thumb.className = "thumb";
    thumb.src = `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`;
    thumb.alt = "";
    thumb.loading = "lazy";
    thumb.width = 88;
    thumb.height = 50;
    thumb.addEventListener("error", () => {
      if (thumb.dataset.fallback === "1") {
        thumb.classList.add("thumb-missing");
        return;
      }
      thumb.dataset.fallback = "1";
      thumb.src = `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`;
    });

    const body = document.createElement("div");
    body.className = "item-body";

    const title = document.createElement("span");
    title.className = "item-title";
    title.textContent = video.title;

    const plays = document.createElement("span");
    plays.className = "plays";
    const count = Number(video.count) || 0;
    plays.textContent =
      count === 1 ? "Played 1 time" : `Played ${count} times`;

    body.append(title, plays);
    link.append(thumb, body);
    li.appendChild(link);
    rewatchList.appendChild(li);
  }
}

async function refresh() {
  const rangeMs = rangeToMs(rangeSelect.value);
  const { data } = await send("GET_REWATCHES", {
    rangeMs: rangeMs === Infinity ? null : rangeMs,
  });
  trackingToggle.checked = Boolean(data.trackingEnabled);
  renderCoverage(data);
  renderList(data);
}

dismissOnboarding.addEventListener("click", async () => {
  const wasFirstVisit = !(await getOnboardingDismissed());
  await setOnboardingDismissed(true);
  showWelcome(false);
  if (wasFirstVisit && !trackingToggle.checked) {
    trackingToggle.checked = true;
    trackingToggle.dispatchEvent(new Event("change"));
  } else {
    await refresh();
  }
});

showOnboarding.addEventListener("click", () => {
  showWelcome(true, { firstVisit: false });
});

openDashboard.addEventListener("click", () => {
  chrome.tabs.create({
    url: chrome.runtime.getURL("dashboard/dashboard.html"),
  });
});

trackingToggle.addEventListener("change", async () => {
  trackingToggle.disabled = true;
  try {
    await send("SET_TRACKING", { enabled: trackingToggle.checked });
    await refresh();
  } catch (error) {
    coverageNote.textContent = error.message;
    coverageNote.classList.add("warn");
  } finally {
    trackingToggle.disabled = false;
  }
});

rangeSelect.addEventListener("change", () => {
  refresh().catch((error) => {
    coverageNote.textContent = error.message;
    coverageNote.classList.add("warn");
  });
});

(async () => {
  try {
    const dismissed = await getOnboardingDismissed();
    showWelcome(!dismissed, { firstVisit: !dismissed });
    await refresh();
  } catch (error) {
    showWelcome(false);
    coverageNote.textContent = error.message;
    coverageNote.classList.add("warn");
  }
})();
