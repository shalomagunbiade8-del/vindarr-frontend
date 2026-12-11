// ======================================================
// VINDARR JOBS
// Full-screen video-first Jobs and Talent marketplace
// Compatible with jobs.html and jobs.css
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
  // GENERAL HELPERS
  // ====================================================

  function jobsToken() {
    return localStorage.getItem('token');
  }

  function jobsAuthHeaders() {
    const token = jobsToken();

    return token
      ? { Authorization: `Bearer ${token}` }
      : {};
  }

  function escapeJobsHTML(value = '') {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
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
      year: 'numeric'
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
    return post?.username ||
      post?.author ||
      'Vindarr Member';
  }

  function getJobAvatar(post) {
    return safeJobsUrl(post?.avatar) ||
      'https://i.pravatar.cc/150';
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
  // SEARCH VISIBILITY
  // ====================================================

  /*
    The supplied CSS initially hides the search field until
    it receives focus. This button gives users a way to open it.
    It is added dynamically, so jobs.html does not need editing.
  */

  function setupJobsSearchToggle() {
    const header = document.querySelector('.jobs-header');

    if (!header || !jobsSearchInput) return;

    if (document.getElementById('jobsSearchToggle')) return;

    const searchButton = document.createElement('button');

    searchButton.type = 'button';
    searchButton.id = 'jobsSearchToggle';
    searchButton.className = 'publish-icon jobs-search-toggle';
    searchButton.innerHTML = '<i class="bi bi-search"></i>';
    searchButton.setAttribute('aria-label', 'Search jobs');
    searchButton.title = 'Search jobs';

    const publishButton = document.getElementById('openPublishBtn');

    if (publishButton) {
      header.insertBefore(searchButton, publishButton);
    } else {
      header.appendChild(searchButton);
    }

    const searchWrap = jobsSearchInput.closest('.jobs-search-wrap');

    searchButton.addEventListener('click', () => {
      if (!searchWrap) return;

      const isOpen = searchWrap.dataset.open === 'true';

      if (isOpen) {
        searchWrap.dataset.open = 'false';
        searchWrap.style.opacity = '0';
        searchWrap.style.visibility = 'hidden';
        searchWrap.style.pointerEvents = 'none';
      } else {
        searchWrap.dataset.open = 'true';
        searchWrap.style.opacity = '1';
        searchWrap.style.visibility = 'visible';
        searchWrap.style.pointerEvents = 'auto';

        jobsSearchInput.focus();
      }
    });

    jobsSearchInput.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (searchWrap) {
          searchWrap.dataset.open = 'false';
          searchWrap.style.opacity = '0';
          searchWrap.style.visibility = 'hidden';
          searchWrap.style.pointerEvents = 'none';
        }

        jobsSearchInput.blur();
      }
    });
  }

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
        /*
          Backend search returns a plain array.
          It does not use the paginated response format.
        */

        const params = new URLSearchParams({
          q: jobsSearchQuery,
          type: jobsCurrentType
        });

        requestUrl =
          `${JOBS_ENDPOINT}/search?${params.toString()}`;
      } else {
        const params = new URLSearchParams({
          page: String(jobsPage),
          limit: String(JOBS_PAGE_SIZE),
          type: jobsCurrentType
        });

        requestUrl =
          `${JOBS_ENDPOINT}?${params.toString()}`;
      }

      const response = await fetch(requestUrl, {
        method: 'GET',
        headers: jobsAuthHeaders(),
        signal: controller.signal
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
          'Please check your connection and try again.',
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

      const title = escapeJobsHTML(
        post.title || 'Untitled'
      );

      const description = escapeJobsHTML(
        post.description || ''
      );

      const organization = escapeJobsHTML(
        post.organization || ''
      );

      const location = escapeJobsHTML(
        post.location || ''
      );

      const salary = escapeJobsHTML(
        post.salary || ''
      );

      const employmentType = escapeJobsHTML(
        post.employmentType || ''
      );

      const username = escapeJobsHTML(
        getJobAuthor(post)
      );

      const avatar = escapeJobsHTML(
        getJobAvatar(post)
      );

      const videoUrl = escapeJobsHTML(
        safeJobsUrl(post.videoUrl)
      );

      const saved = isJobSaved(id);

      const metaParts = [
        location,
        employmentType,
        salary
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

          <!-- TOP CONTROLS -->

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

          <!-- RIGHT ACTION RAIL -->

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
                aria-label="${
                  saved ? 'Remove saved post' : 'Save post'
                }"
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

          <!-- BOTTOM CONTENT -->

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
                  ? `
                    <p class="job-organization">
                      ${organization}
                    </p>
                  `
                  : ''
              }

              <p class="job-description-text">
                ${description}
              </p>

              ${
                metaParts.length
                  ? `
                    <div class="job-meta-line">
                      ${metaParts.map(item => `
                        <span>${item}</span>
                      `).join('<b>·</b>')}
                    </div>
                  `
                  : ''
              }

              ${
                tags
                  ? `
                    <div class="job-skills-tags">
                      ${tags}
                    </div>
                  `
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

            <!-- PRIMARY ACTION -->

            <div class="job-primary-cta">

              ${
                isTalent
                  ? `
                    <button
                      type="button"
                      data-action="cv"
                    >
                      <i class="bi bi-file-earmark-pdf-fill"></i>
                      View CV Document
                    </button>
                  `
                  : `
                    <button
                      type="button"
                      data-action="apply"
                    >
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
      threshold: [0, 0.3, 0.65, 1]
    });

    videos.forEach(video => {
      /*
        Keep autoplay muted initially.
        The user can unmute using the sound button.
      */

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

    video.dataset.soundEnabled = video.muted
      ? 'false'
      : 'true';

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

    button.title = video.muted
      ? 'Unmute video'
      : 'Mute video';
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

    localStorage.setItem(
      SAVED_JOBS_KEY,
      JSON.stringify(saved)
    );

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
      url: url.href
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
    const cvUrl = safeJobsUrl(post?.cvUrl);

    if (!cvUrl) {
      alert(
        'No valid CV document has been attached to this talent profile.'
      );
      return;
    }

    window.open(
      cvUrl,
      '_blank',
      'noopener,noreferrer'
    );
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

        <h2>
          ${escapeJobsHTML(post.title || '')}
        </h2>

        ${
          post.organization
            ? `
              <p class="job-detail-company">
                ${escapeJobsHTML(post.organization)}
              </p>
            `
            : ''
        }

        <div class="job-detail-author">

          <img
            src="${escapeJobsHTML(getJobAvatar(post))}"
            alt=""
            data-detail-avatar
          >

          <div>
            <strong>
              ${escapeJobsHTML(getJobAuthor(post))}
            </strong>

            <small>
              ${escapeJobsHTML(formatJobsDate(post.createdAt))}
            </small>
          </div>

        </div>

        <div class="job-detail-meta">

          ${
            post.location
              ? `
                <span>
                  <i class="bi bi-geo-alt"></i>
                  ${escapeJobsHTML(post.location)}
                </span>
              `
              : ''
          }

          ${
            post.employmentType
              ? `
                <span>
                  <i class="bi bi-clock"></i>
                  ${escapeJobsHTML(post.employmentType)}
                </span>
              `
              : ''
          }

          ${
            post.salary
              ? `
                <span>
                  <i class="bi bi-cash"></i>
                  ${escapeJobsHTML(post.salary)}
                </span>
              `
              : ''
          }

        </div>

        <h3>Description</h3>

        <p class="job-detail-description">
          ${escapeJobsHTML(post.description || '')}
        </p>

        ${
          skills
            ? `
              <h3>Skills</h3>
              <p>${escapeJobsHTML(skills)}</p>
            `
            : ''
        }

        <div class="job-detail-buttons">

          ${
            isTalent
              ? `
                <button
                  type="button"
                  data-detail-action="cv"
                >
                  <i class="bi bi-file-earmark-pdf"></i>
                  View CV
                </button>

                <button
                  type="button"
                  data-detail-action="connect"
                >
                  <i class="bi bi-envelope"></i>
                  Connect
                </button>
              `
              : `
                <button
                  type="button"
                  class="job-detail-apply"
                  data-detail-action="apply"
                >
                  <i class="bi bi-send-fill"></i>
                  Apply for this job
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
      rootMargin: '700px'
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
    selectedPublishType = type === 'talent'
      ? 'talent'
      : 'job';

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
      setPublishStatus(
        'Please upload a video.',
        'publish-error'
      );

      return false;
    }

    if (!videoFile.type.startsWith('video/')) {
      setPublishStatus(
        'Please select a valid video file.',
        'publish-error'
      );

      return false;
    }

    if (videoFile.size > MAX_VIDEO_SIZE) {
      setPublishStatus(
        'Video must not exceed 100 MB.',
        'publish-error'
      );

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
        setPublishStatus(
          'CV must not exceed 10 MB.',
          'publish-error'
        );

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
          Authorization: `Bearer ${jobsToken()}`
        },
        body: formData
      });

      await readJobsResponse(response);

      setPublishStatus(
        'Published successfully!',
        'publish-success'
      );

      resetJobsPublishForm();

      window.setTimeout(() => {
        closeJobsPublishModal();

        // Newly published posts should be visible in All.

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
          headers: jobsAuthHeaders()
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

    setupJobsSearchToggle();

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
  // Keep these available for existing page integrations.
  // ====================================================

  window.loadJobs = loadJobs;

  window.openJobsPublishModal = openJobsPublishModal;

  window.closeJobsPublishModal = closeJobsPublishModal;

  window.viewTalentCV = viewTalentCV;

  window.contactJobPoster = contactJobPoster;

  window.openJobDetails = openJobDetails;

  window.closeJobDetails = closeJobDetails;

})();