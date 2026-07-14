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
  let shutDown = false;

  function extensionAlive() {
    try {
      return Boolean(chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  function tearDown() {
    if (shutDown) return;
    shutDown = true;
    clearTimeout(debounceTimer);
    detachVideo();
    try {
      videoObserver?.disconnect();
    } catch {
      /* ignore */
    }
    videoObserver = null;
  }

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

  function sendWatch(videoId, source = "navigate") {
    if (shutDown || !extensionAlive()) {
      tearDown();
      return;
    }

    const url = `https://www.youtube.com/watch?v=${videoId}`;

    try {
      chrome.runtime.sendMessage({
        type: "RECORD_WATCH",
        payload: {
          videoId,
          title: "",
          url,
          watchedAt: Date.now(),
          source,
        },
      });
    } catch {
      // Extension was reloaded — old content script is dead. Refresh the tab.
      tearDown();
    }
  }

  function queueWatch() {
    if (shutDown || !extensionAlive()) {
      tearDown();
      return;
    }

    const videoId = getVideoIdFromUrl();
    if (!videoId) {
      detachVideo();
      return;
    }

    lastQueuedId = videoId;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (shutDown || !extensionAlive()) {
        tearDown();
        return;
      }
      if (getVideoIdFromUrl() !== lastQueuedId) return;
      sendWatch(lastQueuedId, "navigate");
      attachToPlayer();
    }, DEBOUNCE_MS);
  }

  function recordLoop() {
    if (shutDown || !extensionAlive()) {
      tearDown();
      return;
    }

    const videoId = getVideoIdFromUrl();
    if (!videoId) return;

    const now = Date.now();
    if (now - lastLoopAt < 1500) return;
    lastLoopAt = now;
    maxReached = 0;
    sendWatch(videoId, "loop");
  }

  function onTimeUpdate(event) {
    if (shutDown || !extensionAlive()) {
      tearDown();
      return;
    }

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

    if (wasNearEnd && nowNearStart && hadEnoughProgress) {
      recordLoop();
    }

    lastTime = t;
  }

  function onEnded(event) {
    if (shutDown || !extensionAlive()) {
      tearDown();
      return;
    }

    const video = event.target;
    if (!(video instanceof HTMLVideoElement)) return;

    window.setTimeout(() => {
      if (shutDown || !extensionAlive()) return;
      if (getVideoIdFromUrl() == null) return;
      if (video.paused && !video.loop) return;
      if (video.currentTime <= Math.min(LOOP_NEAR_START_S, 3)) {
        recordLoop();
      }
    }, 400);
  }

  function detachVideo() {
    if (!boundVideo) return;
    try {
      boundVideo.removeEventListener("timeupdate", onTimeUpdate);
      boundVideo.removeEventListener("ended", onEnded);
    } catch {
      /* ignore */
    }
    boundVideo = null;
    lastTime = 0;
    maxReached = 0;
  }

  function attachToPlayer() {
    if (shutDown || !extensionAlive()) {
      tearDown();
      return;
    }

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
      if (shutDown || !extensionAlive()) {
        tearDown();
        return;
      }
      if (!getVideoIdFromUrl()) return;
      attachToPlayer();
    });
    videoObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  function onNavigate() {
    if (shutDown || !extensionAlive()) {
      tearDown();
      return;
    }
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
