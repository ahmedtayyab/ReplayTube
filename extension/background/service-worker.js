import {
  clearAllTrustedTitles,
  clearDuplicateTrustedTitles,
  getRewatches,
  getSettings,
  getVideoTitles,
  recordWatch,
  removeVideo,
  setTrackingEnabled,
  setTrustedTitle,
} from "../lib/storage.js";

const titleFetchInFlight = new Map();

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get([
    "trackingEnabled",
    "watches",
    "videoTitles",
  ]);
  const patch = {};
  if (existing.trackingEnabled === undefined) {
    patch.trackingEnabled = false;
  }
  if (!Array.isArray(existing.watches)) {
    patch.watches = [];
  }
  if (!existing.videoTitles || typeof existing.videoTitles !== "object") {
    patch.videoTitles = {};
  }
  if (Object.keys(patch).length) {
    await chrome.storage.local.set(patch);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then(sendResponse)
    .catch((error) => {
      sendResponse({ ok: false, error: error?.message || String(error) });
    });
  return true;
});

function unescapeYtString(raw) {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw
      .replace(/\\u0026/g, "&")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
}

async function fetchOEmbedTitle(videoId) {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const endpoints = [
    `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`,
  ];

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, { credentials: "omit" });
      if (!response.ok) continue;
      const data = await response.json();
      if (typeof data?.title === "string" && data.title.trim()) {
        return data.title.trim();
      }
    } catch {
      /* try next */
    }
  }
  return null;
}

/** Fallback when oEmbed is blocked — parse the watch page HTML. */
async function fetchTitleFromWatchPage(videoId) {
  try {
    const response = await fetch(
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
      {
        credentials: "omit",
        headers: { "Accept-Language": "en-US,en;q=0.9" },
      }
    );
    if (!response.ok) return null;
    const html = await response.text();

    const details = html.match(
      /"videoDetails":\{"videoId":"([a-zA-Z0-9_-]{11})","title":"(.*?)"/
    );
    if (details && details[1] === videoId && details[2]) {
      const title = unescapeYtString(details[2]).trim();
      if (title) return title;
    }

    const meta = html.match(
      /<meta\s+name="title"\s+content="([^"]+)"/i
    );
    if (meta?.[1]) {
      return unescapeYtString(meta[1])
        .replace(/\s*-\s*YouTube\s*$/i, "")
        .trim();
    }

    const titleTag = html.match(/<title>([^<]*)<\/title>/i);
    if (titleTag?.[1]) {
      return titleTag[1].replace(/\s*-\s*YouTube\s*$/i, "").trim();
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function resolveTitle(videoId) {
  return (
    (await fetchOEmbedTitle(videoId)) ||
    (await fetchTitleFromWatchPage(videoId))
  );
}

async function enrichTitle(videoId, { force = false } = {}) {
  if (!videoId) return null;

  if (!force) {
    const titles = await getVideoTitles();
    if (titles[videoId]) return titles[videoId];
  }

  if (titleFetchInFlight.has(videoId)) {
    return titleFetchInFlight.get(videoId);
  }

  const promise = (async () => {
    try {
      const title = await resolveTitle(videoId);
      if (!title) return null;
      await setTrustedTitle(videoId, title);
      return title;
    } catch {
      return null;
    } finally {
      titleFetchInFlight.delete(videoId);
    }
  })();

  titleFetchInFlight.set(videoId, promise);
  return promise;
}

async function repairAllTitles({ forceAll = false } = {}) {
  // Drop polluted duplicates first so we don't keep serving them
  await clearDuplicateTrustedTitles();

  if (forceAll) {
    await clearAllTrustedTitles();
  }

  const data = await getRewatches(Infinity);
  const videos = data.videos || [];
  const titles = await getVideoTitles();
  const byTitle = new Map();
  const toFetch = new Set();

  for (const video of videos) {
    if (!video?.videoId) continue;
    const trusted = titles[video.videoId];
    const shown = trusted || video.title || "";

    if (forceAll || !trusted || shown.startsWith("Video ")) {
      toFetch.add(video.videoId);
    }

    if (shown && !shown.startsWith("Video ")) {
      const list = byTitle.get(shown) || [];
      list.push(video.videoId);
      byTitle.set(shown, list);
    }
  }

  for (const ids of byTitle.values()) {
    if (ids.length > 1) {
      for (const id of ids) toFetch.add(id);
    }
  }

  let fixed = 0;
  let failed = 0;
  for (const id of toFetch) {
    const title = await enrichTitle(id, { force: true });
    if (title) fixed += 1;
    else failed += 1;
  }

  return {
    attempted: toFetch.size,
    fixed,
    failed,
  };
}

async function handleMessage(message) {
  switch (message?.type) {
    case "GET_SETTINGS": {
      const settings = await getSettings();
      return { ok: true, settings };
    }
    case "SET_TRACKING": {
      const settings = await setTrackingEnabled(Boolean(message.enabled));
      return { ok: true, settings };
    }
    case "RECORD_WATCH": {
      const payload = message.payload || {};
      const result = await recordWatch(payload);
      if (
        payload.videoId &&
        (result.recorded ||
          result.reason === "same_session" ||
          result.reason === "loop_debounce")
      ) {
        await enrichTitle(payload.videoId, { force: true });
      }
      return { ok: true, ...result };
    }
    case "GET_REWATCHES": {
      const rangeMs =
        message.rangeMs === null || message.rangeMs === undefined
          ? Infinity
          : Number(message.rangeMs);

      // Always try to heal duplicate / missing titles before returning
      const repair = await repairAllTitles({ forceAll: false });
      const data = await getRewatches(rangeMs);
      return { ok: true, data, repair };
    }
    case "REPAIR_TITLES": {
      const forceAll = Boolean(message.forceAll);
      const repair = await repairAllTitles({ forceAll });
      const rangeMs =
        message.rangeMs === null || message.rangeMs === undefined
          ? Infinity
          : Number(message.rangeMs);
      const data = await getRewatches(rangeMs);
      return { ok: true, data, repair };
    }
    case "DELETE_VIDEO": {
      const videoId = message.videoId;
      if (!videoId) return { ok: false, error: "missing_video_id" };
      const result = await removeVideo(videoId);
      const rangeMs =
        message.rangeMs === null || message.rangeMs === undefined
          ? Infinity
          : Number(message.rangeMs);
      const data = await getRewatches(rangeMs);
      return { ok: true, ...result, data };
    }
    default:
      return { ok: false, error: "unknown_message" };
  }
}
