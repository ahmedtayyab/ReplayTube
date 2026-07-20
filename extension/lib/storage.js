const STORAGE_KEYS = {
  trackingEnabled: "trackingEnabled",
  trackingStartedAt: "trackingStartedAt",
  watches: "watches",
  videoTitles: "videoTitles",
};

const SESSION_GAP_MS = 5 * 1000;
const LOOP_GAP_MS = 2 * 1000;
const MAX_WATCHES = 20000;

/** Serialize storage writes so parallel oEmbed fixes don't clobber each other. */
let storageChain = Promise.resolve();

function withStorageLock(fn) {
  const run = storageChain.then(fn, fn);
  storageChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function getSettings() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.trackingEnabled,
    STORAGE_KEYS.trackingStartedAt,
  ]);
  return {
    trackingEnabled: Boolean(data.trackingEnabled),
    trackingStartedAt: data.trackingStartedAt ?? null,
  };
}

export async function setTrackingEnabled(enabled) {
  return withStorageLock(async () => {
    const patch = { [STORAGE_KEYS.trackingEnabled]: enabled };
    if (enabled) {
      const current = await chrome.storage.local.get(
        STORAGE_KEYS.trackingStartedAt
      );
      if (!current.trackingStartedAt) {
        patch[STORAGE_KEYS.trackingStartedAt] = Date.now();
      }
    }
    await chrome.storage.local.set(patch);
    return getSettings();
  });
}

export async function getWatches() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.watches);
  return Array.isArray(data.watches) ? data.watches : [];
}

export async function getVideoTitles() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.videoTitles);
  return data.videoTitles && typeof data.videoTitles === "object"
    ? data.videoTitles
    : {};
}

function placeholderTitle(videoId) {
  return `Video ${videoId}`;
}

/**
 * Remove trusted titles that are shared by 2+ videoIds (polluted SPA data).
 * Returns the videoIds that were cleared.
 */
export async function clearDuplicateTrustedTitles() {
  return withStorageLock(async () => {
    const data = await chrome.storage.local.get(STORAGE_KEYS.videoTitles);
    const videoTitles =
      data.videoTitles && typeof data.videoTitles === "object"
        ? { ...data.videoTitles }
        : {};

    const byTitle = new Map();
    for (const [videoId, title] of Object.entries(videoTitles)) {
      if (!title || String(title).startsWith("Video ")) continue;
      const list = byTitle.get(title) || [];
      list.push(videoId);
      byTitle.set(title, list);
    }

    const cleared = [];
    for (const ids of byTitle.values()) {
      if (ids.length < 2) continue;
      for (const id of ids) {
        delete videoTitles[id];
        cleared.push(id);
      }
    }

    if (cleared.length) {
      await chrome.storage.local.set({
        [STORAGE_KEYS.videoTitles]: videoTitles,
      });
    }
    return cleared;
  });
}

/** Wipe every trusted title so the next repair refetch is forced. */
export async function clearAllTrustedTitles() {
  return withStorageLock(async () => {
    await chrome.storage.local.set({ [STORAGE_KEYS.videoTitles]: {} });
    return true;
  });
}

/** Delete every local watch event + trusted title for one videoId. */
export async function removeVideo(videoId) {
  if (!videoId) return { removed: false, deletedEvents: 0 };

  return withStorageLock(async () => {
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.watches,
      STORAGE_KEYS.videoTitles,
    ]);
    const watches = Array.isArray(data.watches) ? data.watches : [];
    const videoTitles =
      data.videoTitles && typeof data.videoTitles === "object"
        ? { ...data.videoTitles }
        : {};

    const nextWatches = watches.filter((w) => w.videoId !== videoId);
    const deletedEvents = watches.length - nextWatches.length;
    delete videoTitles[videoId];

    await chrome.storage.local.set({
      [STORAGE_KEYS.watches]: nextWatches,
      [STORAGE_KEYS.videoTitles]: videoTitles,
    });

    return { removed: deletedEvents > 0, deletedEvents, videoId };
  });
}

/** Canonical titles from network lookup only — never from YouTube DOM/player text. */
export async function setTrustedTitle(videoId, title) {
  if (!videoId || !title) return { updated: false };

  return withStorageLock(async () => {
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.videoTitles,
      STORAGE_KEYS.watches,
    ]);
    const videoTitles = {
      ...(data.videoTitles && typeof data.videoTitles === "object"
        ? data.videoTitles
        : {}),
    };
    const watches = Array.isArray(data.watches) ? data.watches : [];

    if (videoTitles[videoId] === title) {
      return { updated: false, title };
    }

    videoTitles[videoId] = title;
    for (const watch of watches) {
      if (watch.videoId === videoId) {
        watch.title = title;
      }
    }

    await chrome.storage.local.set({
      [STORAGE_KEYS.videoTitles]: videoTitles,
      [STORAGE_KEYS.watches]: watches,
    });
    return { updated: true, title };
  });
}

export async function recordWatch({
  videoId,
  title: _ignoredTitle,
  url,
  watchedAt = Date.now(),
  source = "navigate",
}) {
  if (!videoId) return { recorded: false, reason: "missing_video_id" };

  const settings = await getSettings();
  if (!settings.trackingEnabled) {
    return { recorded: false, reason: "tracking_disabled" };
  }

  if (source === "title_update") {
    return { recorded: false, reason: "title_update_ignored" };
  }

  return withStorageLock(async () => {
    const watches = await getWatches();
    const titles = await getVideoTitles();
    const lastSame = [...watches].reverse().find((w) => w.videoId === videoId);
    const isLoop = source === "loop";

    // Never store player/DOM titles — they lag behind SPA navigations.
    const resolvedTitle = titles[videoId] || placeholderTitle(videoId);

    if (lastSame) {
      const gap = watchedAt - lastSame.watchedAt;

      if (isLoop) {
        if (gap < LOOP_GAP_MS) {
          return { recorded: false, reason: "loop_debounce" };
        }
      } else if (gap < SESSION_GAP_MS) {
        return { recorded: false, reason: "same_session" };
      }
    }

    watches.push({
      videoId,
      title: resolvedTitle,
      url: url || `https://www.youtube.com/watch?v=${videoId}`,
      watchedAt,
      source: isLoop ? "loop" : "navigate",
    });

    while (watches.length > MAX_WATCHES) {
      watches.shift();
    }

    await chrome.storage.local.set({ [STORAGE_KEYS.watches]: watches });
    return { recorded: true, source: isLoop ? "loop" : "navigate" };
  });
}

/**
 * @param {number} rangeMs — lookback window; use Infinity for "all time"
 */
export async function getRewatches(rangeMs) {
  const settings = await getSettings();
  const watches = await getWatches();
  const titles = await getVideoTitles();
  const now = Date.now();
  const rangeStart =
    rangeMs === Infinity ? 0 : Math.max(0, now - rangeMs);

  const availableFrom = settings.trackingStartedAt;
  const effectiveStart =
    availableFrom == null ? rangeStart : Math.max(rangeStart, availableFrom);

  const inRange = watches.filter(
    (w) => w.watchedAt >= effectiveStart && w.watchedAt <= now
  );

  const byVideo = new Map();
  for (const watch of inRange) {
    const existing = byVideo.get(watch.videoId);
    const safeTitle = titles[watch.videoId]
      ? titles[watch.videoId]
      : placeholderTitle(watch.videoId);

    if (!existing) {
      byVideo.set(watch.videoId, {
        videoId: watch.videoId,
        title: safeTitle,
        url: watch.url,
        count: 1,
        firstWatchedAt: watch.watchedAt,
        lastWatchedAt: watch.watchedAt,
        needsTitle: !titles[watch.videoId],
      });
    } else {
      existing.count += 1;
      existing.lastWatchedAt = Math.max(existing.lastWatchedAt, watch.watchedAt);
      existing.firstWatchedAt = Math.min(
        existing.firstWatchedAt,
        watch.watchedAt
      );
      if (titles[watch.videoId]) {
        existing.title = titles[watch.videoId];
        existing.needsTitle = false;
      }
    }
  }

  const videos = [...byVideo.values()].sort(
    (a, b) => b.count - a.count || b.lastWatchedAt - a.lastWatchedAt
  );

  const rewatches = videos.filter((v) => v.count >= 2);

  const requestedFullCoverage =
    availableFrom != null && availableFrom <= rangeStart;
  const coverageComplete =
    rangeMs === Infinity
      ? availableFrom != null
      : requestedFullCoverage;

  return {
    videos,
    rewatches,
    totalWatchEvents: inRange.length,
    uniqueVideos: byVideo.size,
    availableFrom,
    trackingEnabled: settings.trackingEnabled,
    rangeStart,
    effectiveStart,
    coverageComplete,
    now,
  };
}
