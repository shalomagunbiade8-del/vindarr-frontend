/* =========================================================
   VINDARR GUEST DISCOVERY
   Stories + Jobs preview before login
========================================================= */

"use strict";

(() => {
  const API_BASE =
    (typeof API_BASE_URL !== "undefined" && API_BASE_URL)
      ? API_BASE_URL.replace(/\/+$/, "")
      : "https://vindarr-backend.onrender.com";

  const PREVIEW_LIMIT = 10;
  const PAGE_SIZE = 10;

  const SESSION_KEY = "vindarr_guest_discovery_session";
  const VIEWS_KEY = "vindarr_guest_discovery_views";

  let activeFeed = "stories";
  let currentIndex = 0;
  let currentPage = 1;
  let hasMore = true;
  let isLoading = false;
  let currentItems = [];
  let currentItemKey = "";
  let touchStartY = 0;

  const state = {
    stories: {
      items: [],
      viewed: [],
      page: 1,
      hasMore: true,
      loaded: false
    },
    jobs: {
      items: [],
      viewed: [],
      page: 1,
      hasMore: true,
      loaded: false
    }
  };

  const el = {};

  function getElement(id) {
    return document.getElementById(id);
  }

  function cacheElements() {
    [
      "discoveryCard",
      "discoveryMedia",
      "discoveryTitle",
      "discoveryAvatar",
      "discoveryAuthor",
      "discoveryTime",
      "discoveryDescription",
      "discoveryProgressText",
      "discoveryProgressCount",
      "discoveryLoading",
      "discoveryError",
      "discoveryErrorText",
      "retryDiscoveryBtn",
      "nextDiscoveryBtn",
      "guestGate",
      "guestGateBack",
      "storiesSwitch",
      "jobsSwitch"
    ].forEach(id => {
      el[id] = getElement(id);
    });
  }

  function getSessionId() {
    let sessionId = sessionStorage.getItem(SESSION_KEY);

    if (!sessionId) {
      sessionId = (
        window.crypto &&
        typeof window.crypto.randomUUID === "function"
      )
        ? window.crypto.randomUUID()
        : `vindarr_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;

      sessionStorage.setItem(SESSION_KEY, sessionId);
    }

    return sessionId;
  }

  function readViewState() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(VIEWS_KEY) || "{}");

      return {
        stories: Array.isArray(saved.stories) ? saved.stories : [],
        jobs: Array.isArray(saved.jobs) ? saved.jobs : []
      };
    } catch {
      return { stories: [], jobs: [] };
    }
  }

  function saveViewState() {
    sessionStorage.setItem(
      VIEWS_KEY,
      JSON.stringify({
        stories: state.stories.viewed,
        jobs: state.jobs.viewed
      })
    );
  }

  function setLoading(show) {
    if (el.discoveryLoading) {
      el.discoveryLoading.hidden = !show;
    }
  }

  function showError(message) {
    if (el.discoveryErrorText) {
      el.discoveryErrorText.textContent = message;
    }

    if (el.discoveryError) {
      el.discoveryError.hidden = false;
    }
  }

  function hideError() {
    if (el.discoveryError) {
      el.discoveryError.hidden = true;
    }
  }

  function showGate() {
    if (el.guestGate) {
      el.guestGate.hidden = false;
    }

    if (el.discoveryLoading) {
      el.discoveryLoading.hidden = true;
    }

    const video = el.discoveryMedia?.querySelector("video");
    video?.pause();
  }

  function hideGate() {
    if (el.guestGate) {
      el.guestGate.hidden = true;
    }
  }

  function normalizeResponse(payload) {
    if (Array.isArray(payload)) {
      return {
        data: payload,
        hasMore: false,
        total: payload.length
      };
    }

    return {
      data: Array.isArray(payload?.data) ? payload.data : [],
      hasMore: Boolean(payload?.hasMore),
      total: Number(payload?.total || 0)
    };
  }

  async function fetchPage(feed, page) {
    const sessionId = getSessionId();

    let url;

    if (feed === "stories") {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        session: sessionId
      });

      url = `${API_BASE}/stories?${params.toString()}`;
    } else {
      const params = new URLSearchParams({
  page: String(page),
  limit: String(PAGE_SIZE),
  type: "all",
  session: sessionId
});

url = `${API_BASE}/jobs?${params.toString()}`;
    }

    const headers = {
      "Accept": "application/json"
    };

    // Guests normally have no token. If one exists, send it.
    const token = localStorage.getItem("token");
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      method: "GET",
      headers,
      credentials: "omit"
    });

    if (!response.ok) {
      let message = `Unable to load ${feed}.`;

      try {
        const error = await response.json();
        if (error?.message) {
          message = Array.isArray(error.message)
            ? error.message.join(", ")
            : error.message;
        }
      } catch {}

      throw new Error(message);
    }

    return normalizeResponse(await response.json());
  }

  async function loadFeed(feed, reset = false) {
    if (isLoading) return;

    const feedState = state[feed];

    if (reset) {
      feedState.items = [];
      feedState.page = 1;
      feedState.hasMore = true;
      feedState.loaded = false;
    }

    if (feedState.loaded && !feedState.hasMore) {
      return;
    }

    isLoading = true;
    hideError();
    setLoading(true);

    try {
      const page = feedState.page;
      const result = await fetchPage(feed, page);

      const existingIds = new Set(
        feedState.items.map(item => String(item.id))
      );

      const freshItems = result.data.filter(item => {
        const id = String(item.id ?? "");
        return id && !existingIds.has(id);
      });

      feedState.items.push(...freshItems);
      feedState.hasMore = result.hasMore;
      feedState.page = page + 1;
      feedState.loaded = true;

      if (!feedState.items.length) {
        showError(
          feed === "stories"
            ? "There are no public stories available right now. Please check back soon."
            : "There are no public job or talent videos available right now. Please check back soon."
        );
        return;
      }

      if (feed === activeFeed && currentItemKey === "") {
        currentIndex = 0;
        renderCurrentItem();
      }
    } catch (error) {
      console.error(`Vindarr ${feed} discovery error:`, error);
      showError(error.message || "Unable to load discoveries. Check your connection and try again.");
    } finally {
      isLoading = false;
      setLoading(false);
    }
  }

  function setActiveFeed(feed) {
    if (!["stories", "jobs"].includes(feed)) return;

    activeFeed = feed;
    currentIndex = 0;
    currentItemKey = "";

    hideGate();
    hideError();

    el.storiesSwitch?.classList.toggle("active", feed === "stories");
    el.jobsSwitch?.classList.toggle("active", feed === "jobs");

    if (el.discoveryProgressText) {
      el.discoveryProgressText.textContent =
        feed === "stories" ? "Explore Stories" : "Explore Jobs";
    }

    const feedState = state[feed];

    if (feedState.viewed.length >= PREVIEW_LIMIT) {
      showGate();
      return;
    }

    if (feedState.items.length) {
      renderCurrentItem();
      return;
    }

    loadFeed(feed, true);
  }

  function getItemId(item) {
    return String(item?.id ?? "");
  }

  function getItemMediaUrl(item) {
    if (activeFeed === "jobs") {
      return item.videoUrl || item.video || "";
    }

    if (item.mediaType === "video" || item.videoUrl) {
      return item.videoUrl || "";
    }

    return item.imageUrl || item.image || "";
  }

  function isVideoItem(item) {
    if (activeFeed === "jobs") {
      return Boolean(item.videoUrl || item.video);
    }

    return item.mediaType === "video" || Boolean(item.videoUrl);
  }

  function safeText(value, fallback = "") {
    if (value === null || value === undefined) return fallback;
    return String(value).trim() || fallback;
  }

  function formatTime(dateValue) {
    if (!dateValue) return "Discover";

    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return "Discover";

    const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));

    if (seconds < 60) return "Just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr`;

    return `${Math.floor(seconds / 86400)} d`;
  }

  function createMedia(item) {
    const mediaUrl = getItemMediaUrl(item);

    if (!mediaUrl) {
      return null;
    }

    if (isVideoItem(item)) {
      const video = document.createElement("video");
      video.src = mediaUrl;
      video.autoplay = true;
      video.loop = true;
      // video.muted = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.setAttribute("aria-label", "Discovery video");

      video.addEventListener("click", () => {
        // video.muted = !video.muted;
      });

      video.play().catch(() => {
        // Autoplay may be restricted by the browser.
      });

      return video;
    }

    const image = document.createElement("img");
    image.src = mediaUrl;
    image.alt = safeText(item.title, "Vindarr discovery");
    image.loading = "eager";

    return image;
  }

  function markViewed(item) {
    const id = getItemId(item);
    if (!id) return;

    const feedState = state[activeFeed];

    if (!feedState.viewed.includes(id)) {
      feedState.viewed.push(id);
      saveViewState();
    }

    updateProgress();
  }

  function updateProgress() {
    const feedState = state[activeFeed];
    const count = feedState.viewed.length;

    if (el.discoveryProgressCount) {
      el.discoveryProgressCount.textContent =
        `${Math.min(count, PREVIEW_LIMIT)} / ${PREVIEW_LIMIT}`;
    }
  }

  function renderCurrentItem() {
    const feedState = state[activeFeed];

    if (feedState.viewed.length >= PREVIEW_LIMIT) {
      showGate();
      return;
    }

    const item = feedState.items[currentIndex];

    if (!item) {
      if (feedState.hasMore) {
        loadFeed(activeFeed);
      } else if (feedState.items.length) {
        showGate();
      } else {
        showError("No discoveries are available at the moment.");
      }
      return;
    }

    const id = getItemId(item);
    currentItemKey = `${activeFeed}:${id}`;

    const media = createMedia(item);

    if (el.discoveryMedia) {
      el.discoveryMedia.replaceChildren();

      if (media) {
        el.discoveryMedia.appendChild(media);
      } else {
        const fallback = document.createElement("div");
        fallback.className = "discovery-placeholder";
        fallback.innerHTML =
          '<i class="bi bi-play-circle"></i><span>Discover something real.</span>';
        el.discoveryMedia.appendChild(fallback);
      }
    }

    const title = safeText(
      item.title,
      activeFeed === "stories" ? "A story worth discovering." : "A new opportunity."
    );

    const description = safeText(
      activeFeed === "stories"
        ? item.content
        : item.description,
      ""
    );

    const author = safeText(
      activeFeed === "stories"
        ? (item.author || item.username)
        : (item.username || item.organization),
      "Vindarr community"
    );

    const avatar = safeText(
      item.avatar,
      "https://i.pravatar.cc/100"
    );

    if (el.discoveryTitle) {
      el.discoveryTitle.textContent = title;
    }

    if (el.discoveryDescription) {
      el.discoveryDescription.textContent = description;
      el.discoveryDescription.hidden = !description;
    }

    if (el.discoveryAuthor) {
      el.discoveryAuthor.textContent = author;
    }

    if (el.discoveryAvatar) {
      el.discoveryAvatar.src = avatar;
      el.discoveryAvatar.onerror = () => {
        el.discoveryAvatar.src = "https://i.pravatar.cc/100";
      };
    }

    if (el.discoveryTime) {
      el.discoveryTime.textContent = formatTime(item.createdAt);
    }

    markViewed(item);
    hideGate();
    hideError();
  }

  async function goToNextItem() {
    const feedState = state[activeFeed];

    if (feedState.viewed.length >= PREVIEW_LIMIT) {
      showGate();
      return;
    }

    const nextIndex = currentIndex + 1;

    if (nextIndex < feedState.items.length) {
      currentIndex = nextIndex;
      currentItemKey = "";
      renderCurrentItem();
      return;
    }

    if (feedState.hasMore) {
      await loadFeed(activeFeed);

      if (currentIndex + 1 < feedState.items.length) {
        currentIndex++;
        currentItemKey = "";
        renderCurrentItem();
      } else if (!feedState.hasMore) {
        showGate();
      }

      return;
    }

    // If the backend has fewer than ten items, don't pretend
    // the user has seen ten. Explain that the preview has ended.
    showGate();
  }

  function retryCurrentFeed() {
    hideError();
    loadFeed(activeFeed, !state[activeFeed].loaded);
  }

  function bindEvents() {
    el.storiesSwitch?.addEventListener("click", () => {
      setActiveFeed("stories");
    });

    el.jobsSwitch?.addEventListener("click", () => {
      setActiveFeed("jobs");
    });

    el.nextDiscoveryBtn?.addEventListener("click", goToNextItem);

    el.retryDiscoveryBtn?.addEventListener("click", retryCurrentFeed);

    el.guestGateBack?.addEventListener("click", () => {
      hideGate();
      // The visitor can still switch between Stories and Jobs.
      // The preview counter remains in this browser session.
    });

    const card = el.discoveryCard;

    card?.addEventListener("touchstart", event => {
      touchStartY = event.changedTouches[0]?.clientY || 0;
    }, { passive: true });

    card?.addEventListener("touchend", event => {
      const endY = event.changedTouches[0]?.clientY || 0;
      const distance = touchStartY - endY;

      if (distance > 65) {
        goToNextItem();
      }
    }, { passive: true });

    card?.addEventListener("wheel", event => {
      if (event.deltaY > 35) {
        goToNextItem();
      }
    }, { passive: true });
  }

  async function initialize() {
    cacheElements();

    const savedViews = readViewState();

    state.stories.viewed = savedViews.stories;
    state.jobs.viewed = savedViews.jobs;

    bindEvents();

    // Keep the guest discovery session for this browser tab/session.
    getSessionId();

    if (state.stories.viewed.length >= PREVIEW_LIMIT) {
      setActiveFeed("stories");
      return;
    }

    setActiveFeed("stories");
  }

  document.addEventListener("DOMContentLoaded", initialize);
})();
