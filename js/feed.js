/* =========================================================
   VINDARR GENERAL FEED
   Immersive video and content discovery
========================================================= */


/* =========================================================
   STATE
========================================================= */

let posts = [];
let page = 1;
let loadingMore = false;
let requestInProgress = false;
let hasMore = true;

let videoObserver = null;
let activeCardObserver = null;

let lastTap = 0;
let requestedVideoOpened = false;

const savedState = new Map();
const followedCreators = new Set();
const understoodPosts = new Set();
const understandInFlight = new Set();

const feed = document.getElementById("feed");


/* =========================================================
   URL PARAMETERS
========================================================= */

const params = new URLSearchParams(window.location.search);
const videoId = params.get("video");


// =====================================
// DISCOVERY FEED SESSION
// =====================================

const feedSession = (() => {

  if (
    window.crypto &&
    typeof window.crypto.randomUUID === "function"
  ) {
    return window.crypto.randomUUID();
  }

  return (
    Date.now().toString(36) +
    Math.random().toString(36).slice(2) +
    Math.random().toString(36).slice(2)
  );

})();

/* =========================================================
   API BASE
========================================================= */

const FEED_API_BASE =
  typeof API_BASE_URL !== "undefined"
    ? API_BASE_URL
    : typeof API !== "undefined"
      ? API
      : "https://vindarr-backend.onrender.com";


/* =========================================================
   FOLLOWED CREATORS
========================================================= */

function loadFollowedCreators() {
  try {
    const stored = JSON.parse(
      localStorage.getItem("vindarr_followed_creators") || "[]"
    );

    if (Array.isArray(stored)) {
      stored.forEach(id => followedCreators.add(String(id)));
    }
  } catch (error) {
    console.warn("Could not load followed creators:", error);
  }
}

function saveFollowedCreators() {
  try {
    localStorage.setItem(
      "vindarr_followed_creators",
      JSON.stringify(Array.from(followedCreators))
    );
  } catch (error) {
    console.warn("Could not save followed creators:", error);
  }
}

loadFollowedCreators();


/* =========================================================
   CREATOR HELPERS
========================================================= */

function getCreatorUsername(video) {
  return (
    video?.creatorUsername ||
    video?.username ||
    video?.creator?.username ||
    video?.user?.username ||
    ""
  );
}

function getCreatorId(video) {
  return (
    video?.creatorId ||
    video?.userId ||
    video?.creator?.id ||
    video?.user?.id ||
    null
  );
}

function resolveMediaUrl(value) {
  if (!value) return "";

  const media = String(value).trim();

  if (
    media.startsWith("http://") ||
    media.startsWith("https://") ||
    media.startsWith("data:")
  ) {
    return media;
  }

  if (media.startsWith("/")) {
    return FEED_API_BASE + media;
  }

  return FEED_API_BASE + "/" + media;
}

function getCreatorAvatar(video) {
  const avatar =
    video?.creatorAvatar ||
    video?.avatar ||
    video?.creator?.avatar ||
    video?.creator?.avatarUrl ||
    video?.user?.avatar ||
    video?.user?.avatarUrl ||
    "";

  return resolveMediaUrl(avatar) || "https://i.pravatar.cc/100";
}

function getCreatorProfileTarget(username) {
  return username
    ? `profile.html?user=${encodeURIComponent(username)}`
    : "profile.html";
}


/* =========================================================
   ACTIVE CREATOR AVATAR
========================================================= */

function setActiveCreator(video) {
  const button = document.getElementById("activeCreatorButton");
  const image = document.getElementById("activeCreatorAvatar");

  if (!button || !image || !video) return;

  const username = getCreatorUsername(video);
  const avatar = getCreatorAvatar(video);

  button.dataset.username = username;
  button.dataset.creatorId = getCreatorId(video) || "";

  button.style.display = "block";

  image.onerror = function () {
    this.onerror = null;
    this.src = "https://i.pravatar.cc/100";
  };

  image.src = avatar;

  button.setAttribute(
    "aria-label",
    username
      ? `View ${username}'s profile`
      : "View creator profile"
  );
}

function openActiveCreatorProfile(event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const button = document.getElementById("activeCreatorButton");
  const username = button?.dataset.username;

  if (username) {
    openCreatorProfile(username);
  }
}

function setupActiveCreatorObserver() {
  if (activeCardObserver) {
    activeCardObserver.disconnect();
    activeCardObserver = null;
  }

  if (!feed || !("IntersectionObserver" in window)) return;

  activeCardObserver = new IntersectionObserver(
    entries => {
      const visible = entries
        .filter(entry => entry.isIntersecting)
        .sort(
          (a, b) =>
            b.intersectionRatio - a.intersectionRatio
        );

      if (!visible.length) return;

      const card = visible[0].target;
      const id = card.dataset.videoId;

      const post = posts.find(
        item => String(item.id) === String(id)
      );

      if (post) {
        setActiveCreator(post);
      }
    },
    {
      threshold: [0.25, 0.5, 0.7, 0.9]
    }
  );

  feed.querySelectorAll(".video-card").forEach(card => {
    activeCardObserver.observe(card);
  });

  if (posts.length && !document.getElementById("activeCreatorButton")?.dataset.username) {
    setActiveCreator(posts[0]);
  }
}


/* =========================================================
   LOAD VIDEOS
========================================================= */

async function loadVideos(reset = true) {
  if (!feed) {
    console.error("Feed element #feed was not found.");
    return false;
  }

  if (requestInProgress) {
    return false;
  }

  requestInProgress = true;

  try {
    if (reset) {
      page = 1;
      hasMore = true;
      loadingMore = false;
      requestedVideoOpened = false;

      posts = [];
      savedState.clear();
      understoodPosts.clear();
      understandInFlight.clear();

      if (videoObserver) {
        videoObserver.disconnect();
        videoObserver = null;
      }

      if (activeCardObserver) {
        activeCardObserver.disconnect();
        activeCardObserver = null;
      }

      feed.innerHTML = "";
    }

    const requestedPage = page;

    const res = await fetch(
  `${FEED_API_BASE}/videos/feed?page=${requestedPage}&limit=10&session=${encodeURIComponent(feedSession)}&_=${Date.now()}`,
  {
    method: "GET",
    cache: "no-store"
  }
);

    if (!res.ok) {
      throw new Error(`Video request failed: ${res.status}`);
    }

    const result = await res.json();

    let videos = [];

    if (Array.isArray(result)) {
      videos = result;
    } else if (Array.isArray(result?.data)) {
      videos = result.data;
    } else if (Array.isArray(result?.videos)) {
      videos = result.videos;
    } else if (Array.isArray(result?.results)) {
      videos = result.results;
    }

    if (!videos.length) {
      hasMore = false;

      if (reset && posts.length === 0) {
        renderEmptyFeed();
      }

      return false;
    }

    const existingIds = new Set(
      posts.map(post => String(post.id))
    );

    const newVideos = videos.filter(video =>
      video &&
      video.id != null &&
      !existingIds.has(String(video.id))
    );

    if (typeof result?.hasMore === "boolean") {
      hasMore = result.hasMore;
    } else {
      hasMore = videos.length === 10;
    }

    if (!newVideos.length) {
      return false;
    }

    const startIndex = posts.length;

    posts.push(...newVideos);

    await loadSavedStates(newVideos);

    renderVideos(newVideos, reset, startIndex);

    return true;

  } catch (error) {
    console.error("Load videos failed:", error);

    if (feed && posts.length === 0) {
      feed.innerHTML = `
        <div class="empty-feed">
          <i class="bi bi-exclamation-circle"></i>
          <h3>Unable to load videos</h3>
          <p>${escapeHtml(error?.message || "Please try again later.")}</p>
          <button type="button" onclick="loadVideos(true)">
            Try Again
          </button>
        </div>
      `;
    }

    throw error;

  } finally {
    requestInProgress = false;
  }
}


/* =========================================================
   EMPTY FEED
========================================================= */

function renderEmptyFeed() {
  if (!feed) return;

  feed.innerHTML = `
    <div class="empty-feed">
      <i class="bi bi-camera-video"></i>
      <h3>No content yet</h3>
      <p>Be the first person to publish something.</p>
    </div>
  `;
}


/* =========================================================
   MEDIA URL
========================================================= */

function getMediaUrl(video) {
  if (!video) return "";

  let media = "";

  if (video.type === "ebook") {
    media = video.coverUrl || video.fileUrl || "";
  } else {
    media =
      video.videoUrl ||
      video.fileUrl ||
      video.coverUrl ||
      "";
  }

  return resolveMediaUrl(media);
}


/* =========================================================
   RENDER VIDEOS
========================================================= */

function renderVideos(
  videosToRender = posts,
  replace = false,
  startIndex = 0
) {
  if (!feed) return;

  if (!videosToRender.length && posts.length === 0) {
    renderEmptyFeed();
    return;
  }

  let html = "";

  videosToRender.forEach((video, index) => {
    if (!video || video.id == null) return;

    const videoIndex = startIndex + index;
    const id = Number(video.id);

    const safeId = escapeHtml(video.id);
    const mediaUrl = getMediaUrl(video);
    const lowerMediaUrl = mediaUrl.toLowerCase();

    const isVideo =
      video.type === "video" ||
      lowerMediaUrl.includes(".mp4") ||
      lowerMediaUrl.includes(".mov") ||
      lowerMediaUrl.includes(".webm") ||
      lowerMediaUrl.includes(".m3u8");

    const isEbook = video.type === "ebook";

    const isProduct =
      video.type === "fashion" ||
      video.type === "essential";

    const username = getCreatorUsername(video) || "creator";
    const creatorId = getCreatorId(video);

    const description =
      video.context ||
      video.description ||
      "";

    const title = video.title || "Vindarr content";

    const understandCount = Number(
      video.understandCount || 0
    );

    const commentCount = Array.isArray(video.comments)
      ? video.comments.length
      : Number(video.commentCount || 0);

    const saved = isVideoSaved(video.id);

    const isFollowed =
      creatorId != null &&
      followedCreators.has(String(creatorId));

    const isUnderstood = understoodPosts.has(String(video.id));

    const creatorUsernameJs = encodeURIComponent(username);

    html += `
      <article
        class="video-card"
        id="video-${safeId}"
        data-video-id="${safeId}"
        data-creator-username="${escapeHtml(username)}"
      >

        <!-- MEDIA -->

        ${
          isVideo
            ? `
              <video
                id="video${videoIndex}"
                src="${escapeHtml(mediaUrl)}"
                class="feed-video"
                loop
                playsinline
                preload="metadata"
                onclick="handleVideoTap(${videoIndex}, ${id}, event)"
              ></video>
            `
            : `
              <img
                src="${escapeHtml(mediaUrl)}"
                class="feed-image"
                alt="${escapeHtml(title)}"
                ${
                  isProduct
                    ? `onclick="openProduct(${id}, event)"`
                    : isEbook
                      ? `onclick="openEbook(${id}, event)"`
                      : ""
                }
                onerror="this.style.display='none'"
              >
            `
        }

        <!-- GRADIENT -->

        <div class="feed-video-gradient"></div>

        <!-- RIGHT ACTIONS -->

        <!-- RIGHT ACTIONS -->

<div class="video-overlay-right">

  <button
    type="button"
    class="video-action understand-action ${isUnderstood ? "understood" : ""}"
    id="understand-action-${safeId}"
    onclick="pressUnderstand('${safeId}', event)"
    aria-label="Love this post"
    aria-pressed="${isUnderstood}"
    title="Love"
  >
    <i class="bi ${isUnderstood ? "bi-heart-fill" : "bi-heart"}"></i>
    <span id="understand-${safeId}">
      ${formatCount(understandCount)}
    </span>
  </button>

  <button
    type="button"
    class="video-action comments"
    onclick="openCommentsPage('${safeId}', event)"
    aria-label="Comments"
    title="Comments"
  >
    <i class="bi bi-chat-dots-fill"></i>
    <span>${formatCount(commentCount)}</span>
  </button>

  <button
    type="button"
    class="video-action save-action ${saved ? "saved" : ""}"
    id="save-action-${safeId}"
    onclick="toggleSaveVideo('${safeId}', event)"
    aria-label="${saved ? "Remove from saved" : "Save post"}"
    title="Save"
  >
    <i class="bi ${saved ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
    <span>${saved ? "Saved" : "Save"}</span>
  </button>

  <button
    type="button"
    class="video-action share"
    onclick="shareContent('${safeId}', event)"
    aria-label="Share post"
    title="Share"
  >
    <i class="bi bi-send-fill"></i>
    <span>Share</span>
  </button>

  ${
    isEbook
      ? `
        <button
          type="button"
          class="video-action buy"
          onclick="openEbook('${safeId}', event)"
          aria-label="Read ebook"
          title="Read"
        >
          <i class="bi bi-book-half"></i>
          <span>Read</span>
        </button>
      `
      : isProduct
        ? `
          <button
            type="button"
            class="video-action shop"
            onclick="openProduct('${safeId}', event)"
            aria-label="Shop product"
            title="Shop"
          >
            <i class="bi bi-bag-heart-fill"></i>
            <span>Shop</span>
          </button>
        `
        : ""
  }

</div>

        <!-- CREATOR AND DESCRIPTION -->

        <div class="video-overlay-left">

          <div class="creator-row">

            <div class="creator-content">

              <div class="creator-line">

                <div
                  class="creator-name"
                  onclick="openCreatorProfile(decodeURIComponent('${creatorUsernameJs}'), event)"
                >
                  @${escapeHtml(username)}
                  <i class="bi bi-patch-check-fill verified-icon"></i>
                </div>

                ${
                  creatorId
                    ? `
                      <button
                        type="button"
                        class="follow-btn ${isFollowed ? "following" : ""}"
                        data-creator-id="${escapeHtml(creatorId)}"
                        onclick="followCreator('${escapeHtml(creatorId)}', decodeURIComponent('${creatorUsernameJs}'), event)"
                        ${isFollowed ? "disabled" : ""}
                      >
                        ${isFollowed ? "Followed" : "Follow"}
                      </button>
                    `
                    : ""
                }

              </div>

              ${
                description
                  ? `
                    <div
                      class="video-caption"
                      id="caption-${id}"
                    >
                      ${renderCaption(description, id)}
                    </div>
                  `
                  : ""
              }

            </div>

          </div>
        </div>

      </article>
    `;
  });

  if (replace) {
    feed.innerHTML = html;
  } else {
    feed.insertAdjacentHTML("beforeend", html);
  }

  setupVideoObserver();
  setupActiveCreatorObserver();
  setupLoadMore();
  openRequestedVideo();
}


/* =========================================================
   DESCRIPTION — TAP TO READ MORE
   Keeps the existing feed design and expands inline.
========================================================= */

function renderCaption(text, id) {
  const caption = String(text || '').trim();

  if (!caption) return '';

  const limit = 110;

  // Short descriptions display normally.
  if (caption.length <= limit) {
    return `
      <div class="description-text">
        ${escapeHtml(caption)}
      </div>
    `;
  }

  const shortText = caption.slice(0, limit).trimEnd();

  return `
    <div
      class="description-text collapsed"
      id="description-${id}"
      role="button"
      tabindex="0"
      aria-expanded="false"
      aria-label="Read full description"
      onclick="toggleDescription('${id}', event)"
      onkeydown="if(event.key === 'Enter' || event.key === ' '){toggleDescription('${id}', event)}"
    >
      <span class="description-short">
        ${escapeHtml(shortText)}…
      </span>

      <span
        class="description-full"
        id="description-full-${id}"
        style="display:none"
      >${escapeHtml(caption)}</span>

      <span
        class="read-more"
        id="read-more-${id}"
      >
        Read more
      </span>
    </div>
  `;
}


function toggleDescription(id, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const element = document.getElementById(
    `description-${id}`
  );

  if (!element) return;

  const shortText = element.querySelector(
    '.description-short'
  );

  const fullText = element.querySelector(
    '.description-full'
  );

  const button = element.querySelector(
    '.read-more'
  );

  if (!shortText || !fullText || !button) return;

  const expanded = element.classList.contains('expanded');

  if (expanded) {
    element.classList.remove('expanded');
    element.classList.add('collapsed');

    shortText.style.display = '';
    fullText.style.display = 'none';

    button.textContent = 'Read more';

    element.setAttribute('aria-expanded', 'false');
    element.setAttribute('aria-label', 'Read full description');

  } else {
    element.classList.remove('collapsed');
    element.classList.add('expanded');

    shortText.style.display = 'none';
    fullText.style.display = 'inline';

    button.textContent = 'Show less';

    element.setAttribute('aria-expanded', 'true');
    element.setAttribute('aria-label', 'Collapse description');
  }
}


/* =========================================================
   ESCAPE HTML
========================================================= */

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}


/* =========================================================
   COUNT FORMAT
========================================================= */

function formatCount(number) {
  const value = Number(number || 0);

  if (value >= 1000000) {
    return (
      (value / 1000000)
        .toFixed(1)
        .replace(".0", "") + "m"
    );
  }

  if (value >= 1000) {
    return (
      (value / 1000)
        .toFixed(1)
        .replace(".0", "") + "k"
    );
  }

  return value.toString();
}


/* =========================================================
   VIDEO AUTOPLAY
========================================================= */

function setupVideoObserver() {
  if (videoObserver) {
    videoObserver.disconnect();
    videoObserver = null;
  }

  if (!feed || !("IntersectionObserver" in window)) return;

  const videos = feed.querySelectorAll("video.feed-video");

  if (!videos.length) return;

  videoObserver = new IntersectionObserver(
    entries => {
      entries.forEach(entry => {
        const video = entry.target;

        if (
          entry.isIntersecting &&
          entry.intersectionRatio >= 0.7
        ) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      });
    },
    {
      threshold: [0, 0.7, 1]
    }
  );

  videos.forEach(video => {
    videoObserver.observe(video);
  });
}


/* =========================================================
   VIDEO TAP / DOUBLE TAP
========================================================= */

function handleVideoTap(index, contentId, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const now = Date.now();
  const video = document.getElementById(`video${index}`);

  if (!video) return;

  if (now - lastTap < 300) {
    pressUnderstand(contentId);
  } else {
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }

  lastTap = now;
}


/* =========================================================
   CREATOR PROFILE
========================================================= */

function openCreatorProfile(username, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  if (!username) return;

  window.location.href = getCreatorProfileTarget(username);
}


/* =========================================================
   FOLLOW CREATOR
========================================================= */

async function followCreator(creatorId, username, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const token = localStorage.getItem("token");

  if (!token) {
    window.location.href = "login.html";
    return;
  }

  if (!creatorId) {
    openCreatorProfile(username);
    return;
  }

  const creatorKey = String(creatorId);

  if (followedCreators.has(creatorKey)) {
    updateFollowButtons(creatorKey);
    return;
  }

  const button = event?.currentTarget;

  if (button) {
    button.disabled = true;
  }

  try {
    const res = await fetch(
      `${FEED_API_BASE}/purview/${encodeURIComponent(creatorId)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (res.status === 401) {
      logoutUser();
      return;
    }

    const data = await safeJsonResponse(res);

    const responseMessage = String(
      data?.message || ""
    ).toLowerCase();

    const alreadyFollowed =
      responseMessage.includes("already") ||
      responseMessage.includes("exists") ||
      responseMessage.includes("in purview");

    if (!res.ok && !alreadyFollowed) {
      throw new Error(
        data?.message || "Follow request failed."
      );
    }

    followedCreators.add(creatorKey);
    saveFollowedCreators();

    updateFollowButtons(creatorKey);

  } catch (error) {
    console.error("Follow failed:", error);

    if (button) {
      button.disabled = false;
    }

    alert(error?.message || "Unable to follow creator.");
  }
}

function updateFollowButtons(creatorId) {
  document.querySelectorAll(".follow-btn").forEach(button => {
    if (String(button.dataset.creatorId) !== String(creatorId)) {
      return;
    }

    button.textContent = "Followed";
    button.classList.add("following");
    button.disabled = true;
  });
}


/* =========================================================
   UNDERSTAND / LOVE
========================================================= */

async function pressUnderstand(contentId, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const key = String(contentId);

  if (understoodPosts.has(key) || understandInFlight.has(key)) {
    return;
  }

  const token = localStorage.getItem("token");

  if (!token) {
    window.location.href = "login.html";
    return;
  }

  understandInFlight.add(key);

  const button = document.getElementById(
    `understand-action-${contentId}`
  );

  if (button) {
    button.disabled = true;
  }

  try {
    const res = await fetch(
      `${FEED_API_BASE}/videos/${encodeURIComponent(contentId)}/understand`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (res.status === 401) {
      logoutUser();
      return;
    }

    const data = await safeJsonResponse(res);

    if (!res.ok) {
      throw new Error(
        data?.message || "Unable to update understanding."
      );
    }

    understoodPosts.add(key);

    if (button) {
      button.classList.add("understood");
      button.setAttribute("aria-pressed", "true");

      const icon = button.querySelector("i");

      if (icon) {
        icon.className = "bi bi-heart-fill";
      }
    }

    const countElement = document.getElementById(
      `understand-${contentId}`
    );

    if (countElement) {
      const updatedCount =
        data?.understandCount ??
        data?.video?.understandCount;

      if (updatedCount != null) {
        countElement.textContent = formatCount(updatedCount);

        const post = posts.find(
          item => String(item.id) === key
        );

        if (post) {
          post.understandCount = Number(updatedCount);
        }
      } else {
        const post = posts.find(
          item => String(item.id) === key
        );

        const nextCount =
          Number(post?.understandCount || 0) + 1;

        if (post) {
          post.understandCount = nextCount;
        }

        countElement.textContent = formatCount(nextCount);
      }
    }

  } catch (error) {
    console.error("Understand failed:", error);
    alert(error?.message || "Unable to understand this post.");

  } finally {
    understandInFlight.delete(key);

    if (button) {
      button.disabled = understoodPosts.has(key);
    }
  }
}


/* =========================================================
   COMMENTS
========================================================= */

function openCommentsPage(contentId, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  window.location.href =
    `comments.html?video=${encodeURIComponent(contentId)}`;
}


/* =========================================================
   CHECK SAVED CONTENT
========================================================= */

async function checkSavedContent(contentId) {
  const token = localStorage.getItem("token");

  if (!token) {
    return {
      saved: false,
      savedId: null
    };
  }

  try {
    const res = await fetch(
      `${FEED_API_BASE}/saved/check/${encodeURIComponent(contentId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (res.status === 401) {
      logoutUser();

      return {
        saved: false,
        savedId: null
      };
    }

    if (!res.ok) {
      throw new Error(`Saved check failed: ${res.status}`);
    }

    const data = await safeJsonResponse(res);

    const state = {
      saved: Boolean(data?.saved),
      savedId: data?.savedId || data?.id || null
    };

    savedState.set(String(contentId), state);

    return state;

  } catch (error) {
    console.error("Check saved state failed:", error);

    return {
      saved: false,
      savedId: null
    };
  }
}


/* =========================================================
   IS SAVED
========================================================= */

function isVideoSaved(contentId) {
  const state = savedState.get(String(contentId));

  return Boolean(state?.saved);
}


/* =========================================================
   LOAD SAVED STATES
========================================================= */

async function loadSavedStates(videos) {
  const token = localStorage.getItem("token");

  if (!token || !Array.isArray(videos) || !videos.length) {
    return;
  }

  await Promise.all(
    videos.map(video => {
      if (!video || video.id == null) {
        return Promise.resolve();
      }

      return checkSavedContent(video.id);
    })
  );
}


/* =========================================================
   TOGGLE SAVE
========================================================= */

async function toggleSaveVideo(contentId, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const token = localStorage.getItem("token");

  if (!token) {
    window.location.href = "login.html";
    return;
  }

  const key = String(contentId);

  let state = savedState.get(key);

  const button = document.getElementById(
    `save-action-${contentId}`
  );

  if (button) {
    button.disabled = true;
  }

  try {
    if (!state) {
      state = await checkSavedContent(contentId);
    }

    /* REMOVE SAVED CONTENT */

    if (state?.saved) {
      if (!state.savedId) {
        state = await checkSavedContent(contentId);
      }

      if (!state?.savedId) {
        throw new Error(
          "Saved item ID was not returned by the server."
        );
      }

      const res = await fetch(
        `${FEED_API_BASE}/saved/${encodeURIComponent(state.savedId)}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      if (res.status === 401) {
        logoutUser();
        return;
      }

      const data = await safeJsonResponse(res);

      if (!res.ok) {
        throw new Error(
          data?.message || "Unable to remove saved content."
        );
      }

      savedState.set(key, {
        saved: false,
        savedId: null
      });

      updateSaveButton(contentId, false);

      return;
    }

    /* SAVE CONTENT */

    const res = await fetch(
      `${FEED_API_BASE}/saved`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          contentId: Number(contentId)
        })
      }
    );

    if (res.status === 401) {
      logoutUser();
      return;
    }

    const data = await safeJsonResponse(res);

    if (!res.ok) {
      throw new Error(
        data?.message || "Unable to save content."
      );
    }

    const savedId =
      data?.data?.id ||
      data?.id ||
      data?.savedId ||
      null;

    savedState.set(key, {
      saved: true,
      savedId
    });

    updateSaveButton(contentId, true);

  } catch (error) {
    console.error("Save content failed:", error);

    alert(
      error?.message || "Unable to update saved content."
    );

  } finally {
    if (button) {
      button.disabled = false;
    }
  }
}


/* =========================================================
   UPDATE SAVE BUTTON
========================================================= */

function updateSaveButton(contentId, isSaved) {
  const button = document.getElementById(
    `save-action-${contentId}`
  );

  if (!button) return;

  const icon = button.querySelector("i");

  if (isSaved) {
    button.classList.add("saved");
    button.setAttribute("aria-label", "Remove from saved");

    if (icon) {
      icon.className = "bi bi-bookmark-fill";
    }
  } else {
    button.classList.remove("saved");
    button.setAttribute("aria-label", "Save content");

    if (icon) {
      icon.className = "bi bi-bookmark";
    }
  }
}


/* =========================================================
   SAFE JSON RESPONSE
========================================================= */

async function safeJsonResponse(response) {
  if (!response) return null;

  const text = await response.text();

  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return {
      message: text
    };
  }
}


/* =========================================================
   LOGOUT
========================================================= */

function logoutUser() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");

  window.location.href = "login.html";
}


/* =========================================================
   OPEN SAVED PAGE
========================================================= */

function openSavedPage() {
  window.location.href = "saved.html";
}


/* =========================================================
   SHARE CONTENT
========================================================= */

async function shareContent(id, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const content = posts.find(
    item => String(item.id) === String(id)
  );

  const title = String(
    content?.title || "Discover differently with Vindarr"
  ).trim();

  const description = String(
    content?.context || content?.description || ""
  ).trim();

  const contentType =
    content?.type === "ebook"
      ? "eBook"
      : (
          content?.type === "fashion" ||
          content?.type === "essential"
        )
          ? "product"
          : "video";

  const url =
    `${window.location.origin}/video.html?id=${encodeURIComponent(id)}`;

  let shareText =
    `Check out this ${contentType} on Vindarr: ${title}`;

  if (description) {
    const snippet =
      description.length > 180
        ? `${description.slice(0, 180).trimEnd()}…`
        : description;

    shareText += `\n\n${snippet}`;
  }

  shareText += "\n\nDiscover differently with Vindarr.";

  if (typeof navigator.share === "function") {
    try {
      await navigator.share({
        title,
        text: shareText,
        url
      });

      return;

    } catch (error) {
      if (error?.name === "AbortError") return;

      console.warn("Native share failed:", error);
    }
  }

  try {
    if (
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(
        `${title}\n\n${shareText}\n\n${url}`
      );

      alert("Vindarr content link copied.");

      return;
    }
  } catch (error) {
    console.warn("Clipboard failed:", error);
  }

  prompt("Copy this Vindarr link:", url);
}


/* =========================================================
   OPEN PRODUCT
========================================================= */

function openProduct(id, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  window.location.href =
    `product.html?id=${encodeURIComponent(id)}`;
}


/* =========================================================
   OPEN EBOOK
========================================================= */

function openEbook(id, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  window.location.href =
    `product.html?id=${encodeURIComponent(id)}`;
}


/* =========================================================
   LEGACY CAPTION HELPERS
========================================================= */

function expandCaption(id, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const shortText = document.getElementById(
    `caption-short-${id}`
  );

  const fullText = document.getElementById(
    `caption-full-${id}`
  );

  if (shortText) shortText.style.display = "none";

  if (fullText) fullText.style.display = "block";
}

function collapseCaption(id, event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const shortText = document.getElementById(
    `caption-short-${id}`
  );

  const fullText = document.getElementById(
    `caption-full-${id}`
  );

  if (fullText) fullText.style.display = "none";

  if (shortText) shortText.style.display = "block";
}


/* =========================================================
   OPEN REQUESTED VIDEO
========================================================= */

function openRequestedVideo() {
  if (!videoId || requestedVideoOpened) return;

  const target = document.getElementById(
    `video-${videoId}`
  );

  if (!target) return;

  requestedVideoOpened = true;

  setTimeout(() => {
    target.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

    target.classList.add("highlight-video");

    const post = posts.find(
      item => String(item.id) === String(videoId)
    );

    if (post) {
      setActiveCreator(post);
    }

  }, 300);
}


/* =========================================================
   LOAD MORE / SCROLL
========================================================= */

function setupLoadMore() {
  if (!feed) return;

  feed.removeEventListener(
    "scroll",
    handleInfiniteScroll
  );

  feed.addEventListener(
    "scroll",
    handleInfiniteScroll,
    {
      passive: true
    }
  );
}


/* =========================================================
   INFINITE SCROLL
========================================================= */

async function handleInfiniteScroll() {
  if (
    !feed ||
    loadingMore ||
    requestInProgress ||
    !hasMore
  ) {
    return;
  }

  const remaining =
    feed.scrollHeight -
    feed.scrollTop -
    feed.clientHeight;

  if (remaining > 600) return;

  loadingMore = true;

  const previousPage = page;
  page += 1;

  try {
    const loaded = await loadVideos(false);

    if (!loaded) {
      page = previousPage;

      if (!hasMore) {
        return;
      }
    }

  } catch (error) {
    console.error("Infinite scroll failed:", error);
    page = previousPage;

  } finally {
    loadingMore = false;
  }
}


/* =========================================================
   INITIAL LOAD
========================================================= */

document.addEventListener("DOMContentLoaded", async () => {
  try {
    await loadVideos(true);
    setupLoadMore();

  } catch (error) {
    console.error("Initial feed load failed:", error);
  }
});
