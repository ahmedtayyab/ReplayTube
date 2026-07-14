import {
  getRewatches,
  getSettings,
  recordWatch,
  setTrackingEnabled,
} from "../lib/storage.js";

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get([
    "trackingEnabled",
    "watches",
  ]);
  const patch = {};
  if (existing.trackingEnabled === undefined) {
    patch.trackingEnabled = false;
  }
  if (!Array.isArray(existing.watches)) {
    patch.watches = [];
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
      const result = await recordWatch(message.payload || {});
      return { ok: true, ...result };
    }
    case "GET_REWATCHES": {
      const rangeMs =
        message.rangeMs === null || message.rangeMs === undefined
          ? Infinity
          : Number(message.rangeMs);
      const data = await getRewatches(rangeMs);
      return { ok: true, data };
    }
    default:
      return { ok: false, error: "unknown_message" };
  }
}
