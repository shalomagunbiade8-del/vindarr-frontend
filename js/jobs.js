// ======================================================
// VINDARR JOBS
// Full-screen video-first Jobs and Talent marketplace
// Session-based discovery + My Posts management
// ======================================================

(() => {
  'use strict';

  // ====================================================
  // CONFIGURATION
  // ====================================================

  const JOBS_API_BASE = (
    typeof API_BASE_URL !== 'undefined'
      ? API_BASE_URL
      : 'https://vindarr-backend.onrender.com'
  ).replace(/\/+$/, '');

  const JOBS_ENDPOINT = `${JOBS_API_BASE}/jobs`;

  const JOBS_PAGE_SIZE = 8;
  const MAX_VIDEO_SIZE = 100 * 1024 * 1024;
  const MAX_CV_SIZE = 10 * 1024 * 1024;

  const SAVED_JOBS_KEY = 'vindarrSavedJobs';
  const JOBS_SESSION_KEY = 'vindarrJobsDiscoverySession';

  // ====================================================
  // STATE
  // ====================================================

  let jobsPage = 1;
  let jobsHasMore = true;
  let jobsLoading = false;

  let jobsCurrentType = 'all';
  let jobsSearchQuery = '';

  let jobsObserver = null;
  let jobsVideoObserver = null;
  let jobsSearchTimer = null;

  let jobsCurrentPosts = [];
  let activeJobDetailPost = null;

  let jobsRequestId = 0;
  let jobsAbortController = null;

  let selectedPublishType = 'job';

  let jobVideoPreviewUrl = null;
  let talentCvPreviewUrl = null;

  let myJobsPosts = [];
  let myJobsLoading = false;
  let activeEditPostId = null;

  // ====================================================
  // HTML ELEMENTS
  // ====================================================

  const jobsFeed = document.getElementById('jobsFeed');
  const jobsMessage = document.getElementById('jobsMessage');
  const jobsLoadTrigger = document.getElementById('jobsLoadTrigger');

  const publishModal = document.getElementById('jobsPublishModal');
  const publishForm = document.getElementById('jobsPublishForm');

  const jobsSearchInput = document.getElementById('jobsSearch');
  const clearJobsSearch = document.getElementById('clearJobsSearch');

  const jobVideoInput = document.getElementById('jobVideo');
  const jobVideoPreview = document.getElementById('jobVideoPreview');
  const videoPreviewContainer = document.getElementById('videoPreviewContainer');
  const removeVideoBtn = document.getElementById('removeVideoBtn');

  const talentCvInput = document.getElementById('talentCv');
  const cvPreview = document.getElementById('cvPreview');
  const cvPreviewContainer = document.getElementById('cvPreviewContainer');
  const removeCvBtn = document.getElementById('removeCvBtn');

  // ====================================================
  // DISCOVERY SESSION
  // ====================================================

  function getJobsSessionId() {
    try {
      let sessionId = sessionStorage.getItem(JOBS_SESSION_KEY);

      if (!sessionId) {
        sessionId = (
          window.crypto?.randomUUID
            ? window.crypto.randomUUID()
            : `jobs_${Date.now()}_${Math.random().toString(36).slice(2)}`
        );

        sessionStorage.setItem(JOBS_SESSION_KEY, sessionId);
      }

      return sessionId;
    } catch (_) {
      // Fallback for browsers that block sessionStorage.
      if (!window.__vindarrJobsSession) {
        window.__vindarrJobsSession =
          `jobs_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      }

      return window.__vindarrJobsSession;
    }
  }

  const jobsSessionId = getJobsSessionId();

  // ====================================================
  // GENERAL HELPERS
  // ====================================================

  function jobsToken() {
    return localStorage.getItem('token');
  }

  function jobsAuthHeaders(extra = {}) {
    const token = jobsToken();

    return {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extra,
    };
  }

  function escapeJobsHTML(value = '') {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    })[character]);
  }

  function safeJobsUrl(value) {
    const raw = String(value || '').trim();

    if (!raw) return '';

    try {
      const parsed = new URL(raw, window.location.origin);

      if (
        parsed.protocol === 'https:' ||
        parsed.protocol === 'http:'
      ) {
        return parsed.href;
      }
    } catch (_) {
      return '';
    }

    return '';
  }

  // Job websites must be absolute HTTP(S) URLs. A bare domain is
  // normalized to HTTPS; javascript:, data:, and other schemes are rejected.
  function normalizeJobWebsite(value) {
    let raw = String(value || '').trim();
    if (!raw) return '';

    if (!/^https?:\/\//i.test(raw)) {
      raw = `https://${raw}`;
    }

    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return '';
      }
      return parsed.href;
    } catch (_) {
      return '';
    }
  }

  function jobsTokenRequired() {
    if (jobsToken()) return true;

    window.location.href = 'login.html';
    return false;
  }

  function getSavedJobs() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(SAVED_JOBS_KEY) || '[]'
      );

      return Array.isArray(saved)
        ? saved.map(String)
        : [];
    } catch (_) {
      return [];
    }
  }

  function isJobSaved(id) {
    return getSavedJobs().includes(String(id));
  }

  function setJobsMessage(message, type = 'info') {
    if (!jobsMessage) return;

    jobsMessage.textContent = message;
    jobsMessage.className = `jobs-message ${type}`;
  }

  function clearJobsMessage() {
    if (!jobsMessage) return;

    jobsMessage.textContent = '';
    jobsMessage.className = 'jobs-message hidden';
  }

  function formatJobsDate(dateValue) {
    if (!dateValue) return '';

    const date = new Date(dateValue);

    if (Number.isNaN(date.getTime())) return '';

    return date.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  function formatJobsFileSize(bytes) {
    if (!Number.isFinite(bytes)) return '';

    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(0)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getJobAuthor(post) {
    return post?.username || post?.author || 'Vindarr Member';
  }

  function getJobAvatar(post) {
    return safeJobsUrl(post?.avatar) || 'https://i.pravatar.cc/150';
  }

  function getJobPostType(post) {
    return String(post?.postType || 'job').toLowerCase();
  }

  function getJobLabel(post) {
    return getJobPostType(post) === 'talent'
      ? 'Available Talent'
      : 'We are hiring';
  }

  function getJobEmailSubject(post) {
    return getJobPostType(post) === 'talent'
      ? `Professional opportunity: ${post.title || 'Your profile'}`
      : `Application: ${post.title || 'Job opportunity'}`;
  }

  function getJobSkills(post) {
    if (Array.isArray(post?.skills)) {
      return post.skills
        .map(item => String(item).trim())
        .filter(Boolean);
    }

    return String(post?.skills || '')
      .split(/[,;·|]/)
      .map(item => item.trim())
      .filter(Boolean);
  }

  function getPostById(id) {
    return jobsCurrentPosts.find(
      post => String(post.id) === String(id)
    );
  }

  function showJobsEmptyState(
    title,
    message,
    icon = 'bi-briefcase'
  ) {
    if (!jobsFeed) return;

    jobsFeed.innerHTML = `
      <div class="jobs-empty">
        <i class="bi ${icon}"></i>
        <h3>${escapeJobsHTML(title)}</h3>
        <p>${escapeJobsHTML(message)}</p>

        <button type="button" data-jobs-action="publish">
          <i class="bi bi-plus-lg"></i>
          Create a post
        </button>
      </div>
    `;
  }

  async function readJobsResponse(response) {
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const message = Array.isArray(result?.message)
        ? result.message.join(', ')
        : result?.message;

      throw new Error(
        message || `Request failed (${response.status}).`
      );
    }

    return result;
  }

  // ====================================================
  // REMOVE TOP PROGRESS INDICATOR
  // ====================================================

  function removeJobsProgressIndicator() {
    const selectors = [
      '#jobsProgress',
      '#jobsProgressBar',
      '.jobs-progress',
      '.jobs-progress-bar',
      '.jobs-top-progress',
      '.jobs-feed-progress',
      '.jobs-page-progress',
    ];

    document.querySelectorAll(selectors.join(',')).forEach(element => {
      element.remove();
    });
  }

  // ====================================================
  // HEADER ACTIONS
  // SEARCH + MY POSTS + PUBLISH
  // ====================================================

  function setupJobsHeaderActions() {
    const header = document.querySelector('.jobs-header');
    const app = document.querySelector('.jobs-app');
    const publishButton = document.getElementById('openPublishBtn');
    const searchWrap = jobsSearchInput?.closest('.jobs-search-wrap');

    // Create the bottom navigation when the HTML has not supplied one.
    let bottomNav = document.getElementById('jobsBottomNav');
    if (!bottomNav) {
      bottomNav = document.createElement('nav');
      bottomNav.id = 'jobsBottomNav';
      bottomNav.className = 'jobs-bottom-nav';
      bottomNav.setAttribute('aria-label', 'Jobs actions');
      (app || document.body).appendChild(bottomNav);
    }

    // Build or reuse the three action buttons. Existing buttons are moved,
    // not cloned, so their IDs and event handlers remain unique.
    let searchButton = document.getElementById('jobsSearchToggle');
    if (!searchButton) {
      searchButton = document.createElement('button');
      searchButton.type = 'button';
      searchButton.id = 'jobsSearchToggle';
      searchButton.className = 'jobs-bottom-nav-action';
      searchButton.innerHTML = '<i class="bi bi-search"></i><span>Search</span>';
      searchButton.setAttribute('aria-label', 'Search jobs');
      searchButton.title = 'Search';
    }

    let myPostsButton = document.getElementById('openMyJobsBtn');
    if (!myPostsButton) {
      myPostsButton = document.createElement('button');
      myPostsButton.type = 'button';
      myPostsButton.id = 'openMyJobsBtn';
      myPostsButton.className = 'jobs-bottom-nav-action';
      myPostsButton.innerHTML = '<i class="bi bi-pencil-square"></i><span>My Posts</span>';
      myPostsButton.setAttribute('aria-label', 'Manage my posts');
      myPostsButton.title = 'My Posts';
    }

    if (publishButton) {
      publishButton.className = 'jobs-bottom-nav-action jobs-publish-nav-action';
      publishButton.innerHTML = '<i class="bi bi-plus-lg"></i><span>Publish</span>';
      publishButton.setAttribute('aria-label', 'Publish a job or talent post');
      publishButton.title = 'Publish';
    }

    bottomNav.append(searchButton, myPostsButton);
    if (publishButton) bottomNav.appendChild(publishButton);

        // Remove any obsolete top-right action controls left by an older HTML.
    header?.querySelectorAll('.jobs-header-action, #jobsSearchToggle, #openMyJobsBtn')
      .forEach(button => {
        if (button.parentElement !== bottomNav) button.remove();
      });

    if (searchWrap && !searchWrap.dataset.jobsToggleReady) {
      searchWrap.dataset.jobsToggleReady = 'true';
      searchWrap.dataset.open = 'false';
      searchWrap.style.opacity = '0';
      searchWrap.style.visibility = 'hidden';
      searchWrap.style.pointerEvents = 'none';
    }

    if (!searchButton.dataset.jobsActionReady) {
      searchButton.dataset.jobsActionReady = 'true';
      searchButton.addEventListener('click', () => {
        if (!searchWrap) return;
        const isOpen = searchWrap.dataset.open === 'true';
        searchWrap.dataset.open = String(!isOpen);
        searchWrap.style.opacity = isOpen ? '0' : '1';
        searchWrap.style.visibility = isOpen ? 'hidden' : 'visible';
        searchWrap.style.pointerEvents = isOpen ? 'none' : 'auto';
        if (!isOpen) jobsSearchInput?.focus();
      });
    }

    if (jobsSearchInput && !jobsSearchInput.dataset.jobsEscapeReady) {
      jobsSearchInput.dataset.jobsEscapeReady = 'true';
      jobsSearchInput.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        if (searchWrap) {
          searchWrap.dataset.open = 'false';
          searchWrap.style.opacity = '0';
          searchWrap.style.visibility = 'hidden';
          searchWrap.style.pointerEvents = 'none';
        }
        jobsSearchInput.blur();
      });
    }

    if (!myPostsButton.dataset.jobsActionReady) {
      myPostsButton.dataset.jobsActionReady = 'true';
      myPostsButton.addEventListener('click', openMyJobsModal);
    }
  }

  // Add the optional website field to the existing publish form when an
  // older jobs.html does not yet contain it. The backend accepts `website`.
  function ensureJobWebsiteField() {
    if (!publishForm || document.getElementById('jobWebsite')) return;
    const locationInput = document.getElementById('jobLocation');
    const locationField = locationInput?.closest('.publish-field');
    const field = document.createElement('div');
    field.className = 'publish-field full-width';
    field.innerHTML = `
      <label for="jobWebsite">Company / Opportunity Website</label>
      <input type="url" id="jobWebsite" name="website"
        placeholder="https://www.company.com" autocomplete="url">
      <small>Applicants can visit this website to learn more or apply directly.</small>
    `;
    if (locationField?.parentElement) {
      locationField.insertAdjacentElement('afterend', field);
    } else {
      publishForm.querySelector('.publish-form-grid')?.appendChild(field);
    }
  }

  // ====================================================
  // JOBS MODAL STYLES
  // ====================================================

  function injectJobsManagementStyles() {
    if (document.getElementById('jobsManagementStyles')) return;

    const style = document.createElement('style');

    style.id = 'jobsManagementStyles';

    style.textContent = `
      .jobs-bottom-nav button {
        -webkit-tap-highlight-color: transparent;
      }

      .jobs-bottom-nav button:focus-visible {
        outline: 2px solid #ed1b35;
        outline-offset: 3px;
      }

      .jobs-management-modal {
        position: fixed;
        inset: 0;
        z-index: 10050;
        display: none;
        flex-direction: column;
        overflow: hidden;
        background: #090909;
        color: #fff;
      }

      .jobs-management-modal.open {
        display: flex;
        animation: jobsManagementIn .22s ease both;
      }

      @keyframes jobsManagementIn {
        from { opacity: 0; transform: translateY(10px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .jobs-management-header {
        position: sticky;
        top: 0;
        z-index: 2;
        display: flex;
        align-items: center;
        gap: 14px;
        min-height: 72px;
        padding: 12px 18px;
        border-bottom: 1px solid rgba(255,255,255,.09);
        background: #0d0d0d;
      }

      .jobs-management-back {
        display: grid;
        width: 42px;
        height: 42px;
        flex: 0 0 42px;
        place-items: center;
        border: 0;
        border-radius: 50%;
        background: #202020;
        color: #fff;
        font-size: 19px;
        cursor: pointer;
      }

      .jobs-management-heading {
        min-width: 0;
        flex: 1;
      }

      .jobs-management-heading h2 {
        margin: 0;
        color: #fff;
        font-size: 19px;
        font-weight: 750;
      }

      .jobs-management-heading p {
        margin: 4px 0 0;
        color: #999;
        font-size: 12px;
      }

      .jobs-management-body {
        width: 100%;
        max-width: 900px;
        flex: 1;
        margin: 0 auto;
        padding: 18px;
        overflow-y: auto;
        overscroll-behavior: contain;
      }

      .jobs-management-status {
        margin: 0 0 14px;
        color: #aaa;
        font-size: 13px;
      }

      .jobs-management-empty,
      .jobs-management-loading {
        display: grid;
        min-height: 45vh;
        place-content: center;
        text-align: center;
        color: #aaa;
      }

      .jobs-management-empty i {
        margin-bottom: 14px;
        color: #ed1b35;
        font-size: 42px;
      }

      .jobs-management-empty h3 {
        margin: 0 0 8px;
        color: #fff;
      }

      .jobs-management-empty p {
        max-width: 340px;
        margin: 0 auto 18px;
        line-height: 1.6;
      }

      .jobs-management-empty button {
        justify-self: center;
        padding: 11px 18px;
        border: 0;
        border-radius: 24px;
        background: #ed1b35;
        color: #fff;
        font-weight: 700;
        cursor: pointer;
      }

      .jobs-own-post {
        display: grid;
        grid-template-columns: 116px minmax(0, 1fr);
        gap: 15px;
        margin-bottom: 14px;
        padding: 13px;
        border: 1px solid rgba(255,255,255,.09);
        border-radius: 15px;
        background: #151515;
      }

      .jobs-own-post-media {
        position: relative;
        min-height: 130px;
        overflow: hidden;
        border-radius: 10px;
        background: #222;
      }

      .jobs-own-post-media video {
        display: block;
        width: 100%;
        height: 100%;
        min-height: 130px;
        object-fit: cover;
      }

      .jobs-own-post-media-placeholder {
        display: grid;
        min-height: 130px;
        place-items: center;
        color: #888;
        font-size: 30px;
      }

      .jobs-own-post-info {
        min-width: 0;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
      }

      .jobs-own-post-type {
        display: inline-flex;
        padding: 5px 9px;
        border-radius: 20px;
        background: rgba(237,27,53,.13);
        color: #ff5267;
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
      }

      .jobs-own-post-info h3 {
        margin: 8px 0 5px;
        color: #fff;
        font-size: 16px;
        line-height: 1.35;
        overflow-wrap: anywhere;
      }

      .jobs-own-post-info p {
        display: -webkit-box;
        margin: 0 0 8px;
        overflow: hidden;
        color: #aaa;
        font-size: 12px;
        line-height: 1.5;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
      }

      .jobs-own-post-date {
        margin-top: auto;
        color: #777;
        font-size: 11px;
      }

      .jobs-own-post-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 7px;
        margin-top: 11px;
      }

      .jobs-own-post-actions button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 8px 11px;
        border: 1px solid rgba(255,255,255,.10);
        border-radius: 20px;
        background: #222;
        color: #fff;
        font-size: 11px;
        font-weight: 650;
        cursor: pointer;
      }

      .jobs-own-post-actions button:hover {
        border-color: #ed1b35;
      }

      .jobs-own-post-actions .jobs-own-delete {
        color: #ff6578;
      }

      .jobs-edit-form {
        width: 100%;
        max-width: 680px;
        margin: 0 auto;
      }

      .jobs-edit-intro {
        margin: 0 0 20px;
        color: #aaa;
        font-size: 13px;
        line-height: 1.6;
      }

      .jobs-edit-field {
        display: block;
        margin-bottom: 16px;
      }

      .jobs-edit-field label {
        display: block;
        margin-bottom: 7px;
        color: #ddd;
        font-size: 13px;
        font-weight: 650;
      }

      .jobs-edit-field input,
      .jobs-edit-field textarea,
      .jobs-edit-field select {
        display: block;
        width: 100%;
        min-height: 46px;
        padding: 12px 13px;
        border: 1px solid #333;
        border-radius: 10px;
        outline: none;
        background: #171717;
        color: #fff;
        font: inherit;
        font-size: 14px;
      }

      .jobs-edit-field textarea {
        min-height: 130px;
        resize: vertical;
      }

      .jobs-edit-field input:focus,
      .jobs-edit-field textarea:focus,
      .jobs-edit-field select:focus {
        border-color: #ed1b35;
      }

      .jobs-edit-actions {
        display: flex;
        gap: 10px;
        margin-top: 22px;
      }

      .jobs-edit-actions button {
        flex: 1;
        min-height: 47px;
        border: 0;
        border-radius: 25px;
        font-weight: 750;
        cursor: pointer;
      }

      .jobs-edit-cancel {
        background: #252525;
        color: #fff;
      }

      .jobs-edit-save {
        background: #ed1b35;
        color: #fff;
      }

      .jobs-edit-save:disabled {
        opacity: .6;
        cursor: wait;
      }

      .jobs-edit-status {

              min-height: 20px;
        margin: 12px 0 0;
        font-size: 13px;
      }

      .jobs-edit-status.error { color: #ff6879; }
      .jobs-edit-status.success { color: #54d89b; }

      @media (max-width: 600px) {
        .jobs-header {
          gap: 6px;
        }

        .jobs-header-action {
          width: 38px;
          height: 38px;
        }

        .jobs-header-action i {
          font-size: 16px;
        }

        .jobs-management-header {
          min-height: 64px;
          padding: 10px 13px;
        }

        .jobs-management-body {
          padding: 13px;
        }

        .jobs-own-post {
          grid-template-columns: 88px minmax(0, 1fr);
          gap: 10px;
          padding: 10px;
        }

        .jobs-own-post-media,
        .jobs-own-post-media video,
        .jobs-own-post-media-placeholder {
          min-height: 112px;
        }

        .jobs-own-post-info h3 {
          font-size: 14px;
        }

        .jobs-own-post-actions button {
          padding: 7px 9px;
          font-size: 10px;
        }
      }

      @media (max-width: 370px) {
        .jobs-header {
          gap: 4px;
        }

        .jobs-header-action {
          width: 34px;
          height: 34px;
        }

        .jobs-logo {
          font-size: 17px;
        }

        .jobs-own-post {
          grid-template-columns: 76px minmax(0, 1fr);
        }
      }
    `;

    document.head.appendChild(style);
  }

  // ====================================================
  // MY POSTS MODAL
  // ====================================================

  function createMyJobsModal() {
    let modal = document.getElementById('myJobsModal');

    if (modal) return modal;

    modal = document.createElement('section');

    modal.id = 'myJobsModal';
    modal.className = 'jobs-management-modal';
    modal.setAttribute('aria-hidden', 'true');

    modal.innerHTML = `
      <header class="jobs-management-header">
        <button
          type="button"
          class="jobs-management-back"
          id="closeMyJobsBtn"
          aria-label="Close My Posts"
        >
          <i class="bi bi-arrow-left"></i>
        </button>

        <div class="jobs-management-heading">
          <h2 id="myJobsHeading">My Posts</h2>
          <p id="myJobsSubheading">Manage your Jobs and Talent posts</p>
        </div>
      </header>

      <div class="jobs-management-body" id="myJobsBody">
        <div class="jobs-management-loading">
          Loading your posts...
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#closeMyJobsBtn')
      .addEventListener('click', closeMyJobsModal);

    modal.addEventListener('click', event => {
      if (event.target === modal) {
        closeMyJobsModal();
      }
    });

    return modal;
  }

  function openMyJobsModal() {
    if (!jobsTokenRequired()) return;

    injectJobsManagementStyles();

    const modal = createMyJobsModal();

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');

    document.body.classList.add('jobs-modal-open');

    loadMyJobsPosts();
  }

  function closeMyJobsModal() {
    const modal = document.getElementById('myJobsModal');

    if (!modal) return;

    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');

    document.body.classList.remove('jobs-modal-open');

    activeEditPostId = null;
  }

  async function loadMyJobsPosts() {
    if (myJobsLoading) return;

    if (!jobsTokenRequired()) return;

    const modal = createMyJobsModal();
    const body = modal.querySelector('#myJobsBody');

    myJobsLoading = true;

    body.innerHTML = `
      <div class="jobs-management-loading">
        Loading your posts...
      </div>
    `;

    try {
      const response = await fetch(`${JOBS_ENDPOINT}/mine`, {
        method: 'GET',
        headers: jobsAuthHeaders(),
      });

      const result = await readJobsResponse(response);

      myJobsPosts = Array.isArray(result)
        ? result
        : Array.isArray(result?.data)
          ? result.data
          : [];

      renderMyJobsPosts();

    } catch (error) {
      console.error('My Jobs error:', error);

      body.innerHTML = `
        <div class="jobs-management-empty">
          <i class="bi bi-wifi-off"></i>
          <h3>Could not load your posts</h3>
          <p>${escapeJobsHTML(error.message || 'Please try again.')}</p>
          <button type="button" data-my-jobs-action="reload">
            Try again
          </button>
        </div>
      `;
    } finally {
      myJobsLoading = false;
    }
  }

  function renderMyJobsPosts() {
    const body = document.getElementById('myJobsBody');

    if (!body) return;

    const heading = document.getElementById('myJobsSubheading');

    if (heading) {
      heading.textContent =
        `${myJobsPosts.length} ${myJobsPosts.length === 1 ? 'post' : 'posts'} · Manage your opportunities`;
    }

    if (!myJobsPosts.length) {
      body.innerHTML = `
        <div class="jobs-management-empty">
          <i class="bi bi-briefcase"></i>
          <h3>You have not published anything yet</h3>
          <p>Your job listings and talent profiles will appear here after you publish them.</p>
          <button type="button" data-my-jobs-action="publish">
            <i class="bi bi-plus-lg"></i>
            Create your first post
          </button>
        </div>
      `;

      return;
    }

    body.innerHTML = `
      <p class="jobs-management-status">
        Your posts are visible to the Vindarr Jobs community.
      </p>

      <div class="jobs-own-post-list">
        ${myJobsPosts.map(post => {
          const id = escapeJobsHTML(post.id);
          const isTalent = getJobPostType(post) === 'talent';
          const videoUrl = safeJobsUrl(post.videoUrl);

          return `
            <article class="jobs-own-post" data-my-job-id="${id}">
              <div class="jobs-own-post-media">
                ${
                  videoUrl
                    ? `
                      <video
                        src="${escapeJobsHTML(videoUrl)}"
                        muted
                        playsinline
                        preload="metadata"
                      ></video>
                    `
                    : `
                      <div class="jobs-own-post-media-placeholder">
                        <i class="bi bi-camera-video"></i>
                      </div>
                    `
                }
              </div>

              <div class="jobs-own-post-info">
                <span class="jobs-own-post-type">
                  ${isTalent ? 'Talent profile' : 'Job listing'}
                </span>

                <h3>${escapeJobsHTML(post.title || 'Untitled')}</h3>

                <p>${escapeJobsHTML(post.description || '')}</p>

                <span class="jobs-own-post-date">
                  Published ${escapeJobsHTML(formatJobsDate(post.createdAt))}
                </span>

                <div class="jobs-own-post-actions">
                  <button
                    type="button"
                    data-my-jobs-action="edit"
                    data-id="${id}"
                  >
                    <i class="bi bi-pencil"></i>
                    Edit
                  </button>

                  <button
                    type="button"
                    data-my-jobs-action="share"
                    data-id="${id}"
                  >
                    <i class="bi bi-share"></i>
                    Share
                  </button>

                  <button
                    type="button"
                    class="jobs-own-delete"
                    data-my-jobs-action="delete"
                    data-id="${id}"
                  >
                    <i class="bi bi-trash3"></i>
                    Delete
                  </button>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  // ====================================================
  // EDIT POST SCREEN
  // ====================================================

  function openEditJobPost(id) {
    const post = myJobsPosts.find(
      item => String(item.id) === String(id)
    );

    if (!post) {
      alert('This post could not be found.');
      return;
    }

    activeEditPostId = String(post.id);

    const heading = document.getElementById('myJobsHeading');
    const subheading = document.getElementById('myJobsSubheading');
    const body = document.getElementById('myJobsBody');

    if (heading) heading.textContent = 'Edit Post';

    if (subheading) {
      subheading.textContent = 'Update your post information';
    }

    body.innerHTML = `
      <form class="jobs-edit-form" id="jobsEditForm">
        <p class="jobs-edit-intro">
          Update the information below. Your existing video and CV document
          will remain attached to this post.
        </p>

        <div class="jobs-edit-field">
          <label for="editJobTitle">Title *</label>
          <input
            type="text"
            id="editJobTitle"
            maxlength="150"
            required
            value="${escapeJobsHTML(post.title || '')}"
          >
        </div>

        <div class="jobs-edit-field">
          <label for="editJobDescription">Description *</label>
          <textarea
            id="editJobDescription"
            maxlength="5000"
            required
          >${escapeJobsHTML(post.description || '')}</textarea>
        </div>

        <div class="jobs-edit-field">
          <label for="editJobOrganization">Company / Professional Name</label>
          <input
            type="text"
            id="editJobOrganization"
            value="${escapeJobsHTML(post.organization || '')}"
          >
        </div>

        <div class="jobs-edit-field">
          <label for="editJobLocation">Location</label>
          <input
            type="text"
            id="editJobLocation"
            value="${escapeJobsHTML(post.location || '')}"
          >
        </div>

        ${getJobPostType(post) === 'job' ? `
          <div class="jobs-edit-field">
            <label for="editJobWebsite">Company / Opportunity Website</label>
            <input type="url" id="editJobWebsite"
              value="${escapeJobsHTML(post.website || '')}"
              placeholder="https://www.company.com">
          </div>
        ` : ''}

        <div class="jobs-edit-field">
          <label for="editJobEmail">Contact Email *</label>
          <input
            type="email"
            id="editJobEmail"
            required
            value="${escapeJobsHTML(post.email || '')}"
          >

                  </div>

        ${
          getJobPostType(post) === 'job'
            ? `
              <div class="jobs-edit-field">
                <label for="editJobSalary">Salary / Compensation</label>
                <input
                  type="text"
                  id="editJobSalary"
                  value="${escapeJobsHTML(post.salary || '')}"
                >
              </div>

              <div class="jobs-edit-field">
                <label for="editJobEmploymentType">Employment Type</label>
                <select id="editJobEmploymentType">
                  <option value="">Select type</option>
                  ${[
                    'Full-time',
                    'Part-time',
                    'Contract',
                    'Internship',
                    'Remote',
                    'Hybrid',
                    'Freelance',
                  ].map(type => `
                    <option
                      value="${escapeJobsHTML(type)}"
                      ${post.employmentType === type ? 'selected' : ''}
                    >
                      ${escapeJobsHTML(type)}
                    </option>
                  `).join('')}
                </select>
              </div>
            `
            : ''
        }

        <div class="jobs-edit-field">
          <label for="editJobSkills">Skills</label>
          <input
            type="text"
            id="editJobSkills"
            value="${escapeJobsHTML(
              Array.isArray(post.skills)
                ? post.skills.join(', ')
                : post.skills || ''
            )}"
          >
        </div>

        <p class="jobs-edit-status" id="jobsEditStatus" role="status"></p>

        <div class="jobs-edit-actions">
          <button
            type="button"
            class="jobs-edit-cancel"
            data-my-jobs-action="back"
          >
            Cancel
          </button>

          <button
            type="submit"
            class="jobs-edit-save"
            id="saveJobsEditBtn"
          >
            Save Changes
          </button>
        </div>
      </form>
    `;

    body.querySelector('#jobsEditForm')
      .addEventListener('submit', saveEditedJobPost);
  }

  function currentPostIsJob(postId) {
    const post = myJobsPosts.find(item => String(item.id) === String(postId));
    return post ? getJobPostType(post) === 'job' : false;
  }

  async function saveEditedJobPost(event) {
    event.preventDefault();

    if (!jobsTokenRequired()) return;

    const postId = activeEditPostId;

    if (!postId) return;

    const saveButton = document.getElementById('saveJobsEditBtn');
    const status = document.getElementById('jobsEditStatus');

    if (!saveButton || saveButton.disabled) return;

    const title = document.getElementById('editJobTitle')?.value.trim();
    const description = document.getElementById('editJobDescription')?.value.trim();
    const email = document.getElementById('editJobEmail')?.value.trim();

    if (!title || !description || !email) {
      status.textContent = 'Please complete the required fields.';
      status.className = 'jobs-edit-status error';
      return;
    }

    const payload = {
      title,
      description,
      email,
      organization: document.getElementById('editJobOrganization')?.value.trim() || '',
      location: document.getElementById('editJobLocation')?.value.trim() || '',
      skills: document.getElementById('editJobSkills')?.value.trim() || '',
    };

    if (currentPostIsJob(postId)) {
      const websiteValue = document.getElementById('editJobWebsite')?.value.trim() || '';
      const website = websiteValue ? normalizeJobWebsite(websiteValue) : '';
      if (websiteValue && !website) {
        status.textContent = 'Enter a valid website address.';
        status.className = 'jobs-edit-status error';
        return;
      }
      payload.website = website;
    }

    const originalText = saveButton.textContent;

    saveButton.disabled = true;
    saveButton.textContent = 'Saving...';

    status.textContent = '';
    status.className = 'jobs-edit-status';

    const currentPost = myJobsPosts.find(
      post => String(post.id) === String(postId)
    );

    if (currentPost && getJobPostType(currentPost) === 'job') {
      payload.salary =
        document.getElementById('editJobSalary')?.value.trim() || '';

      payload.employmentType =
        document.getElementById('editJobEmploymentType')?.value || '';
    }

    try {
      const response = await fetch(
        `${JOBS_ENDPOINT}/${encodeURIComponent(postId)}`,
        {
          method: 'PATCH',
          headers: jobsAuthHeaders({
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify(payload),
        }
      );

      const updatedPost = await readJobsResponse(response);

      const index = myJobsPosts.findIndex(
        post => String(post.id) === String(postId)
      );

      if (index !== -1) {
        myJobsPosts[index] = {
          ...myJobsPosts[index],
          ...updatedPost,
        };
      }

      const feedIndex = jobsCurrentPosts.findIndex(
        post => String(post.id) === String(postId)
      );

      if (feedIndex !== -1) {
        jobsCurrentPosts[feedIndex] = {
          ...jobsCurrentPosts[feedIndex],
          ...updatedPost,
        };
      }

      status.textContent = 'Your post has been updated.';
      status.className = 'jobs-edit-status success';

      // Return to the user's post list after a successful save.
      window.setTimeout(() => {
        activeEditPostId = null;
        renderMyJobsPosts();

        const heading = document.getElementById('myJobsHeading');
        const subheading = document.getElementById('myJobsSubheading');

        if (heading) heading.textContent = 'My Posts';

        if (subheading) {
          subheading.textContent =
            `${myJobsPosts.length} ${myJobsPosts.length === 1 ? 'post' : 'posts'} · Manage your opportunities`;
        }

        // Refresh the feed so the updated details appear there too.
        loadJobs(true);
      }, 450);

    } catch (error) {
      console.error('Update job error:', error);

      status.textContent =
        error.message || 'Could not update this post.';

      status.className = 'jobs-edit-status error';

    } finally {
      saveButton.disabled = false;
      saveButton.textContent = originalText;
    }
  }

  // ====================================================
  // DELETE POST
  // ====================================================

  async function deleteMyJobPost(id) {
    if (!jobsTokenRequired()) return;

    const post = myJobsPosts.find(
      item => String(item.id) === String(id)
    );

    if (!post) return;

    const confirmed = window.confirm(
      `Delete "${post.title || 'this post'}"? This action cannot be undone.`
    );

    if (!confirmed) return;

    try {
      const response = await fetch(
        `${JOBS_ENDPOINT}/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: jobsAuthHeaders(),
        }
      );

      await readJobsResponse(response);

      myJobsPosts = myJobsPosts.filter(
        item => String(item.id) !== String(id)
      );

      jobsCurrentPosts = jobsCurrentPosts.filter(
        item => String(item.id) !== String(id)
      );

      document
        .querySelector(`.job-feed-card[data-job-id="${CSS.escape(String(id))}"]`)
        ?.remove();

      renderMyJobsPosts();

      const heading = document.getElementById('myJobsSubheading');

      if (heading) {
        heading.textContent =
          `${myJobsPosts.length} ${myJobsPosts.length === 1 ? 'post' : 'posts'} · Manage your opportunities`;
      }

      setJobsMessage('Your post was deleted.', 'success');

      window.setTimeout(clearJobsMessage, 2500);

      if (!jobsCurrentPosts.length) {
        loadJobs(true);
      }

    } catch (error) {
      console.error('Delete job error:', error);

      alert(error.message || 'Could not delete this post.');
    }
  }

  // ====================================================
  // MY POSTS ACTION EVENTS
  // ====================================================

  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-my-jobs-action]');

    if (!button) return;

    const action = button.dataset.myJobsAction;
    const id = button.dataset.id;

    if (action === 'reload') {
      loadMyJobsPosts();
      return;
    }

    if (action === 'publish') {
      closeMyJobsModal();
      openJobsPublishModal();
      return;
    }

    if (action === 'back') {
      activeEditPostId = null;

      const heading = document.getElementById('myJobsHeading');
      const subheading = document.getElementById('myJobsSubheading');

      if (heading) heading.textContent = 'My Posts';

      if (subheading) {
        subheading.textContent =
          `${myJobsPosts.length} ${myJobsPosts.length === 1 ? 'post' : 'posts'} · Manage your opportunities`;
      }

      renderMyJobsPosts();
      return;
    }

    if (action === 'edit') {
      openEditJobPost(id);
      return;
    }

    if (action === 'delete') {
      await deleteMyJobPost(id);
      return;
    }

    if (action === 'share') {
      const post = myJobsPosts.find(
        item => String(item.id) === String(id)
      );

      if (post) {
        await shareJobPost(post);
      }
    }
  });

  // ====================================================
  // LOAD JOBS
  // ====================================================

  async function loadJobs(reset = false) {
    if (!jobsFeed) return;

    if (jobsLoading && !reset) return;
    if (!jobsHasMore && !reset) return;

    if (reset) {
      if (jobsAbortController) {
        jobsAbortController.abort();
      }

      jobsRequestId++;

      jobsLoading = false;
      jobsPage = 1;
      jobsHasMore = true;
      jobsCurrentPosts = [];

      jobsFeed.innerHTML = '';

      clearJobsMessage();
    }

    jobsLoading = true;

    const requestId = ++jobsRequestId;

    jobsAbortController = new AbortController();

    const controller = jobsAbortController;

    if (jobsPage === 1) {
      jobsFeed.innerHTML = `
        <div class="jobs-loading">
          <span class="jobs-spinner"></span>
          <p>Finding opportunities for you...</p>
        </div>
      `;
    } else {
      jobsFeed.insertAdjacentHTML(
        'beforeend',
        `
          <div class="jobs-more-loading">
            <span class="jobs-spinner"></span>

                      </div>
        `
      );
    }

    try {
      let requestUrl;

      if (jobsSearchQuery) {
        const params = new URLSearchParams({
          q: jobsSearchQuery,
          type: jobsCurrentType,
        });

        requestUrl =
          `${JOBS_ENDPOINT}/search?${params.toString()}`;

      } else {
        const params = new URLSearchParams({
          page: String(jobsPage),
          limit: String(JOBS_PAGE_SIZE),
          type: jobsCurrentType,
          session: jobsSessionId,
        });

        requestUrl =
          `${JOBS_ENDPOINT}?${params.toString()}`;
      }

      const response = await fetch(requestUrl, {
        method: 'GET',
        headers: jobsAuthHeaders(),
        signal: controller.signal,
      });

      const result = await readJobsResponse(response);

      if (requestId !== jobsRequestId) return;

      const posts = Array.isArray(result)
        ? result
        : Array.isArray(result?.data)
          ? result.data
          : [];

      if (jobsSearchQuery) {
        jobsHasMore = false;
      } else if (typeof result?.hasMore === 'boolean') {
        jobsHasMore = result.hasMore;
      } else {
        jobsHasMore = posts.length === JOBS_PAGE_SIZE;
      }

      if (jobsPage === 1) {
        jobsFeed.innerHTML = '';
      }

      jobsCurrentPosts = jobsPage === 1
        ? posts
        : [...jobsCurrentPosts, ...posts];

      if (!posts.length && jobsPage === 1) {
        showJobsEmptyState(
          'No posts found',
          'There are no matching opportunities right now. Be the first to publish one.'
        );

        jobsHasMore = false;
        return;
      }

      renderJobs(posts);

      if (!jobsSearchQuery) {
        jobsPage++;
      }

    } catch (error) {
      if (error.name === 'AbortError') return;
      if (requestId !== jobsRequestId) return;

      console.error('Jobs feed error:', error);

      if (jobsPage === 1) {
        showJobsEmptyState(
          'Could not load Jobs',
          error.message || 'Please check your connection and try again.',
          'bi-wifi-off'
        );

        const retryButton = jobsFeed.querySelector(
          '.jobs-empty button'
        );

        if (retryButton) {
          retryButton.dataset.jobsAction = 'retry';
          retryButton.innerHTML = 'Try again';
        }
      } else {
        setJobsMessage(
          'Could not load more posts. Please try again.',
          'error'
        );
      }

    } finally {
      if (requestId === jobsRequestId) {
        jobsLoading = false;

        jobsFeed
          .querySelectorAll('.jobs-more-loading')
          .forEach(element => element.remove());

        setupJobsVideoObserver();
        setupJobsInfiniteScroll();
      }
    }
  }

  // ====================================================
  // RENDER JOBS AND TALENT POSTS
  // ====================================================

  function renderJobs(posts) {
    if (!Array.isArray(posts) || !posts.length || !jobsFeed) {
      return;
    }

    const html = posts.map(post => {
      const id = String(post.id ?? '');

      const type = getJobPostType(post);
      const isTalent = type === 'talent';

      const title = escapeJobsHTML(post.title || 'Untitled');
      const description = escapeJobsHTML(post.description || '');
      const organization = escapeJobsHTML(post.organization || '');
      const location = escapeJobsHTML(post.location || '');
      const salary = escapeJobsHTML(post.salary || '');
      const employmentType = escapeJobsHTML(post.employmentType || '');
      const username = escapeJobsHTML(getJobAuthor(post));
      const avatar = escapeJobsHTML(getJobAvatar(post));
      const videoUrl = escapeJobsHTML(safeJobsUrl(post.videoUrl));

      const saved = isJobSaved(id);

      const metaParts = [
        location,
        employmentType,
        salary,
      ].filter(Boolean);

      const tags = getJobSkills(post)
        .slice(0, 5)
        .map(skill => `
          <span>#${escapeJobsHTML(skill)}</span>
        `)
        .join('');

      const authorDescription = isTalent
        ? 'Professional profile'
        : 'Recruiter / Employer';

      return `
        <article
          class="job-feed-card"
          data-job-id="${escapeJobsHTML(id)}"
          data-post-type="${escapeJobsHTML(type)}"
        >

          ${
            videoUrl
              ? `
                <video
                  class="job-feed-video"
                  src="${videoUrl}"
                  autoplay
                  muted
                  loop
                  playsinline
                  preload="metadata"
                  aria-label="${title}"
                ></video>
              `
              : `
                <div class="job-video-placeholder">
                  <i class="bi bi-camera-video"></i>
                  <span>Video unavailable</span>
                </div>
              `
          }

          <div class="job-video-shade"></div>

          <div class="job-card-top">
            <span class="job-type-pill ${
              isTalent ? 'talent-pill' : 'hiring-pill'
            }">
              <i class="bi ${
                isTalent
                  ? 'bi-person-workspace'
                  : 'bi-briefcase-fill'
              }"></i>
              ${getJobLabel(post)}
            </span>

            <button
              type="button"
              class="job-sound-toggle"
              data-action="sound"
              aria-label="Unmute video"
              title="Unmute video"
            >
              <i class="bi bi-volume-mute-fill"></i>
            </button>
          </div>

          <div class="job-action-rail">
            <div class="job-action">
              <button
                type="button"
                data-action="share"
                aria-label="Share post"
                title="Share"
              >
                <i class="bi bi-share-fill"></i>
              </button>
              <span>Share</span>
            </div>

            <div class="job-action">
              <button
                type="button"
                data-action="save"
                class="${saved ? 'saved' : ''}"
                aria-label="${saved ? 'Remove saved post' : 'Save post'}"
                title="${saved ? 'Saved' : 'Save'}"
              >
                <i class="bi ${
                  saved
                    ? 'bi-bookmark-check-fill'
                    : 'bi-bookmark-fill'
                }"></i>
              </button>
              <span>${saved ? 'Saved' : 'Save'}</span>
            </div>

            <div class="job-action">
              ${
                isTalent
                  ? `
                    <button
                      type="button"
                      data-action="connect"
                      aria-label="Connect with talent"
                      title="Connect"
                    >
                      <i class="bi bi-envelope-fill"></i>
                    </button>
                    <span>Connect</span>
                  `
                  : `
                    <button
                      type="button"
                      data-action="apply"
                      aria-label="Apply for job"
                      title="Apply"
                    >
                      <i class="bi bi-briefcase-fill"></i>
                    </button>
                    <span>Apply</span>
                  `
              }
            </div>
          </div>

          <div class="job-card-content">
            <div class="job-author-row">
              <img
                src="${avatar}"
                alt="${username}"
                class="job-author-avatar"
                data-job-avatar
              >

              <div class="job-author-info">
                <strong>${username}</strong>
                <small>${authorDescription}</small>
              </div>
            </div>

            <div class="job-description-block">
              <h2>${title}</h2>

              ${
                organization
                  ? `<p class="job-organization">${organization}</p>`
                  : ''
              }

              <p class="job-description-text">${description}</p>

              ${
                metaParts.length
                  ? `
                    <div class="job-meta-line">
                      ${metaParts.map(item => `<span>${item}</span>`).join('<b>·</b>')}
                    </div>
                  `
                  : ''
              }

              ${
                tags
                  ? `<div class="job-skills-tags">${tags}</div>`
                  : ''
              }

              <button
                type="button"
                class="job-read-more"
                data-action="details"
              >
                More details
                <i class="bi bi-arrow-up-right"></i>
              </button>
            </div>

            <div class="job-primary-cta">
              ${
                isTalent
                  ? `
                    <button type="button" data-action="cv">
                      <i class="bi bi-file-earmark-pdf-fill"></i>
                      View CV Document
                    </button>
                  `
                  : `
                    <button type="button" data-action="apply">
                      <i class="bi bi-send-fill"></i>
                      Apply in 1 Tap
                    </button>
                  `
              }
            </div>
          </div>
        </article>
      `;
    }).join('');

    jobsFeed.insertAdjacentHTML('beforeend', html);

    setupJobsVideoObserver();
    setupJobsAvatarFallbacks();
  }

  // ====================================================
  // AVATAR FALLBACK
  // ====================================================

  function setupJobsAvatarFallbacks() {
    jobsFeed?.querySelectorAll('[data-job-avatar]').forEach(img => {
      if (img.dataset.fallbackReady === 'true') return;

      img.dataset.fallbackReady = 'true';

      img.addEventListener('error', () => {
        img.src = 'https://i.pravatar.cc/150';
      }, { once: true });
    });
  }

  // ====================================================
  // VIDEO PLAYBACK
  // ====================================================

  function setupJobsVideoObserver() {
    if (!jobsFeed) return;

    if (jobsVideoObserver) {
      jobsVideoObserver.disconnect();
      jobsVideoObserver = null;
    }

    const videos = jobsFeed.querySelectorAll('.job-feed-video');

    if (!videos.length) return;

    if (!('IntersectionObserver' in window)) {
      videos.forEach(video => {
        video.muted = true;
        video.play().catch(() => {});
      });

      return;
    }

    jobsVideoObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        const video = entry.target;

                if (
          entry.isIntersecting &&
          entry.intersectionRatio >= 0.65
        ) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      });
    }, {
      root: jobsFeed,
      threshold: [0, 0.3, 0.65, 1],
    });

    videos.forEach(video => {
      if (video.dataset.soundEnabled !== 'true') {
        video.muted = true;
      }

      jobsVideoObserver.observe(video);
    });
  }

  function toggleJobSound(button, card) {
    const video = card.querySelector('.job-feed-video');

    if (!video) return;

    video.muted = !video.muted;

    video.dataset.soundEnabled = video.muted ? 'false' : 'true';

    if (!video.paused) {
      video.play().catch(() => {});
    }

    button.innerHTML = video.muted
      ? '<i class="bi bi-volume-mute-fill"></i>'
      : '<i class="bi bi-volume-up-fill"></i>';

    button.setAttribute(
      'aria-label',
      video.muted ? 'Unmute video' : 'Mute video'
    );

    button.title = video.muted ? 'Unmute video' : 'Mute video';
  }

  // ====================================================
  // SAVE / UNSAVE JOB
  // ====================================================

  function toggleSaveJob(id, button) {
    let saved = getSavedJobs();

    const postId = String(id);
    const alreadySaved = saved.includes(postId);

    saved = alreadySaved
      ? saved.filter(item => item !== postId)
      : [...saved, postId];

    localStorage.setItem(SAVED_JOBS_KEY, JSON.stringify(saved));

    const isNowSaved = !alreadySaved;

    button.classList.toggle('saved', isNowSaved);

    button.innerHTML = isNowSaved
      ? '<i class="bi bi-bookmark-check-fill"></i>'
      : '<i class="bi bi-bookmark-fill"></i>';

    button.setAttribute(
      'aria-label',
      isNowSaved ? 'Remove saved post' : 'Save post'
    );

    button.title = isNowSaved ? 'Saved' : 'Save';

    const label = button.parentElement?.querySelector('span');

    if (label) {
      label.textContent = isNowSaved ? 'Saved' : 'Save';
    }
  }

  // ====================================================
  // SHARE JOB
  // ====================================================

  async function shareJobPost(post) {
    const url = new URL(window.location.href);

    url.search = '';
    url.searchParams.set('job', String(post.id));

    const shareData = {
      title: post.title || 'Vindarr Jobs',
      text: post.description ||
        'Discover this opportunity on Vindarr Jobs.',
      url: url.href,
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url.href);

        setJobsMessage('Link copied successfully!', 'success');

        window.setTimeout(clearJobsMessage, 2500);
      } else {
        window.prompt('Copy this link:', url.href);
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        console.error('Share error:', error);
      }
    }
  }

  // ====================================================
  // APPLY / CONNECT
  // ====================================================

  function contactJobPoster(post) {
    if (!post?.email) {
      alert('This post does not have a contact email.');
      return;
    }

    const email = String(post.email).trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      alert('The contact email for this post is invalid.');
      return;
    }

    const subject = getJobEmailSubject(post);

    const body = getJobPostType(post) === 'talent'
      ? `Hello ${getJobAuthor(post)},

I viewed your talent profile on Vindarr Jobs and would like to discuss a potential opportunity.

Regards,`
      : `Hello,

I am interested in applying for ${post.title || 'this opportunity'} listed on Vindarr Jobs.

Please let me know the next steps.

Regards,`;

    window.location.href =
      `mailto:${encodeURIComponent(email)}` +
      `?subject=${encodeURIComponent(subject)}` +
      `&body=${encodeURIComponent(body)}`;
  }

  // ====================================================
  // VIEW TALENT CV
  // ====================================================

  function viewTalentCV(post) {
    const postId = post?.id;

    if (!postId) {
      alert('This talent profile does not have a valid post ID.');
      return;
    }

    // Never open cvUrl or a Cloudinary URL directly. The dedicated Vindarr
    // viewer requests the PDF from the authenticated /jobs/:id/cv endpoint.
    if (post.hasCv === false || (!post.hasCv && !post.cvPublicId)) {
      alert('No CV document has been attached to this talent profile.');
      return;
    }

    const viewerUrl = `cv-viewer.html?jobId=${encodeURIComponent(postId)}`;
    window.open(viewerUrl, '_blank', 'noopener,noreferrer');
  }

  // ====================================================
  // JOB DETAILS MODAL
  // ====================================================

  function openJobDetails(post) {
    const modal = document.getElementById('jobDetailModal');
    const content = document.getElementById('jobDetailContent');

    if (!modal || !content || !post) return;

    activeJobDetailPost = post;

    const isTalent = getJobPostType(post) === 'talent';
    const skills = getJobSkills(post).join(', ');

    content.innerHTML = `
      <div class="job-detail-body">
        <span class="job-detail-type">
          ${isTalent ? 'Talent profile' : 'Job opportunity'}
        </span>

        <h2>${escapeJobsHTML(post.title || '')}</h2>

        ${
          post.organization
            ? `<p class="job-detail-company">${escapeJobsHTML(post.organization)}</p>`
            : ''
        }

        <div class="job-detail-author">
          <img
            src="${escapeJobsHTML(getJobAvatar(post))}"
            alt=""
            data-detail-avatar
          >

          <div>
            <strong>${escapeJobsHTML(getJobAuthor(post))}</strong>
            <small>${escapeJobsHTML(formatJobsDate(post.createdAt))}</small>
          </div>
        </div>

        <div class="job-detail-meta">
          ${
            post.location
              ? `<span><i class="bi bi-geo-alt"></i>${escapeJobsHTML(post.location)}</span>`
              : ''
          }

          ${
            post.employmentType
              ? `<span><i class="bi bi-clock"></i>${escapeJobsHTML(post.employmentType)}</span>`
              : ''
          }

          ${
            post.salary
              ? `<span><i class="bi bi-cash"></i>${escapeJobsHTML(post.salary)}</span>`
              : ''
          }
        </div>

        <h3>Description</h3>

        <p class="job-detail-description">
          ${escapeJobsHTML(post.description || '')}
        </p>

        ${
          skills
            ? `<h3>Skills</h3><p>${escapeJobsHTML(skills)}</p>`
            : ''
        }

        <div class="job-detail-buttons">
          ${
            isTalent
              ? `
                <button type="button" data-detail-action="cv">
                  <i class="bi bi-file-earmark-pdf"></i>
                  View CV
                </button>

                <button type="button" data-detail-action="connect">
                  <i class="bi bi-envelope"></i>
                  Connect
                </button>
              `
              : `
                ${
                  normalizeJobWebsite(post.website)
                    ? `<a
                        class="job-detail-website"
                        href="${escapeJobsHTML(normalizeJobWebsite(post.website))}"
                        target="_blank"
                        rel="noopener noreferrer"
                      ><i class="bi bi-globe2"></i> Visit Website</a>`
                    : ''
                }
                <button
                  type="button"
                  class="job-detail-apply"
                  data-detail-action="apply"
                >
                  <i class="bi bi-send-fill"></i>
                  Apply by Email
                </button>
              `
          }
        </div>
      </div>
    `;

    const detailAvatar = content.querySelector('[data-detail-avatar]');

    detailAvatar?.addEventListener('error', () => {
      detailAvatar.src = 'https://i.pravatar.cc/150';
    }, { once: true });

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');

    document.body.classList.add('jobs-modal-open');
  }

  function closeJobDetails() {
    const modal = document.getElementById('jobDetailModal');

    modal?.classList.remove('open');
    modal?.setAttribute('aria-hidden', 'true');

    document.body.classList.remove('jobs-modal-open');

    activeJobDetailPost = null;
  }

  // ====================================================
  // FEED ACTION EVENTS
  // ====================================================

  jobsFeed?.addEventListener('click', async event => {
    const actionButton = event.target.closest('[data-action]');

    if (!actionButton) return;

    const card = actionButton.closest('.job-feed-card');

    if (!card) return;

    const post = getPostById(card.dataset.jobId);

    if (!post) return;

    const action = actionButton.dataset.action;

    if (action === 'sound') {
      toggleJobSound(actionButton, card);
      return;
    }

    if (action === 'save') {
      toggleSaveJob(post.id, actionButton);
      return;
    }

    if (action === 'share') {
      await shareJobPost(post);
      return;
    }

    if (action === 'apply' || action === 'connect') {
      contactJobPoster(post);
      return;
    }

    if (action === 'cv') {
      viewTalentCV(post);
      return;
    }

    if (action === 'details') {
      openJobDetails(post);
    }
  });

  jobsFeed?.addEventListener('click', event => {
    const actionButton = event.target.closest('[data-jobs-action]');

    if (!actionButton) return;

    const action = actionButton.dataset.jobsAction;

    if (action === 'publish') {
      openJobsPublishModal();
    }

    if (action === 'retry') {
      loadJobs(true);
    }
  });

  // ====================================================
  // DETAIL MODAL ACTION EVENTS
  // ====================================================

  document.getElementById('jobDetailContent')
    ?.addEventListener('click', event => {
      const button = event.target.closest('[data-detail-action]');

      if (!button || !activeJobDetailPost) return;

      const action = button.dataset.detailAction;

      if (action === 'cv') {
        viewTalentCV(activeJobDetailPost);

              }

      if (action === 'connect' || action === 'apply') {
        contactJobPoster(activeJobDetailPost);
      }
    });

  // ====================================================
  // FILTER TABS
  // ====================================================

  document.querySelectorAll('.jobs-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.jobs-tab').forEach(item => {
        item.classList.remove('active');
      });

      tab.classList.add('active');

      jobsCurrentType = tab.dataset.type || 'all';

      loadJobs(true);
    });
  });

  // ====================================================
  // SEARCH
  // ====================================================

  jobsSearchInput?.addEventListener('input', () => {
    clearTimeout(jobsSearchTimer);

    jobsSearchQuery = jobsSearchInput.value.trim();

    jobsSearchTimer = window.setTimeout(() => {
      loadJobs(true);
    }, 450);

    if (clearJobsSearch) {
      clearJobsSearch.classList.toggle(
        'visible',
        Boolean(jobsSearchInput.value)
      );
    }
  });

  clearJobsSearch?.addEventListener('click', () => {
    clearTimeout(jobsSearchTimer);

    if (jobsSearchInput) {
      jobsSearchInput.value = '';
    }

    jobsSearchQuery = '';

    clearJobsSearch.classList.remove('visible');

    loadJobs(true);
  });

  // ====================================================
  // INFINITE SCROLL
  // ====================================================

  function setupJobsInfiniteScroll() {
    if (!jobsFeed || !jobsLoadTrigger) return;

    // The observer uses #jobsFeed as its scroll root, so the trigger must
    // remain a descendant of that element. loadJobs() clears feed.innerHTML;
    // reattach the trigger every time this setup function runs.
    if (jobsLoadTrigger.parentElement !== jobsFeed) {
      jobsFeed.appendChild(jobsLoadTrigger);
    }

    if (!('IntersectionObserver' in window)) return;

    if (jobsObserver) {
      jobsObserver.disconnect();
      jobsObserver = null;
    }

    jobsObserver = new IntersectionObserver(entries => {
      const entry = entries[0];

      if (
        entry?.isIntersecting &&
        jobsHasMore &&
        !jobsLoading &&
        !jobsSearchQuery
      ) {
        loadJobs(false);
      }
    }, {
      root: jobsFeed,
      rootMargin: '700px',
    });

    jobsObserver.observe(jobsLoadTrigger);
  }

  // ====================================================
  // PUBLISH MODAL
  // ====================================================

  function openJobsPublishModal() {
    if (!jobsTokenRequired()) return;

    if (!publishModal) return;

    publishModal.classList.add('open');
    publishModal.setAttribute('aria-hidden', 'false');

    document.body.classList.add('jobs-modal-open');
  }

  function closeJobsPublishModal() {
    publishModal?.classList.remove('open');
    publishModal?.setAttribute('aria-hidden', 'true');

    document.body.classList.remove('jobs-modal-open');
  }

  document.getElementById('openPublishBtn')
    ?.addEventListener('click', openJobsPublishModal);

  document.getElementById('closePublishBtn')
    ?.addEventListener('click', closeJobsPublishModal);

  // ====================================================
  // PUBLISH TYPE SWITCHING
  // ====================================================

  function selectPublishType(type) {
    selectedPublishType = type === 'talent' ? 'talent' : 'job';

    const postTypeInput = document.getElementById('publishPostType');

    if (postTypeInput) {
      postTypeInput.value = selectedPublishType;
    }

    document.querySelectorAll('.publish-type-option')
      .forEach(option => {
        option.classList.toggle(
          'active',
          option.dataset.postType === selectedPublishType
        );
      });

    const isTalent = selectedPublishType === 'talent';

    const cvField = document.getElementById('cvField');
    const salaryField = document.getElementById('salaryField');
    const employmentField = document.getElementById('employmentField');

    cvField?.classList.toggle('hidden', !isTalent);

    if (talentCvInput) {
      talentCvInput.required = isTalent;
    }

    salaryField?.classList.toggle('hidden', isTalent);
    employmentField?.classList.toggle('hidden', isTalent);

    const organizationLabel =
      document.getElementById('organizationLabel');

    if (organizationLabel) {
      organizationLabel.textContent = isTalent
        ? 'Company / Professional Name'
        : 'Company / Organization';
    }

    const emailLabel = document.getElementById('emailLabel');

    if (emailLabel) {
      emailLabel.textContent = isTalent
        ? 'Contact Email *'
        : 'Application Email *';
    }

    const emailHelp = document.getElementById('emailHelp');

    if (emailHelp) {
      emailHelp.textContent = isTalent
        ? 'Employers and interested people will use this email to contact you.'
        : 'Applicants will use this email address to contact you.';
    }

    const submitLabel = document.querySelector(
      '#publishSubmitBtn span'
    );

    if (submitLabel) {
      submitLabel.textContent = isTalent
        ? 'Publish Talent Profile'
        : 'Publish Job';
    }
  }

  document.querySelectorAll('.publish-type-option')
    .forEach(option => {
      option.addEventListener('click', () => {
        selectPublishType(option.dataset.postType);
      });
    });

  // ====================================================
  // VIDEO PREVIEW
  // ====================================================

  function clearJobVideoPreview(resetInput = false) {
    if (resetInput && jobVideoInput) {
      jobVideoInput.value = '';
    }

    if (jobVideoPreviewUrl) {
      URL.revokeObjectURL(jobVideoPreviewUrl);
      jobVideoPreviewUrl = null;
    }

    if (jobVideoPreview) {
      jobVideoPreview.pause();
      jobVideoPreview.removeAttribute('src');
      jobVideoPreview.load();
      jobVideoPreview.classList.add('hidden');
    }

    videoPreviewContainer?.classList.add('hidden');
    removeVideoBtn?.classList.add('hidden');
  }

  jobVideoInput?.addEventListener('change', () => {
    const file = jobVideoInput.files?.[0];

    if (!file) {
      clearJobVideoPreview(false);
      return;
    }

    if (!file.type.startsWith('video/')) {
      alert('Please select a valid video file.');
      clearJobVideoPreview(true);
      return;
    }

    if (file.size > MAX_VIDEO_SIZE) {
      alert('Video must not exceed 100 MB.');
      clearJobVideoPreview(true);
      return;
    }

    clearJobVideoPreview(false);

    jobVideoPreviewUrl = URL.createObjectURL(file);

    if (jobVideoPreview) {
      jobVideoPreview.src = jobVideoPreviewUrl;
      jobVideoPreview.controls = true;
      jobVideoPreview.playsInline = true;
      jobVideoPreview.preload = 'metadata';
      jobVideoPreview.classList.remove('hidden');
      jobVideoPreview.load();
    }

    videoPreviewContainer?.classList.remove('hidden');
    removeVideoBtn?.classList.remove('hidden');
  });

  removeVideoBtn?.addEventListener('click', () => {
    clearJobVideoPreview(true);
  });

  // ====================================================
  // CV PREVIEW
  // ====================================================

  function clearTalentCvPreview(resetInput = false) {
    if (resetInput && talentCvInput) {
      talentCvInput.value = '';
    }

    if (talentCvPreviewUrl) {
      URL.revokeObjectURL(talentCvPreviewUrl);
      talentCvPreviewUrl = null;
    }

    if (cvPreview) {
      cvPreview.src = 'about:blank';
    }

    cvPreviewContainer?.classList.add('hidden');

    const fileName = document.getElementById('cvFileName');

    if (fileName) {
      fileName.textContent = 'Choose your CV document';
    }
  }

  talentCvInput?.addEventListener('change', () => {
    const file = talentCvInput.files?.[0];

    if (!file) {
      clearTalentCvPreview(false);
      return;
    }

    const isPdf =
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf');

    if (!isPdf) {
      alert('Your CV must be a PDF document.');
      clearTalentCvPreview(true);
      return;
    }

    if (file.size > MAX_CV_SIZE) {
      alert('CV must not exceed 10 MB.');
      clearTalentCvPreview(true);
      return;
    }

    if (talentCvPreviewUrl) {
      URL.revokeObjectURL(talentCvPreviewUrl);
    }

    talentCvPreviewUrl = URL.createObjectURL(file);

    const fileName = document.getElementById('cvFileName');

    if (fileName) {
      fileName.textContent = file.name;
    }

    if (cvPreview) {
      cvPreview.src = talentCvPreviewUrl;
    }

    cvPreviewContainer?.classList.remove('hidden');
  });

  removeCvBtn?.addEventListener('click', () => {
    clearTalentCvPreview(true);
  });

  // ====================================================
  // PUBLISH VALIDATION
  // ====================================================

  function setPublishStatus(message, type = '') {
    const status = document.getElementById('publishStatus');

    if (!status) return;

    status.textContent = message;
    status.className = type;
  }

  function validatePublishForm(videoFile, cvFile) {
    if (!videoFile) {
      setPublishStatus('Please upload a video.', 'publish-error');
      return false;
    }

    if (!videoFile.type.startsWith('video/')) {
      setPublishStatus('Please select a valid video file.', 'publish-error');
      return false;
    }

    if (videoFile.size > MAX_VIDEO_SIZE) {
      setPublishStatus('Video must not exceed 100 MB.', 'publish-error');
      return false;
    }

    if (selectedPublishType === 'talent') {
      if (!cvFile) {
        setPublishStatus(
          'Please attach your CV in PDF format.',
          'publish-error'
        );

        return false;
      }

      const isPdf =
        cvFile.type === 'application/pdf' ||
        cvFile.name.toLowerCase().endsWith('.pdf');

      if (!isPdf) {
        setPublishStatus(
          'Your CV must be a PDF document.',
          'publish-error'
        );

        return false;
      }

      if (cvFile.size > MAX_CV_SIZE) {

                setPublishStatus('CV must not exceed 10 MB.', 'publish-error');
        return false;
      }
    }

    const title = document.getElementById('jobTitle')?.value.trim();
    const description = document.getElementById('jobDescription')?.value.trim();
    const email = document.getElementById('jobEmail')?.value.trim();

    if (!title || !description || !email) {
      setPublishStatus(
        'Please complete all required fields.',
        'publish-error'
      );

      return false;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setPublishStatus(
        'Please enter a valid contact email.',
        'publish-error'
      );

      return false;
    }

    return true;
  }

  // ====================================================
  // RESET PUBLISH FORM AFTER SUCCESS
  // ====================================================

  function resetJobsPublishForm() {
    publishForm?.reset();

    clearJobVideoPreview(false);
    clearTalentCvPreview(false);

    const fileName = document.getElementById('cvFileName');

    if (fileName) {
      fileName.textContent = 'Choose your CV document';
    }

    selectPublishType('job');

    setPublishStatus('', '');
  }

  // ====================================================
  // PUBLISH JOB OR TALENT PROFILE
  // ====================================================

  publishForm?.addEventListener('submit', async event => {
    event.preventDefault();

    if (!jobsTokenRequired()) return;

    const submitButton = document.getElementById('publishSubmitBtn');

    if (!submitButton || submitButton.disabled) return;

    const videoFile = jobVideoInput?.files?.[0];
    const cvFile = talentCvInput?.files?.[0];

    if (!validatePublishForm(videoFile, cvFile)) {
      return;
    }

    const formData = new FormData();

    formData.append('postType', selectedPublishType);

    formData.append(
      'title',
      document.getElementById('jobTitle')?.value.trim() || ''
    );

    formData.append(
      'description',
      document.getElementById('jobDescription')?.value.trim() || ''
    );

    formData.append(
      'email',
      document.getElementById('jobEmail')?.value.trim() || ''
    );

    const websiteInput = document.getElementById('jobWebsite');
    const websiteValue = websiteInput?.value.trim() || '';
    const website = websiteValue ? normalizeJobWebsite(websiteValue) : '';

    if (selectedPublishType === 'job' && websiteValue && !website) {
      setPublishStatus(
        'Enter a valid company website beginning with http:// or https://.',
        'publish-error'
      );
      return;
    }

    if (selectedPublishType === 'job') {
      formData.append('website', website);
    }

    formData.append(
      'organization',
      document.getElementById('jobOrganization')?.value.trim() || ''
    );

    formData.append(
      'location',
      document.getElementById('jobLocation')?.value.trim() || ''
    );

    formData.append(
      'salary',
      selectedPublishType === 'job'
        ? document.getElementById('jobSalary')?.value.trim() || ''
        : ''
    );

    formData.append(
      'employmentType',
      selectedPublishType === 'job'
        ? document.getElementById('jobEmploymentType')?.value || ''
        : ''
    );

    formData.append(
      'skills',
      document.getElementById('jobSkills')?.value.trim() || ''
    );

    formData.append('video', videoFile);

    if (selectedPublishType === 'talent' && cvFile) {
      formData.append('cv', cvFile);
    }

    submitButton.disabled = true;

    const originalButtonHTML = submitButton.innerHTML;

    submitButton.innerHTML = `
      <span class="jobs-button-spinner"></span>
      Publishing...
    `;

    setPublishStatus('', '');

    try {
      const response = await fetch(JOBS_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${jobsToken()}`,
        },
        body: formData,
      });

      await readJobsResponse(response);

      setPublishStatus('Published successfully!', 'publish-success');

      resetJobsPublishForm();

      window.setTimeout(() => {
        closeJobsPublishModal();

        jobsCurrentType = 'all';

        document.querySelectorAll('.jobs-tab').forEach(tab => {
          tab.classList.toggle(
            'active',
            tab.dataset.type === 'all'
          );
        });

        if (jobsSearchInput) {
          jobsSearchInput.value = '';
        }

        jobsSearchQuery = '';

        clearJobsSearch?.classList.remove('visible');

        // The backend clears its cached ordering after a new post.
        loadJobs(true);

      }, 800);

    } catch (error) {
      console.error('Publish error:', error);

      setPublishStatus(
        error.message || 'Publishing failed. Please try again.',
        'publish-error'
      );

    } finally {
      submitButton.disabled = false;

      submitButton.innerHTML = originalButtonHTML || `
        <i class="bi bi-send-fill"></i>
        <span>
          ${
            selectedPublishType === 'talent'
              ? 'Publish Talent Profile'
              : 'Publish Job'
          }
        </span>
      `;
    }
  });

  // ====================================================
  // CLOSE DETAIL MODAL
  // ====================================================

  document.getElementById('closeDetailBtn')
    ?.addEventListener('click', closeJobDetails);

  document.getElementById('jobDetailModal')
    ?.addEventListener('click', event => {
      if (event.target.id === 'jobDetailModal') {
        closeJobDetails();
      }
    });

  // ====================================================
  // ESCAPE KEY
  // ====================================================

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;

    closeJobDetails();

    if (publishModal?.classList.contains('open')) {
      closeJobsPublishModal();
    }

    const myJobsModal = document.getElementById('myJobsModal');

    if (myJobsModal?.classList.contains('open')) {
      closeMyJobsModal();
    }
  });

  // ====================================================
  // OPEN A SHARED JOB FROM URL
  // ====================================================

  async function openJobFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const jobId = params.get('job');

    if (!jobId) return;

    try {
      const response = await fetch(
        `${JOBS_ENDPOINT}/${encodeURIComponent(jobId)}`,
        {
          method: 'GET',
          headers: jobsAuthHeaders(),
        }
      );

      const post = await readJobsResponse(response);

      if (!post?.id) return;

      const existingIndex = jobsCurrentPosts.findIndex(
        item => String(item.id) === String(post.id)
      );

      if (existingIndex === -1) {
        jobsCurrentPosts.unshift(post);
      } else {
        jobsCurrentPosts[existingIndex] = post;
      }

      openJobDetails(post);

    } catch (error) {
      console.error('Could not open shared job:', error);
    }
  }

  // ====================================================
  // INITIALIZE
  // ====================================================

  function initializeJobs() {
    if (!jobsFeed) {
      console.error('Vindarr Jobs: #jobsFeed was not found.');
      return;
    }

    removeJobsProgressIndicator();
    injectJobsManagementStyles();
    ensureJobWebsiteField();
    setupJobsHeaderActions();

    setupJobsInfiniteScroll();

    selectPublishType('job');

    loadJobs(true);

    openJobFromUrl();
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      initializeJobs,
      { once: true }
    );
  } else {
    initializeJobs();
  }

  // ====================================================
  // PUBLIC FUNCTIONS
  // Keep available for existing page integrations.
  // ====================================================

  window.loadJobs = loadJobs;
  window.openJobsPublishModal = openJobsPublishModal;
  window.closeJobsPublishModal = closeJobsPublishModal;
  window.viewTalentCV = viewTalentCV;
  window.contactJobPoster = contactJobPoster;
  window.openJobDetails = openJobDetails;
  window.closeJobDetails = closeJobDetails;
  window.openMyJobsModal = openMyJobsModal;
  window.closeMyJobsModal = closeMyJobsModal;
  window.loadMyJobsPosts = loadMyJobsPosts;

})();