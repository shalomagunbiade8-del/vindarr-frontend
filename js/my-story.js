
'use strict';

// ===============================================
// VINDARR — MY STORY
// ===============================================

let myStories = [];
let myStoryPage = 1;
let myStoryHasMore = false;
let myStoryLoading = false;
let myStorySaving = false;
let myStoryDeleting = false;

const myStoryToken = () => localStorage.getItem('token') || '';

function escapeMyStoryHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function myStoryMediaType(story) {
  return story.mediaType === 'video' || story.videoUrl
    ? 'video'
    : 'image';
}

function myStoryMediaUrl(story) {
  if (myStoryMediaType(story) === 'video') {
    return story.videoUrl || '';
  }

  return story.imageUrl || '';
}

function myStoryDate(value) {
  if (!value) return '';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function setMyStoryStatus(message = '', type = '') {
  const element = document.getElementById('myStoryStatus');

  if (!element) return;

  element.textContent = message;
  element.className = 'my-story-status';

  if (type) {
    element.classList.add(type);
  }
}

function setEditMyStoryStatus(message = '', type = '') {
  const element = document.getElementById('editMyStoryStatus');

  if (!element) return;

  element.textContent = message;
  element.className = 'edit-my-story-status';

  if (type) {
    element.classList.add(type);
  }
}

async function myStoryError(response) {
  try {
    const data = await response.json();

    if (Array.isArray(data.message)) {
      return data.message.join(', ');
    }

    return data.message || data.error || 'Something went wrong.';
  } catch {
    return 'Something went wrong. Please try again.';
  }
}

// ===============================================
// LOAD MY STORIES
// ===============================================

async function loadMyStories(reset = false) {
  if (myStoryLoading) return;

  if (!myStoryToken()) {
    window.location.href = 'login.html';
    return;
  }

  if (reset) {
    myStoryPage = 1;
    myStoryHasMore = false;
    myStories = [];

    const grid = document.getElementById('myStoriesGrid');

    if (grid) grid.innerHTML = '';

    setMyStoryStatus('');
  }

  myStoryLoading = true;

  const loader = document.getElementById('myStoryLoading');
  const loadMoreButton = document.getElementById('myStoryLoadMore');

  if (loader) loader.hidden = false;
  if (loadMoreButton) loadMoreButton.hidden = true;

  try {
    const response = await fetch(
      `${API_BASE_URL}/stories/mine?page=${myStoryPage}&limit=12`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${myStoryToken()}`
        },
        cache: 'no-store'
      }
    );

    if (!response.ok) {
      throw new Error(await myStoryError(response));
    }

    const result = await response.json();

    const newStories = Array.isArray(result)
      ? result
      : Array.isArray(result.data)
        ? result.data
        : [];

    if (myStoryPage === 1) {
      myStories = newStories;
    } else {
      const existingIds = new Set(
        myStories.map(story => String(story.id))
      );

      newStories.forEach(story => {
        if (!existingIds.has(String(story.id))) {
          myStories.push(story);
        }
      });
    }

    myStoryHasMore = typeof result.hasMore === 'boolean'
      ? result.hasMore
      : newStories.length === 12;

    renderMyStories();

  } catch (error) {
    console.error('My stories loading error:', error);

    setMyStoryStatus(
      error.message || 'Unable to load your stories.',
      'error'
    );

  } finally {
    myStoryLoading = false;

    if (loader) loader.hidden = true;

    if (loadMoreButton) {
      loadMoreButton.hidden = !myStoryHasMore;
    }
  }
}

// ===============================================
// LOAD MORE
// ===============================================

async function loadMoreMyStories() {
  if (myStoryLoading || !myStoryHasMore) return;

  myStoryPage += 1;

  await loadMyStories(false);
}

// ===============================================
// RENDER
// ===============================================

function renderMyStories() {
  const grid = document.getElementById('myStoriesGrid');

  if (!grid) return;

  const count = document.getElementById('myStoryCount');
  const totalLabel = document.getElementById('myStoryTotalLabel');

  if (count) {
    count.textContent =
      `${myStories.length} ${myStories.length === 1 ? 'Story' : 'Stories'}`;
  }

  if (totalLabel) {
    totalLabel.textContent =
      `${myStories.length} ${myStories.length === 1 ? 'story' : 'stories'}`;
  }

  if (!myStories.length) {
    grid.innerHTML = `
      <section class="my-story-empty">

        <div class="empty-story-icon">
          <i class="bi bi-camera-reels"></i>
        </div>

        <h2>Your story collection starts here.</h2>

        <p>
          You haven't published any stories yet.
          Share a moment, an experience, or something worth discovering.
        </p>

        <a href="stories.html" class="empty-create-story">
          <i class="bi bi-plus-lg"></i>
          Create your first story
        </a>

      </section>
    `;

    return;
  }

  grid.innerHTML = myStories.map(story => {
    const id = Number(story.id);
    const title = escapeMyStoryHtml(story.title || 'Untitled story');
    const content = escapeMyStoryHtml(story.content || '');
    const date = escapeMyStoryHtml(myStoryDate(story.createdAt));
    const mediaUrl = escapeMyStoryHtml(myStoryMediaUrl(story));
    const mediaType = myStoryMediaType(story);

    const media = mediaType === 'video'
      ? `
        <video
          class="my-story-card-media"
          src="${mediaUrl}"
          controls
          playsinline
          preload="metadata"
        ></video>
      `
      : `
        <img
          class="my-story-card-media"
          src="${mediaUrl}"
          alt="${title}"
          loading="lazy"
          onerror="this.style.display='none'"
        >
      `;

    return `
      <article class="my-story-card" data-my-story-id="${id}">

        <div class="my-story-card-media-wrap">

          ${media}

          <span class="my-story-media-label">
            <i class="bi ${mediaType === 'video' ? 'bi-play-circle' : 'bi-image'}"></i>
            ${mediaType === 'video' ? 'VIDEO' : 'IMAGE'}
          </span>

        </div>

        <div class="my-story-card-body">

          <div class="my-story-card-date">
            <i class="bi bi-calendar3"></i>
            ${date}
          </div>

          <h3>${title}</h3>

          <p class="my-story-card-description">${content}</p>

          <div class="my-story-card-stats">
            <span>
              <i class="bi bi-heart"></i>
              ${Number(story.likesCount || 0)} likes
            </span>

            <span>
              <i class="bi bi-globe"></i>
              Published
            </span>
          </div>

          <div class="my-story-card-actions">

            <button
              type="button"
              class="my-story-edit-btn"
              onclick="openEditMyStory(${id})"
            >
              <i class="bi bi-pencil-square"></i>
              Edit
            </button>

            <button
              type="button"
              class="my-story-share-btn"
              onclick="shareMyStory(${id})"
            >
              <i class="bi bi-send"></i>
              Share
            </button>

            <button
              type="button"
              class="my-story-delete-btn"
              onclick="openDeleteMyStory(${id})"
              aria-label="Delete story"
            >
              <i class="bi bi-trash3"></i>
            </button>

          </div>

        </div>

      </article>
    `;
  }).join('');
}

// ===============================================
// EDIT STORY
// ===============================================

function openEditMyStory(id) {
  const story = myStories.find(
    item => Number(item.id) === Number(id)
  );

  if (!story) return;

  document.getElementById('editMyStoryId').value = story.id;
  document.getElementById('editMyStoryTitle').value = story.title || '';
  document.getElementById('editMyStoryContent').value = story.content || '';

  setEditMyStoryStatus('');

  const modal = document.getElementById('editMyStoryModal');

  modal.classList.add('show');
  modal.setAttribute('aria-hidden', 'false');

  document.body.style.overflow = 'hidden';

  setTimeout(() => {
    document.getElementById('editMyStoryTitle')?.focus();
  }, 100);
}

function closeEditMyStory() {
  const modal = document.getElementById('editMyStoryModal');

  if (!modal) return;

  modal.classList.remove('show');
  modal.setAttribute('aria-hidden', 'true');

  document.body.style.overflow = '';
}

async function saveMyStoryChanges() {
  if (myStorySaving) return;

  const id = document.getElementById('editMyStoryId').value;
  const title = document.getElementById('editMyStoryTitle').value.trim();
  const content = document.getElementById('editMyStoryContent').value.trim();

  if (!title) {
    setEditMyStoryStatus('Please enter a story title.', 'error');
    return;
  }

  if (!content) {
    setEditMyStoryStatus('Please enter your story content.', 'error');
    return;
  }

  const button = document.getElementById('saveMyStoryChanges');

  myStorySaving = true;

  button.disabled = true;
  button.innerHTML = `
    <span class="spinner-border spinner-border-sm"></span>
    Saving...
  `;

  try {
    const response = await fetch(
      `${API_BASE_URL}/stories/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${myStoryToken()}`
        },
        body: JSON.stringify({
          title,
          content
        })
      }
    );

    if (!response.ok) {
      throw new Error(await myStoryError(response));
    }

    const story = myStories.find(
      item => String(item.id) === String(id)
    );

    if (story) {
      story.title = title;
      story.content = content;
    }

    renderMyStories();

    setEditMyStoryStatus('Your story has been updated.', 'success');

    setTimeout(closeEditMyStory, 500);

  } catch (error) {
    console.error('Story update error:', error);

    setEditMyStoryStatus(
      error.message || 'Unable to update this story.',
      'error'
    );

  } finally {
    myStorySaving = false;

    button.disabled = false;
    button.innerHTML = `
      <i class="bi bi-check2"></i>
      Save changes
    `;
  }
}

// ===============================================
// SHARE STORY
// ===============================================

async function shareMyStory(id) {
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

      setMyStoryStatus('Story link copied to clipboard.', 'success');
      return;
    }

    window.prompt('Copy this story link:', shareData.url);

  } catch (error) {
    if (error.name !== 'AbortError') {
      console.error('Story sharing error:', error);
      setMyStoryStatus('Unable to share this story.', 'error');
    }
  }
}

// ===============================================
// DELETE STORY
// ===============================================

function openDeleteMyStory(id) {
  document.getElementById('deleteMyStoryId').value = id;

  document.getElementById('deleteMyStoryStatus').textContent = '';

  const modal = document.getElementById('deleteMyStoryModal');

  modal.classList.add('show');
  modal.setAttribute('aria-hidden', 'false');

  document.body.style.overflow = 'hidden';
}

function closeDeleteMyStory() {
  const modal = document.getElementById('deleteMyStoryModal');

  if (!modal) return;

  modal.classList.remove('show');
  modal.setAttribute('aria-hidden', 'true');

  document.body.style.overflow = '';
}

async function confirmDeleteMyStory() {
  if (myStoryDeleting) return;

  const id = document.getElementById('deleteMyStoryId').value;

  const button = document.getElementById('confirmDeleteMyStory');
  const status = document.getElementById('deleteMyStoryStatus');

  myStoryDeleting = true;

  button.disabled = true;
  button.textContent = 'Deleting...';

  try {
    const response = await fetch(
      `${API_BASE_URL}/stories/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${myStoryToken()}`
        }
      }
    );

    if (!response.ok) {
      throw new Error(await myStoryError(response));
    }

    myStories = myStories.filter(
      story => String(story.id) !== String(id)
    );

    renderMyStories();

    closeDeleteMyStory();

    setMyStoryStatus('Your story has been deleted.', 'success');

  } catch (error) {
    console.error('Story deletion error:', error);

    if (status) {
      status.textContent = error.message || 'Unable to delete this story.';
      status.className = 'edit-my-story-status error';
    }

  } finally {
    myStoryDeleting = false;

    button.disabled = false;
    button.textContent = 'Delete story';
  }
}

// ===============================================
// INITIALIZE
// ===============================================

document.addEventListener('DOMContentLoaded', () => {
  if (typeof checkAuth === 'function') {
    checkAuth();
  }

  if (!myStoryToken()) {
    window.location.href = 'login.html';
    return;
  }

  document.querySelectorAll('.my-story-modal').forEach(modal => {
    modal.addEventListener('click', event => {
      if (event.target !== modal) return;

      if (modal.id === 'editMyStoryModal') {
        closeEditMyStory();
      }

      if (modal.id === 'deleteMyStoryModal') {
        closeDeleteMyStory();
      }
    });
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;

    closeEditMyStory();
    closeDeleteMyStory();
  });

  loadMyStories(true);
});
