const searchInput = document.getElementById("searchInput");
const rangeSelect = document.getElementById("rangeSelect");
const modeSelect = document.getElementById("modeSelect");
const sortSelect = document.getElementById("sortSelect");
const coverageNote = document.getElementById("coverageNote");
const statsLine = document.getElementById("statsLine");
const videoList = document.getElementById("videoList");
const emptyState = document.getElementById("emptyState");
const pagination = document.getElementById("pagination");
const prevPage = document.getElementById("prevPage");
const nextPage = document.getElementById("nextPage");
const pageLabel = document.getElementById("pageLabel");
const fixTitlesBtn = document.getElementById("fixTitlesBtn");
const confirmModal = document.getElementById("confirmModal");
const confirmMessage = document.getElementById("confirmMessage");
const confirmCancel = document.getElementById("confirmCancel");
const confirmDelete = document.getElementById("confirmDelete");
const appVersion = document.getElementById("appVersion");

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 50;

let latestData = null;
let page = 1;
let pendingDelete = null;

if (appVersion) {
  const version = chrome.runtime.getManifest()?.version;
  appVersion.textContent = version ? `v${version}` : "";
}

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
      "Tracking is off. Open the ReplayTube popup and turn it on to start saving watches locally.";
    coverageNote.classList.add("warn");
    return;
  }

  if (!data.availableFrom) {
    coverageNote.textContent =
      "Tracking is on, but no watches are recorded yet. Open YouTube videos after enabling tracking.";
    return;
  }

  const availableLabel = formatDate(data.availableFrom);
  const requestedLabel = formatDate(data.rangeStart);

  if (data.coverageComplete || rangeSelect.value === "all") {
    coverageNote.textContent = `Local data available since ${availableLabel}.`;
    coverageNote.classList.add("ok");
    return;
  }

  coverageNote.textContent = `Only data since ${availableLabel} is available (you asked for since ${requestedLabel}). Showing results within the available range.`;
  coverageNote.classList.add("warn");
}

function getFilteredVideos(data) {
  const mode = modeSelect.value;
  let items =
    mode === "all"
      ? [...(data.videos || data.rewatches || [])]
      : [...(data.rewatches || [])];

  const query = searchInput.value.trim().toLowerCase();
  if (query) {
    items = items.filter((v) => (v.title || "").toLowerCase().includes(query));
  }

  const sort = sortSelect.value;
  items.sort((a, b) => {
    if (sort === "title") {
      return (a.title || "").localeCompare(b.title || "", undefined, {
        sensitivity: "base",
      });
    }
    if (sort === "recent") {
      return b.lastWatchedAt - a.lastWatchedAt || b.count - a.count;
    }
    return b.count - a.count || b.lastWatchedAt - a.lastWatchedAt;
  });

  return items;
}

function renderList() {
  if (!latestData) return;

  const items = getFilteredVideos(latestData);
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  if (page > totalPages) page = totalPages;

  const start = (page - 1) * PAGE_SIZE;
  const pageItems = items.slice(start, start + PAGE_SIZE);

  const modeLabel =
    modeSelect.value === "all" ? "tracked videos" : "rewatched videos";
  statsLine.textContent = latestData.trackingEnabled
    ? `Showing ${items.length} ${modeLabel} · ${latestData.totalWatchEvents} playthrough events · ${latestData.uniqueVideos} unique videos in range`
    : "";

  videoList.innerHTML = "";

  if (!latestData.trackingEnabled) {
    emptyState.textContent =
      "Enable tracking from the extension popup, then watch YouTube as usual.";
    emptyState.classList.remove("hidden");
    pagination.classList.add("hidden");
    return;
  }

  if (!items.length) {
    emptyState.textContent = latestData.totalWatchEvents
      ? "No videos match these filters. Try All tracked videos, a wider range, or clear search."
      : "No watches recorded yet.";
    emptyState.classList.remove("hidden");
    pagination.classList.add("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  for (const video of pageItems) {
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
    thumb.width = 140;
    thumb.height = 79;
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

    const meta = document.createElement("div");
    meta.className = "meta";

    const plays = document.createElement("span");
    plays.className = "plays";
    plays.textContent =
      video.count === 1 ? "Played 1 time" : `Played ${video.count} times`;

    const last = document.createElement("span");
    last.textContent = `Last watched: ${formatDate(video.lastWatchedAt)}`;

    const first = document.createElement("span");
    first.textContent = `First in range: ${formatDate(video.firstWatchedAt)}`;

    meta.append(plays, last, first);
    body.append(title, meta);
    link.append(thumb, body);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn-remove";
    removeBtn.textContent = "Remove";
    removeBtn.dataset.videoId = video.videoId;
    removeBtn.setAttribute(
      "aria-label",
      `Remove ${video.title} from local history`
    );

    li.append(link, removeBtn);
    videoList.appendChild(li);
  }

  if (items.length > PAGE_SIZE) {
    pagination.classList.remove("hidden");
    pageLabel.textContent = `Page ${page} of ${totalPages}`;
    prevPage.disabled = page <= 1;
    nextPage.disabled = page >= totalPages;
  } else {
    pagination.classList.add("hidden");
  }
}

async function refresh({ forceTitleRepair = false } = {}) {
  const rangeMs = rangeToMs(rangeSelect.value);

  if (forceTitleRepair) {
    fixTitlesBtn.disabled = true;
    fixTitlesBtn.textContent = "Fixing titles…";
    coverageNote.classList.remove("ok");
    coverageNote.classList.add("warn");
    coverageNote.textContent =
      "Re-fetching correct titles from YouTube for every video…";
  }

  try {
    const response = forceTitleRepair
      ? await send("REPAIR_TITLES", {
          forceAll: true,
          rangeMs: rangeMs === Infinity ? null : rangeMs,
        })
      : await send("GET_REWATCHES", {
          rangeMs: rangeMs === Infinity ? null : rangeMs,
        });

    latestData = response.data;
    page = 1;
    renderCoverage(response.data);
    renderList();

    if (response.repair) {
      const { attempted, fixed, failed } = response.repair;
      if (attempted > 0) {
        coverageNote.classList.remove("warn");
        coverageNote.classList.add(failed ? "warn" : "ok");
        coverageNote.textContent = failed
          ? `Updated ${fixed}/${attempted} titles (${failed} failed). Click Fix titles again if some still look wrong.`
          : `Titles refreshed: ${fixed} updated.`;
      }
    }
  } finally {
    fixTitlesBtn.disabled = false;
    fixTitlesBtn.textContent = "Fix titles";
  }
}

function openDeleteConfirm(video) {
  pendingDelete = video;
  const message = `Remove “${video.title}” and all ${video.count} local playthrough${video.count === 1 ? "" : "s"} from this device?\n\nThis cannot be undone.`;

  // Native confirm is reliable in extension pages; custom modal is optional enhancement
  if (window.confirm(message)) {
    confirmDeleteVideo().catch((error) => {
      coverageNote.textContent = error.message || String(error);
      coverageNote.classList.add("warn");
    });
  } else {
    pendingDelete = null;
  }
}

function closeDeleteConfirm() {
  pendingDelete = null;
  if (!confirmModal) return;
  confirmModal.classList.add("hidden");
  confirmModal.style.display = "none";
  confirmModal.setAttribute("aria-hidden", "true");
}

async function confirmDeleteVideo() {
  if (!pendingDelete?.videoId) return;

  const video = pendingDelete;
  if (confirmDelete) {
    confirmDelete.disabled = true;
    confirmDelete.textContent = "Removing…";
  }

  try {
    const rangeMs = rangeToMs(rangeSelect.value);
    const response = await send("DELETE_VIDEO", {
      videoId: video.videoId,
      rangeMs: rangeMs === Infinity ? null : rangeMs,
    });

    latestData = response.data;
    closeDeleteConfirm();
    renderCoverage(response.data);
    renderList();

    coverageNote.classList.remove("warn");
    coverageNote.classList.add("ok");
    coverageNote.textContent = `Removed “${video.title}” (${response.deletedEvents || 0} playthroughs) from this device.`;
  } catch (error) {
    coverageNote.textContent = error.message || String(error);
    coverageNote.classList.add("warn");
    coverageNote.classList.remove("ok");
  } finally {
    if (confirmDelete) {
      confirmDelete.disabled = false;
      confirmDelete.textContent = "Remove";
    }
  }
}

function onFilterChange() {
  page = 1;
  renderList();
}

searchInput.addEventListener("input", onFilterChange);
modeSelect.addEventListener("change", onFilterChange);
sortSelect.addEventListener("change", onFilterChange);
rangeSelect.addEventListener("change", () => {
  refresh().catch((error) => {
    coverageNote.textContent = error.message;
    coverageNote.classList.add("warn");
  });
});

fixTitlesBtn.addEventListener("click", () => {
  refresh({ forceTitleRepair: true }).catch((error) => {
    coverageNote.textContent = error.message;
    coverageNote.classList.add("warn");
    fixTitlesBtn.disabled = false;
    fixTitlesBtn.textContent = "Fix titles";
  });
});

confirmCancel?.addEventListener("click", closeDeleteConfirm);
confirmDelete?.addEventListener("click", () => {
  confirmDeleteVideo().catch(() => {});
});
confirmModal?.addEventListener("click", (event) => {
  if (event.target?.dataset?.close === "1") closeDeleteConfirm();
});
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    confirmModal &&
    !confirmModal.classList.contains("hidden")
  ) {
    closeDeleteConfirm();
  }
});

videoList.addEventListener("click", (event) => {
  const btn = event.target.closest?.("button.btn-remove");
  if (!btn) return;
  event.preventDefault();
  event.stopPropagation();

  const videoId = btn.dataset.videoId;
  if (!videoId || !latestData) {
    coverageNote.textContent =
      "Could not find that video to remove. Refresh and try again.";
    coverageNote.classList.add("warn");
    return;
  }

  const video = getFilteredVideos(latestData).find((v) => v.videoId === videoId);
  if (!video) {
    coverageNote.textContent =
      "Could not find that video to remove. Refresh and try again.";
    coverageNote.classList.add("warn");
    return;
  }

  openDeleteConfirm(video);
});

prevPage.addEventListener("click", () => {
  if (page > 1) {
    page -= 1;
    renderList();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

nextPage.addEventListener("click", () => {
  page += 1;
  renderList();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

refresh().catch((error) => {
  coverageNote.textContent = error.message;
  coverageNote.classList.add("warn");
});
