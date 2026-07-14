const STORAGE_KEYS = {
  trackingEnabled: "trackingEnabled",
  trackingStartedAt: "trackingStartedAt",
  watches: "watches",
};

const SESSION_GAP_MS = 5 * 1000; // ignore duplicate open signals within 5s (SPA / remount)
const LOOP_GAP_MS = 2 * 1000; // ignore duplicate loop signals a few ms apart
const MAX_WATCHES = 20000;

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
  const patch = { [STORAGE_KEYS.trackingEnabled]: enabled };
  if (enabled) {
    const current = await chrome.storage.local.get(STORAGE_KEYS.trackingStartedAt);
    if (!current.trackingStartedAt) {
      patch[STORAGE_KEYS.trackingStartedAt] = Date.now();
    }
  }
  await chrome.storage.local.set(patch);
  return getSettings();
}

export async function getWatches() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.watches);
  return Array.isArray(data.watches) ? data.watches : [];
}

export async function recordWatch({
  videoId,
  title,
  url,
  watchedAt = Date.now(),
  source = "navigate",
}) {
  if (!videoId) return { recorded: false, reason: "missing_video_id" };

  const settings = await getSettings();
  if (!settings.trackingEnabled) {
    return { recorded: false, reason: "tracking_disabled" };
  }

  const watches = await getWatches();
  const lastSame = [...watches].reverse().find((w) => w.videoId === videoId);
  const isLoop = source === "loop";
  const isTitleUpdate = source === "title_update";

  if (isTitleUpdate) {
    if (lastSame && title && title !== lastSame.title) {
      lastSame.title = title;
      await chrome.storage.local.set({ [STORAGE_KEYS.watches]: watches });
      return { recorded: false, reason: "title_updated" };
    }
    return { recorded: false, reason: "title_noop" };
  }

  if (lastSame) {
    const gap = watchedAt - lastSame.watchedAt;

    if (isLoop) {
      if (gap < LOOP_GAP_MS) {
        return { recorded: false, reason: "loop_debounce" };
      }
    } else if (gap < SESSION_GAP_MS) {
      if (title && title !== lastSame.title) {
        lastSame.title = title;
        await chrome.storage.local.set({ [STORAGE_KEYS.watches]: watches });
      }
      return { recorded: false, reason: "same_session" };
    }
  }

  watches.push({
    videoId,
    title: title || `Video ${videoId}`,
    url: url || `https://www.youtube.com/watch?v=${videoId}`,
    watchedAt,
    source: isLoop ? "loop" : "navigate",
  });

  while (watches.length > MAX_WATCHES) {
    watches.shift();
  }

  await chrome.storage.local.set({ [STORAGE_KEYS.watches]: watches });
  return { recorded: true, source: isLoop ? "loop" : "navigate" };
}

/**
 * @param {number} rangeMs — lookback window; use Infinity for "all time"
 */
export async function getRewatches(rangeMs) {
  const settings = await getSettings();
  const watches = await getWatches();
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
    if (!existing) {
      byVideo.set(watch.videoId, {
        videoId: watch.videoId,
        title: watch.title,
        url: watch.url,
        count: 1,
        firstWatchedAt: watch.watchedAt,
        lastWatchedAt: watch.watchedAt,
      });
    } else {
      existing.count += 1;
      existing.lastWatchedAt = Math.max(existing.lastWatchedAt, watch.watchedAt);
      existing.firstWatchedAt = Math.min(existing.firstWatchedAt, watch.watchedAt);
      if (watch.title && watch.title !== `Video ${watch.videoId}`) {
        existing.title = watch.title;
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
