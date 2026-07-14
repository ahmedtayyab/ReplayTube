const trackingToggle = document.getElementById("trackingToggle");
const rangeSelect = document.getElementById("rangeSelect");
const coverageNote = document.getElementById("coverageNote");
const rewatchList = document.getElementById("rewatchList");
const emptyState = document.getElementById("emptyState");
const resultCount = document.getElementById("resultCount");

const DAY_MS = 24 * 60 * 60 * 1000;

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

function renderCoverage(data) {
  coverageNote.classList.remove("warn", "ok");

  if (!data.trackingEnabled) {
    coverageNote.textContent =
      "Tracking is off. Turn it on to start saving watches on this device.";
    coverageNote.classList.add("warn");
    return;
  }

  if (!data.availableFrom) {
    coverageNote.textContent = "Tracking is on. No watches recorded yet.";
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
  const items = data.rewatches || [];
  resultCount.textContent = items.length ? `${items.length}` : "";

  if (!data.trackingEnabled) {
    emptyState.textContent =
      "Enable tracking above, then watch YouTube as usual. Rewatches will appear here.";
    emptyState.classList.remove("hidden");
    return;
  }

  if (!items.length) {
    const hasAny = data.totalWatchEvents > 0;
    emptyState.textContent = hasAny
      ? "No rewatches in this range yet — only videos watched more than once are listed."
      : "No watches recorded yet. Open some YouTube videos after enabling tracking.";
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  for (const video of items) {
    const li = document.createElement("li");
    li.className = "item";

    const link = document.createElement("a");
    link.href = video.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = video.title;

    const meta = document.createElement("div");
    meta.className = "meta";

    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = `${video.count}×`;

    const dates = document.createElement("span");
    dates.textContent = `Last: ${formatDate(video.lastWatchedAt)}`;

    meta.append(badge, dates);
    li.append(link, meta);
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

refresh().catch((error) => {
  coverageNote.textContent = error.message;
  coverageNote.classList.add("warn");
});
