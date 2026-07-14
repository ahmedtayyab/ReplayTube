(() => {
  const DEBOUNCE_MS = 800;
  let lastQueuedId = null;
  let debounceTimer = null;

  function getVideoIdFromUrl(url = location.href) {
    try {
      const parsed = new URL(url);
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v");
      }
      // Shorts: /shorts/VIDEO_ID
      const shorts = parsed.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{6,})/);
      if (shorts) return shorts[1];
    } catch {
      /* ignore */
    }
    return null;
  }

  function getVideoTitle() {
    const meta = document.querySelector('meta[name="title"]');
    if (meta?.content) return meta.content.replace(/\s*-\s*YouTube\s*$/i, "").trim();

    const h1 =
      document.querySelector("h1.ytd-watch-metadata yt-formatted-string") ||
      document.querySelector("h1 yt-formatted-string") ||
      document.querySelector("#title h1");
    if (h1?.textContent?.trim()) return h1.textContent.trim();

    if (document.title) {
      return document.title.replace(/\s*-\s*YouTube\s*$/i, "").trim();
    }
    return "";
  }

  function queueWatch() {
    const videoId = getVideoIdFromUrl();
    if (!videoId) return;

    lastQueuedId = videoId;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (getVideoIdFromUrl() !== lastQueuedId) return;
      sendWatch(lastQueuedId);
    }, DEBOUNCE_MS);
  }

  function sendWatch(videoId) {
    const title = getVideoTitle();
    const url = `https://www.youtube.com/watch?v=${videoId}`;

    chrome.runtime.sendMessage(
      {
        type: "RECORD_WATCH",
        payload: {
          videoId,
          title,
          url,
          watchedAt: Date.now(),
        },
      },
      () => {
        // Ignore errors when the extension context was reloaded
        void chrome.runtime.lastError;
      }
    );

    // Title often arrives after navigation; retry once for a better label
    setTimeout(() => {
      if (getVideoIdFromUrl() !== videoId) return;
      const laterTitle = getVideoTitle();
      if (!laterTitle || laterTitle === title) return;
      chrome.runtime.sendMessage(
        {
          type: "RECORD_WATCH",
          payload: { videoId, title: laterTitle, url, watchedAt: Date.now() },
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    }, 2500);
  }

  function onNavigate() {
    queueWatch();
  }

  document.addEventListener("yt-navigate-finish", onNavigate);
  window.addEventListener("yt-page-data-updated", onNavigate);
  window.addEventListener("popstate", onNavigate);

  const originalPushState = history.pushState;
  history.pushState = function (...args) {
    const result = originalPushState.apply(this, args);
    onNavigate();
    return result;
  };

  const originalReplaceState = history.replaceState;
  history.replaceState = function (...args) {
    const result = originalReplaceState.apply(this, args);
    onNavigate();
    return result;
  };

  // Initial page load
  queueWatch();
})();
