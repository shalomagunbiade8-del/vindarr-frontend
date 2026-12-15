// ===============================================
// VINDARR STORIES
// Full-screen story experience
// Video playback with sound and manual controls
// ===============================================

'use strict';

let stories = [];
let currentStory = null;

let page = 1;
let loadingStories = false;
let hasMoreStories = true;
let publishingStory = false;

let storyObserver = null;

const getToken = () => localStorage.getItem('token') || '';

const storyFeed = () => document.getElementById('storiesFeed');


// ===============================================
// STORY DISCOVERY SESSION
// ===============================================

function createStorySession() {
  if (
    window.crypto &&
    typeof window.crypto.randomUUID === 'function'
  ) {
    return window.crypto.randomUUID();
  }

  return (
    Date.now().toString(36) +
    Math.random().toString(36).slice(2) +
    Math.random().toString(36).slice(2)
  );
}

let storySession = createStorySession();

// ===============================================
// HELPERS
// ===============================================

function escapeStoryHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function storyDate(value) {
  if (typeof formatDate === 'function') {
    try {
      return formatDate(value);
    } catch (error) {
      console.warn('Story date formatting failed:', error);
    }
  }

  if (!value) return '';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function getStoryAvatar(story) {
  return (
    story.avatar ||
    story.user?.avatar ||
    'https://i.pravatar.cc/200'
  );
}

function getStoryUsername(story) {
  return (
    story.username ||
    story.user?.username ||
    'Vindarr member'
  );
}

function getStoryMediaType(story) {
  if (story.mediaType === 'video' || story.videoUrl) {
    return 'video';
  }

  return 'image';
}

function getStoryMediaUrl(story) {
  if (getStoryMediaType(story) === 'video') {
    return story.videoUrl || story.mediaUrl || '';
  }

  return (
    story.imageUrl ||
    story.image ||
    story.mediaUrl ||
    'https://images.unsplash.com/photo-1499750310107-5fef28a66643?q=80&w=1400&auto=format&fit=crop'
  );
}

function setStoryLoading(show) {
  const loader = document.getElementById('storyLoading');

  if (!loader) return;

  loader.classList.toggle('hidden', !show);
}

function setStoryStatus(message = '', type = '') {
  const status = document.getElementById('storyStatus');

  if (!status) return;

  status.textContent = message;
  status.className = 'story-status';

  if (type) {
    status.classList.add(type);
  }
}

async function readError(response) {
  try {
    const data = await response.json();

    if (Array.isArray(data.message)) {
      return data.message.join(', ');
    }

    return data.message || data.error || JSON.stringify(data);

  } catch {
    return 'Something went wrong. Please try again.';
  }
}

// ===============================================
// LOAD STORIES
// ===============================================

async function loadStories() {
  if (loadingStories) return;

  if (!hasMoreStories && page > 1) return;

  loadingStories = true;

  if (page === 1) {
    setStoryLoading(true);
  }

  try {
    const headers = {
      Accept: 'application/json'
    };

    const token = getToken();

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(
  `${API_BASE_URL}/stories?page=${page}&limit=6&session=${encodeURIComponent(storySession)}`,
  {
    headers,
    cache: 'no-store',
  }
);

    if (!response.ok) {
      throw new Error(await readError(response));
    }

    const result = await response.json();

    const newStories = Array.isArray(result)
      ? result
      : Array.isArray(result.data)
        ? result.data
        : Array.isArray(result.results)
          ? result.results
          : [];

    if (page === 1) {
      stories = newStories;
    } else {
      const existingIds = new Set(
        stories.map(story => String(story.id))
      );

      newStories.forEach(story => {
        if (!existingIds.has(String(story.id))) {
          stories.push(story);
        }
      });
    }

    if (typeof result.hasMore === 'boolean') {
      hasMoreStories = result.hasMore;

    } else if (typeof result.total === 'number') {
      hasMoreStories = stories.length < result.total;

    } else {
      hasMoreStories = newStories.length > 0;
    }

    renderStories();

  } catch (error) {
    console.error('Stories loading error:', error);

    if (page === 1) {
      renderStoryError(
        error.message || 'Unable to load stories.'
      );
    }

  } finally {
    loadingStories = false;
    setStoryLoading(false);
  }
}

// ===============================================
// RENDER STORY FEED
// ===============================================

function renderStories() {
  const feed = storyFeed();

  if (!feed) return;

  if (!stories.length) {
    feed.innerHTML = `
      <section class="story-state">

        <i class="bi bi-camera-reels"></i>

        <h2>No stories yet</h2>

        <p>
          Discover stories from the Vindarr community
          or publish the first one.
        </p>

        <button type="button" onclick="openStoryModal()">
          <i class="bi bi-plus-lg"></i>
          Create a story
        </button>

      </section>
    `;

    return;
  }

  feed.innerHTML = stories.map((story, index) => {
    const id = escapeStoryHtml(story.id);
    const title = escapeStoryHtml(story.title || 'Untitled story');
    const content = escapeStoryHtml(story.content || '');
    const username = escapeStoryHtml(getStoryUsername(story));
    const avatar = escapeStoryHtml(getStoryAvatar(story));

    const mediaType = getStoryMediaType(story);
    const mediaUrl = escapeStoryHtml(getStoryMediaUrl(story));

    const date = escapeStoryHtml(
      storyDate(story.createdAt)
    );

    const savedStories = readSavedStories();

    const isSaved = savedStories.includes(
      String(story.id)
    );

    const activeDot = index % 7;

    const progressDots = Array.from(
      { length: 7 },
      (_, dotIndex) => `
        <span class="story-progress-dot ${dotIndex === activeDot ? 'active' : ''}"></span>
      `
    ).join('');

    const mediaMarkup = mediaType === 'video'
      ? `
        <video
          class="story-feed-image story-feed-video"
          src="${mediaUrl}"
          playsinline
          controls
          loop
          preload="${index === 0 ? 'auto' : 'metadata'}"
          aria-label="${title}"
        ></video>
      `
      : `
        <img
          src="${mediaUrl}"
          class="story-feed-image"
          alt="${title}"
          loading="${index === 0 ? 'eager' : 'lazy'}"
          onerror="this.onerror=null;this.src='https://images.unsplash.com/photo-1499750310107-5fef28a66643?q=80&w=1400&auto=format&fit=crop';"
        >
      `;

    const videoActions = mediaType === 'video'
      ? `
        <div class="story-action story-video-play-action">

          <button
            type="button"
            class="story-video-play-btn"
            onclick="toggleStoryVideoPlayback('${id}', this)"
            aria-label="Play video"
            title="Play video"
          >
            <i class="bi bi-play-fill"></i>
          </button>

          <span>Play</span>

        </div>

        <div class="story-action story-video-sound-action">

          <button
            type="button"
            class="story-video-sound-btn"
            onclick="toggleStoryVideoSound('${id}', this)"
            aria-label="Mute video"
            title="Mute video"
          >
            <i class="bi bi-volume-up-fill"></i>
          </button>

          <span>Sound on</span>

        </div>
      `
      : '';

    return `
      <article
        class="story-feed-card"
        data-story-id="${id}"
        data-media-type="${mediaType}"
      >

        ${mediaMarkup}

        <div class="story-feed-overlay"></div>

        <!-- Vindarr logo -->
        <a
          class="story-brand"
          href="index.html"
          aria-label="Vindarr home"
        >
          vind<span>@</span>rr
        </a>

        <!-- Story progress indicators -->
        <div class="story-progress" aria-hidden="true">
          ${progressDots}
        </div>

        <!-- Video, share and save controls -->
        <div class="story-actions">

          ${videoActions}

          <div class="story-action">

            <button
              type="button"
              onclick="shareStory('${id}')"
              aria-label="Share story"
              title="Share story"
            >
              <i class="bi bi-send"></i>
            </button>

            <span>Share</span>

          </div>

          <div class="story-action">

            <button
              type="button"
              class="${isSaved ? 'saved' : ''}"
              data-save-story="${id}"
              onclick="saveStory('${id}')"
              aria-label="${isSaved ? 'Remove saved story' : 'Save story'}"
              title="${isSaved ? 'Remove saved story' : 'Save story'}"
            >
              <i class="bi ${isSaved ? 'bi-bookmark-fill' : 'bi-bookmark'}"></i>
            </button>

            <span>${isSaved ? 'Saved' : 'Save'}</span>

          </div>

        </div>

        <!-- Story details -->
        <section class="story-bottom">

          <div class="story-user">

            <div class="story-avatar-wrap">

              <img
                src="${avatar}"
                class="story-avatar"
                alt="${username}"
                onerror="this.onerror=null;this.src='https://i.pravatar.cc/200';"
              >

              <span class="story-verified">
                <i class="bi bi-check-lg"></i>
              </span>

            </div>

            <div>
              <div class="story-name">@${username}</div>
              <div class="story-date">${date}</div>
            </div>

          </div>

          <h1 class="story-title">${title}</h1>

          <p class="story-description">${content}</p>

          <button
            type="button"
            class="story-read-more"
            onclick="openStory('${id}')"
          >
            Read More
          </button>

          <div class="story-swipe-prompt">
            <i class="bi bi-chevron-up"></i>
            <span>↑ Swipe up for next story</span>
          </div>

        </section>

      </article>
    `;
  }).join('');

  setupStoryVideoControls();
  setupStoryObserver();
}

// ===============================================
// VIDEO CONTROLS
// ===============================================

function getStoryVideo(id) {
  const storyId = String(id);

  const card = Array.from(
    document.querySelectorAll('.story-feed-card')
  ).find(item => item.dataset.storyId === storyId);

  if (!card) return null;

  return card.querySelector('.story-feed-video');
}

function updateStoryVideoButtons(video) {
  if (!video) return;

  const card = video.closest('.story-feed-card');

  if (!card) return;

  const playButton = card.querySelector('.story-video-play-btn');
  const playLabel = playButton?.parentElement?.querySelector('span');

  if (playButton) {
    const isPlaying = !video.paused && !video.ended;

    playButton.innerHTML = `
      <i class="bi ${isPlaying ? 'bi-pause-fill' : 'bi-play-fill'}"></i>
    `;

    playButton.setAttribute(
      'aria-label',
      isPlaying ? 'Pause video' : 'Play video'
    );

    playButton.title = isPlaying ? 'Pause video' : 'Play video';
  }

  if (playLabel) {
    playLabel.textContent =
      !video.paused && !video.ended ? 'Pause' : 'Play';
  }

  const soundButton = card.querySelector('.story-video-sound-btn');
  const soundLabel = soundButton?.parentElement?.querySelector('span');

  if (soundButton) {
    soundButton.innerHTML = `
      <i class="bi ${video.muted ? 'bi-volume-mute-fill' : 'bi-volume-up-fill'}"></i>
    `;

    soundButton.setAttribute(
      'aria-label',
      video.muted ? 'Unmute video' : 'Mute video'
    );

    soundButton.title = video.muted ? 'Unmute video' : 'Mute video';
  }

  if (soundLabel) {
    soundLabel.textContent = video.muted ? 'Muted' : 'Sound on';
  }
}

function setupStoryVideoControls() {
  document.querySelectorAll('.story-feed-video').forEach(video => {
    // Videos start with sound enabled.
    video.muted = false;
    video.defaultMuted = false;
    video.volume = 1;

    if (video.dataset.controlsBound === 'true') {
      updateStoryVideoButtons(video);
      return;
    }

    video.dataset.controlsBound = 'true';

    video.addEventListener('play', () => {
      updateStoryVideoButtons(video);
    });

    video.addEventListener('pause', () => {
      updateStoryVideoButtons(video);
    });

    video.addEventListener('ended', () => {
      updateStoryVideoButtons(video);
    });

    video.addEventListener('volumechange', () => {
      updateStoryVideoButtons(video);
    });

    video.addEventListener('error', () => {
      console.error(
        'Unable to load story video:',
        video.currentSrc || video.src
      );
    });

    updateStoryVideoButtons(video);
  });
}

// Play or pause an individual story video.
async function toggleStoryVideoPlayback(id, button) {
  const video = getStoryVideo(id);

  if (!video) return;

  if (video.paused || video.ended) {
    try {
      // Playback begins from the user's button click.
      await video.play();

    } catch (error) {
      console.warn('Story video playback was blocked:', error);

      updateStoryVideoButtons(video);
    }

  } else {
    video.pause();
  }

  updateStoryVideoButtons(video);
}

// Mute or unmute an individual story video.
function toggleStoryVideoSound(id, button) {
  const video = getStoryVideo(id);

  if (!video) return;

  video.muted = !video.muted;

  if (!video.muted) {
    video.volume = 1;
  }

  updateStoryVideoButtons(video);
}

// ===============================================
// ERROR STATE
// ===============================================

function renderStoryError(message) {
  const feed = storyFeed();

  if (!feed) return;

  feed.innerHTML = `
    <section class="story-state">

      <i class="bi bi-exclamation-circle"></i>

      <h2>Stories unavailable</h2>

      <p>${escapeStoryHtml(message)}</p>

      <button type="button" onclick="refreshStories()">
        <i class="bi bi-arrow-clockwise"></i>
        Try again
      </button>

    </section>
  `;
}

// ===============================================
// STORY OBSERVER
// ===============================================

function setupStoryObserver() {
  if (!('IntersectionObserver' in window)) return;

  if (storyObserver) {
    storyObserver.disconnect();
  }

  storyObserver = new IntersectionObserver(
    entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;

        currentStory = entry.target;

        // Pause videos belonging to stories outside the viewport.
        // Do not autoplay the visible video. The user chooses when
        // to start playback, so browsers can allow audio.
        document.querySelectorAll('.story-feed-video').forEach(video => {
          const videoCard = video.closest('.story-feed-card');

          if (videoCard !== entry.target) {
            video.pause();
          }
        });

        const id = entry.target.dataset.storyId;

        if (id) {
          history.replaceState(
            {},
            '',
            `${window.location.pathname}${window.location.search}`
          );
        }
      });
    },
    {
      root: storyFeed(),
      threshold: 0.65
    }
  );

  document.querySelectorAll('.story-feed-card').forEach(card => {
    storyObserver.observe(card);
  });
}

// ===============================================
// LOAD MORE WHEN SWIPING UP
// ===============================================

async function handleStoryScroll() {
  const feed = storyFeed();

  if (!feed || loadingStories || !hasMoreStories) return;

  const nearBottom =
    feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 450;

  if (!nearBottom) return;

  page += 1;

  await loadStories();
}

// ===============================================
// REFRESH
// ===============================================

async function refreshStories() {
  const menu = document.getElementById('storyMenu');

  if (menu) {
    menu.classList.remove('show');
  }

  document.querySelectorAll('.story-feed-video').forEach(video => {
    video.pause();
  });

  // A refresh starts a completely new discovery session.
  storySession = createStorySession();

  page = 1;
  hasMoreStories = true;
  stories = [];

  const feed = storyFeed();

  if (feed) {
    feed.innerHTML = '';
    feed.scrollTop = 0;
  }

  await loadStories();
}

// ===============================================
// SAVED STORIES
// ===============================================

function readSavedStories() {
  try {
    const saved = JSON.parse(
      localStorage.getItem('savedStories') || '[]'
    );

    return Array.isArray(saved)
      ? saved.map(String)
      : [];

  } catch {
    return [];
  }
}

function saveStory(id) {
  const storyId = String(id);

  let saved = readSavedStories();

  const alreadySaved = saved.includes(storyId);

  if (alreadySaved) {
    saved = saved.filter(item => item !== storyId);
  } else {
    saved.push(storyId);
  }

  localStorage.setItem(
    'savedStories',
    JSON.stringify(saved)
  );

  const button = document.querySelector(
    `[data-save-story="${CSS.escape(storyId)}"]`
  );

  if (button) {
    button.classList.toggle('saved', !alreadySaved);

    button.innerHTML = `
      <i class="bi ${!alreadySaved ? 'bi-bookmark-fill' : 'bi-bookmark'}"></i>
    `;

    button.setAttribute(
      'aria-label',
      !alreadySaved ? 'Remove saved story' : 'Save story'
    );

    const label = button.parentElement.querySelector('span');

    if (label) {
      label.textContent = !alreadySaved ? 'Saved' : 'Save';
    }
  }
}

// ===============================================
// SHARE STORY
// ===============================================

async function shareStory(id) {
  const url = new URL('story.html', window.location.href);

  url.searchParams.set('id', id);

  const shareData = {
    title: 'Vindarr Story',
    text: 'Discover this story on Vindarr.',
    url: url.toString()
  };

  try {
    if (navigator.share) {
      await navigator.share(shareData);
      return;
    }

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareData.url);

      alert('Story link copied.');
      return;
    }

    const temporaryInput = document.createElement('textarea');

    temporaryInput.value = shareData.url;
    temporaryInput.style.position = 'fixed';
    temporaryInput.style.opacity = '0';

    document.body.appendChild(temporaryInput);

    temporaryInput.select();

    const copied = document.execCommand('copy');

    temporaryInput.remove();

    if (copied) {
      alert('Story link copied.');
    } else {
      prompt('Copy this story link:', shareData.url);
    }

  } catch (error) {
    if (error.name !== 'AbortError') {
      console.error('Story share failed:', error);
    }
  }
}

// ===============================================
// READ MORE
// ===============================================

function openStory(id) {
  window.location.href =
    `story.html?id=${encodeURIComponent(id)}`;
}

// ===============================================
// OPTIONS MENU
// ===============================================

function toggleStoryMenu() {
  const menu = document.getElementById('storyMenu');

  if (!menu) return;

  menu.classList.toggle('show');
}

// ===============================================
// CREATE STORY MODAL
// ===============================================

function openStoryModal() {
  const modal = document.getElementById('storyModal');

  if (!getToken()) {
    window.location.href = 'login.html';
    return;
  }

  if (!modal) return;

  modal.classList.add('show');

  modal.setAttribute('aria-hidden', 'false');

  document.body.style.overflow = 'hidden';

  setStoryStatus('');

  setTimeout(() => {
    document.getElementById('storyTitle')?.focus();
  }, 100);
}

function closeStoryModal() {
  const modal = document.getElementById('storyModal');

  if (!modal) return;

  modal.classList.remove('show');

  modal.setAttribute('aria-hidden', 'true');

  document.body.style.overflow = '';
}

// ===============================================
// IMAGE AND VIDEO PREVIEW
// ===============================================

function setupStoryImagePreview() {
  const input = document.getElementById('storyImage');

  const imagePreview = document.getElementById('storyPreview');

  const videoPreview = document.getElementById('storyVideoPreview');

  const previewWrap = document.getElementById('storyPreviewWrap');

  if (!input || !imagePreview || !videoPreview || !previewWrap) {
    return;
  }

  input.addEventListener('change', () => {
    const file = input.files?.[0];

    const previousUrl = input.dataset.objectUrl;

    if (previousUrl) {
      URL.revokeObjectURL(previousUrl);
    }

    delete input.dataset.objectUrl;

    clearStoryPreviewElements();

    if (!file) return;

    const isImage = file.type.startsWith('image/');

    const isVideo = file.type.startsWith('video/');

    if (!isImage && !isVideo) {
      input.value = '';

      setStoryStatus(
        'Please choose a valid image or video file.',
        'error'
      );

      return;
    }

    // Backend limits:
    // Images: 10 MB
    // Videos: 100 MB
    const maxSize = isVideo
      ? 100 * 1024 * 1024
      : 10 * 1024 * 1024;

    if (file.size > maxSize) {
      input.value = '';

      setStoryStatus(
        isVideo
          ? 'Video must not exceed 100 MB.'
          : 'Image must not exceed 10 MB.',
        'error'
      );

      return;
    }

    const objectUrl = URL.createObjectURL(file);

    input.dataset.objectUrl = objectUrl;

    if (isImage) {
      imagePreview.src = objectUrl;
      imagePreview.hidden = false;

    } else {
      videoPreview.src = objectUrl;
      videoPreview.hidden = false;
      videoPreview.load();
    }

    previewWrap.hidden = false;

    setStoryStatus('');
  });
}

function clearStoryPreviewElements() {
  const imagePreview = document.getElementById('storyPreview');

  const videoPreview = document.getElementById('storyVideoPreview');

  const previewWrap = document.getElementById('storyPreviewWrap');

  if (imagePreview) {
    imagePreview.removeAttribute('src');
    imagePreview.hidden = true;
  }

  if (videoPreview) {
    videoPreview.pause();
    videoPreview.removeAttribute('src');
    videoPreview.load();
    videoPreview.hidden = true;
  }

  if (previewWrap) {
    previewWrap.hidden = true;
  }
}

function clearStoryMedia() {
  const input = document.getElementById('storyImage');

  const objectUrl = input?.dataset.objectUrl;

  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
  }

  if (input) {
    input.value = '';
    delete input.dataset.objectUrl;
  }

  clearStoryPreviewElements();

  setStoryStatus('');
}

// ===============================================
// PUBLISH STORY
// ===============================================

async function publishStory() {
  if (publishingStory) return;

  const titleInput = document.getElementById('storyTitle');

  const contentInput = document.getElementById('storyContent');

  const mediaInput = document.getElementById('storyImage');

  const button = document.querySelector('.publish-story-btn');

  const title = titleInput?.value.trim() || '';

  const content = contentInput?.value.trim() || '';

  const media = mediaInput?.files?.[0];

  if (!getToken()) {
    window.location.href = 'login.html';
    return;
  }

  if (!title) {
    setStoryStatus('Please enter a story title.', 'error');

    titleInput?.focus();

    return;
  }

  if (!content) {
    setStoryStatus('Please write your story.', 'error');

    contentInput?.focus();

    return;
  }

  if (!media) {
    setStoryStatus(
      'Please choose an image or video for your story.',
      'error'
    );

    return;
  }

  const isImage = media.type.startsWith('image/');

  const isVideo = media.type.startsWith('video/');

  if (!isImage && !isVideo) {
    setStoryStatus(
      'Only image and video files are supported.',
      'error'
    );

    return;
  }

  const maxSize = isVideo
    ? 100 * 1024 * 1024
    : 10 * 1024 * 1024;

  if (media.size > maxSize) {
    setStoryStatus(
      isVideo
        ? 'Video must not exceed 100 MB.'
        : 'Image must not exceed 10 MB.',
      'error'
    );

    return;
  }

  const formData = new FormData();

  formData.append('title', title);

  formData.append('content', content);

  // These names must match the backend FileFieldsInterceptor.
  formData.append(
    isVideo ? 'video' : 'image',
    media
  );

  publishingStory = true;

  if (button) {
    button.disabled = true;

    button.innerHTML = `
      <span class="spinner-border spinner-border-sm"></span>
      Publishing story...
    `;
  }

  setStoryStatus('Uploading your story...');

  try {
    const response = await fetch(
      `${API_BASE_URL}/stories`,
      {
        method: 'POST',

        headers: {
          Authorization: `Bearer ${getToken()}`
        },

        body: formData
      }
    );

    if (!response.ok) {
      throw new Error(await readError(response));
    }

    titleInput.value = '';

    contentInput.value = '';

    clearStoryMedia();

    setStoryStatus(
      'Your story has been published.',
      'success'
    );

    page = 1;

    hasMoreStories = true;

    stories = [];

    const feed = storyFeed();

    if (feed) {
      feed.innerHTML = '';
      feed.scrollTop = 0;
    }

    storySession = createStorySession();

    await loadStories();

    setTimeout(() => {
      closeStoryModal();
      setStoryStatus('');
    }, 700);

  } catch (error) {
    console.error('Publish story error:', error);

    setStoryStatus(
      error.message ||
      'Unable to publish your story. Please try again.',
      'error'
    );

  } finally {
    publishingStory = false;

    if (button) {
      button.disabled = false;

      button.innerHTML = `
        <i class="bi bi-plus-lg"></i>
        Publish Story
      `;
    }
  }
}

// ===============================================
// INITIALIZE
// ===============================================

document.addEventListener('DOMContentLoaded', async () => {
  if (typeof checkAuth === 'function') {
    checkAuth();
  }

  setupStoryImagePreview();

  const feed = storyFeed();

  if (feed) {
    feed.addEventListener(
      'scroll',
      handleStoryScroll,
      { passive: true }
    );
  }

  // Close the options menu when clicking outside it.
  document.addEventListener('click', event => {
    const menu = document.getElementById('storyMenu');

    if (!menu) return;

    if (
      menu.contains(event.target) ||
      event.target.closest('.story-menu-btn')
    ) {
      return;
    }

    menu.classList.remove('show');
  });

  // Close the create modal when its backdrop is clicked.
  const modal = document.getElementById('storyModal');

  if (modal) {
    modal.addEventListener('click', event => {
      if (event.target === modal) {
        closeStoryModal();
      }
    });
  }

  // Escape key closes modal and menu.
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeStoryModal();

      document.getElementById('storyMenu')
        ?.classList.remove('show');
    }
  });

  await loadStories();
});