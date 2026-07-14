(() => {
  const DEBOUNCE_MS = 800;
  const LOOP_NEAR_END = 0.9;
  const LOOP_NEAR_START_S = 2.5;

  let lastQueuedId = null;
  let debounceTimer = null;
  let boundVideo = null;
  let lastTime = 0;
  let maxReached = 0;
  let lastLoopAt = 0;
  let videoObserver = null;

  function getVideoIdFromUrl(url = location.href) {
    try {
      const parsed = new URL(url);
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v");
      }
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

  function sendWatch(videoId, source = "navigate") {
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
          source,
        },
      },
      () => {
        void chrome.runtime.lastError;
      }
    );

    if (source !== "navigate") return;

    // Title often arrives after navigation; update label only (doesn't add a watch)
    setTimeout(() => {
      if (getVideoIdFromUrl() !== videoId) return;
      const laterTitle = getVideoTitle();
      if (!laterTitle || laterTitle === title) return;
      chrome.runtime.sendMessage(
        {
          type: "RECORD_WATCH",
          payload: {
            videoId,
            title: laterTitle,
            url,
            watchedAt: Date.now(),
            source: "title_update",
          },
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    }, 2500);
  }

  function queueWatch() {
    const videoId = getVideoIdFromUrl();
    if (!videoId) {
      detachVideo();
      return;
    }

    lastQueuedId = videoId;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (getVideoIdFromUrl() !== lastQueuedId) return;
      sendWatch(lastQueuedId, "navigate");
      attachToPlayer();
    }, DEBOUNCE_MS);
  }

  function recordLoop() {
    const videoId = getVideoIdFromUrl();
    if (!videoId) return;

    const now = Date.now();
    if (now - lastLoopAt < 1500) return;
    lastLoopAt = now;
    maxReached = 0;
    sendWatch(videoId, "loop");
  }

  function onTimeUpdate(event) {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement)) return;

    const duration = video.duration;
    if (!duration || !Number.isFinite(duration) || duration < 3) {
      lastTime = video.currentTime;
      return;
    }

    const t = video.currentTime;
    if (t > maxReached) maxReached = t;

    const wasNearEnd = lastTime >= duration * LOOP_NEAR_END;
    const nowNearStart = t <= Math.min(LOOP_NEAR_START_S, duration * 0.12);
    const hadEnoughProgress = maxReached >= duration * LOOP_NEAR_END;

    // Completed playthrough then restarted (loop button / replay / HTML5 loop)
    if (wasNearEnd && nowNearStart && hadEnoughProgress) {
      recordLoop();
    }

    lastTime = t;
  }

  function onEnded(event) {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement)) return;

    // YouTube often seeks back and plays again when Loop is on
    window.setTimeout(() => {
      if (getVideoIdFromUrl() == null) return;
      if (video.paused && !video.loop) return;
      if (video.currentTime <= Math.min(LOOP_NEAR_START_S, 3)) {
        recordLoop();
      }
    }, 400);
  }

  function detachVideo() {
    if (!boundVideo) return;
    boundVideo.removeEventListener("timeupdate", onTimeUpdate);
    boundVideo.removeEventListener("ended", onEnded);
    boundVideo = null;
    lastTime = 0;
    maxReached = 0;
  }

  function attachToPlayer() {
    const video =
      document.querySelector("video.html5-main-video") ||
      document.querySelector("#movie_player video") ||
      document.querySelector("ytd-player video") ||
      document.querySelector("video");

    if (!video || video === boundVideo) return;

    detachVideo();
    boundVideo = video;
    lastTime = video.currentTime || 0;
    maxReached = lastTime;
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("ended", onEnded);
  }

  function ensureVideoObserver() {
    if (videoObserver) return;
    videoObserver = new MutationObserver(() => {
      if (!getVideoIdFromUrl()) return;
      attachToPlayer();
    });
    videoObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  function onNavigate() {
    lastLoopAt = 0;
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

  ensureVideoObserver();
  queueWatch();
})();
