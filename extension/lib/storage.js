const STORAGE_KEYS = {
  trackingEnabled: "trackingEnabled",
  trackingStartedAt: "trackingStartedAt",
  watches: "watches",
};

const SESSION_GAP_MS = 30 * 60 * 1000; // same video within 30 min = one watch session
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

export async function recordWatch({ videoId, title, url, watchedAt = Date.now() }) {
  if (!videoId) return { recorded: false, reason: "missing_video_id" };

  const settings = await getSettings();
  if (!settings.trackingEnabled) {
    return { recorded: false, reason: "tracking_disabled" };
  }

  const watches = await getWatches();
  const lastSame = [...watches].reverse().find((w) => w.videoId === videoId);

  if (lastSame && watchedAt - lastSame.watchedAt < SESSION_GAP_MS) {
    // Refresh / seek / SPA remount — update title if we learned a better one
    if (title && title !== lastSame.title) {
      lastSame.title = title;
      await chrome.storage.local.set({ [STORAGE_KEYS.watches]: watches });
    }
    return { recorded: false, reason: "same_session" };
  }

  watches.push({
    videoId,
    title: title || `Video ${videoId}`,
    url: url || `https://www.youtube.com/watch?v=${videoId}`,
    watchedAt,
  });

  while (watches.length > MAX_WATCHES) {
    watches.shift();
  }

  await chrome.storage.local.set({ [STORAGE_KEYS.watches]: watches });
  return { recorded: true };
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

  const rewatches = [...byVideo.values()]
    .filter((v) => v.count >= 2)
    .sort((a, b) => b.count - a.count || b.lastWatchedAt - a.lastWatchedAt);

  const requestedFullCoverage =
    availableFrom != null && availableFrom <= rangeStart;
  const coverageComplete =
    rangeMs === Infinity
      ? availableFrom != null
      : requestedFullCoverage;

  return {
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
