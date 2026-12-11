// =============================================
// VINDARR JOBS
// Video-first job and talent marketplace
// Corrected frontend for the Vindarr Jobs API
// =============================================

(() => {
  'use strict';

  const JOBS_API_BASE = (
    typeof API_BASE_URL !== 'undefined'
      ? API_BASE_URL
      : 'https://vindarr-backend.onrender.com'
  ).replace(/\/+$/, '');

  const JOBS_ENDPOINT = `${JOBS_API_BASE}/jobs`;
  const JOBS_PAGE_SIZE = 8;
  const MAX_VIDEO_SIZE = 100 * 1024 * 1024;
  const MAX_CV_SIZE = 10 * 1024 * 1024;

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

  const jobsFeed = document.getElementById('jobsFeed');
  const jobsMessage = document.getElementById('jobsMessage');
  const jobsLoadTrigger = document.getElementById('jobsLoadTrigger');

  const publishModal = document.getElementById('jobsPublishModal');
  const publishForm = document.getElementById('jobsPublishForm');

  const jobsSearchInput = document.getElementById('jobsSearch');
  const clearJobsSearch = document.getElementById('clearJobsSearch');

  const jobVideoInput = document.getElementById('jobVideo');
  const jobVideoPreview = document.getElementById('jobVideoPreview');
  const removeVideoBtn = document.getElementById('removeVideoBtn');
  const talentCvInput = document.getElementById('talentCv');

  const savedJobsKey = 'vindarrSavedJobs';

  // =============================================
  // HELPERS
  // =============================================

  function jobsToken() {
    return localStorage.getItem('token');
  }

  function jobsAuthHeaders() {
    const token = jobsToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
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

  function safeJobsUrl(value, allowRelative = false) {
    const raw = String(value || '').trim();
    if (!raw) return '';

    try {
      const parsed = new URL(raw, window.location.origin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        if (allowRelative || /^https?:\/\//i.test(raw)) return parsed.href;
      }
    } catch (_) {
      return '';
    }

    return '';
  }

  function getSavedJobs() {
    try {
      const saved = JSON.parse(localStorage.getItem(savedJobsKey) || '[]');
      return Array.isArray(saved) ? saved.map(String) : [];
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
    return getJobPostType(post) === 'talent' ? 'Talent' : 'Hiring';
  }

  function getJobEmailSubject(post) {
    return getJobPostType(post) === 'talent'
      ? `Professional opportunity: ${post.title || 'Your profile'}`
      : `Application: ${post.title || 'Job opportunity'}`;
  }

  function getJobSkills(post) {
    if (Array.isArray(post?.skills)) {
      return post.skills.map(item => String(item).trim()).filter(Boolean);
    }

    return String(post?.skills || '')
      .split(/[,;·|]/)
      .map(item => item.trim())
      .filter(Boolean);
  }

  function showJobsLogin() {
    window.location.href = 'login.html';
  }

  function getPostById(id) {
    return jobsCurrentPosts.find(post => String(post.id) === String(id));
  }

  function showJobsEmptyState(title, message, icon = 'bi-briefcase') {
    if (!jobsFeed) return;
    jobsFeed.innerHTML = `
      <div class="jobs-empty">
        <i class="bi ${icon}"></i>
        <h3>${escapeJobsHTML(title)}</h3>
        <p>${escapeJobsHTML(message)}</p>
        <button type="button" data-jobs-action="publish">
          <i class="bi bi-plus-lg"></i> Create a post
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
      throw new Error(message || `Request failed (${response.status}).`);
    }

    return result;
  }

  // =============================================
  // LOAD FEED AND SEARCH
  // =============================================

  async function loadJobs(reset = false) {
    if (!jobsFeed) return;
    if (jobsLoading && !reset) return;
    if (!jobsHasMore && !reset) return;

    if (reset) {
      if (jobsAbortController) jobsAbortController.abort();
      jobsRequestId += 1;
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
        '<div class="jobs-more-loading"><span class="jobs-spinner"></span></div>'
      );
    }

    try {
      let requestUrl;

      if (jobsSearchQuery) {
        // The backend search endpoint returns a plain array and is capped at 30.
        const params = new URLSearchParams({
          q: jobsSearchQuery,
          type: jobsCurrentType
        });
        requestUrl = `${JOBS_ENDPOINT}/search?${params.toString()}`;
      } else {
        const params = new URLSearchParams({
          page: String(jobsPage),
          limit: String(JOBS_PAGE_SIZE),
          type: jobsCurrentType
        });
        requestUrl = `${JOBS_ENDPOINT}?${params.toString()}`;
      }

      const response = await fetch(requestUrl, {
        method: 'GET',
        headers: jobsAuthHeaders(),
        signal: jobsAbortController.signal
      });

      const result = await readJobsResponse(response);

      // Ignore stale results if a newer search/filter request has started.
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

      if (jobsPage === 1) jobsFeed.innerHTML = '';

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

      if (!jobsSearchQuery) jobsPage += 1;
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
        const retry = jobsFeed.querySelector('[data-jobs-action="retry"]');
        if (retry) retry.dataset.jobsAction = 'retry';
        else {
          const button = jobsFeed.querySelector('.jobs-empty button');
          if (button) {
            button.dataset.jobsAction = 'retry';
            button.textContent = 'Try again';
          }
        }
      } else {
        setJobsMessage('Could not load more posts. Please try again.', 'error');
      }
    } finally {
      if (requestId === jobsRequestId) {
        jobsLoading = false;
        jobsFeed.querySelectorAll('.jobs-more-loading').forEach(el => el.remove());
        setupJobsVideoObserver();
        setupJobsInfiniteScroll();
      }
    }
  }

    // =============================================
  // POST DETAILS
  // =============================================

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

        ${post.organization
          ? `<p class="job-detail-company">${escapeJobsHTML(post.organization)}</p>`
          : ''}

        <div class="job-detail-author">
          <img src="${escapeJobsHTML(getJobAvatar(post))}" alt=""
            onerror="this.onerror=null;this.src='https://i.pravatar.cc/150'">
          <div>
            <strong>${escapeJobsHTML(getJobAuthor(post))}</strong>
            <small>${escapeJobsHTML(formatJobsDate(post.createdAt))}</small>
          </div>
        </div>

        <div class="job-detail-meta">
          ${post.location
            ? `<span><i class="bi bi-geo-alt"></i> ${escapeJobsHTML(post.location)}</span>`
            : ''}
          ${post.employmentType
            ? `<span><i class="bi bi-clock"></i> ${escapeJobsHTML(post.employmentType)}</span>`
            : ''}
          ${post.salary
            ? `<span><i class="bi bi-cash"></i> ${escapeJobsHTML(post.salary)}</span>`
            : ''}
        </div>

        <h3>Description</h3>
        <p class="job-detail-description">${escapeJobsHTML(post.description || '')}</p>

        ${skills ? `<h3>Skills</h3><p>${escapeJobsHTML(skills)}</p>` : ''}

        <div class="job-detail-buttons">
          ${isTalent ? `
            <button type="button" data-detail-action="cv">
              <i class="bi bi-file-earmark-pdf"></i> View CV
            </button>
            <button type="button" data-detail-action="connect">
              <i class="bi bi-envelope"></i> Connect
            </button>
          ` : `
            <button type="button" class="job-detail-apply" data-detail-action="apply">
              <i class="bi bi-send-fill"></i> Apply for this job
            </button>
          `}
        </div>
      </div>
    `;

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

  // =============================================
  // FEED EVENT DELEGATION
  // =============================================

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
    } else if (action === 'save') {
      toggleSaveJob(post.id, actionButton);
    } else if (action === 'share') {
      await shareJobPost(post);
    } else if (action === 'apply' || action === 'connect') {
      contactJobPoster(post);
    } else if (action === 'cv') {
      viewTalentCV(post);
    } else if (action === 'details') {
      openJobDetails(post);
    }
  });

  jobsFeed?.addEventListener('click', event => {
    const action = event.target.closest('[data-jobs-action]')?.dataset.jobsAction;
    if (action === 'publish') openJobsPublishModal();
    if (action === 'retry') loadJobs(true);
  });

  // Actions inside the details modal. No post data is injected into inline onclick.
  document.getElementById('jobDetailContent')?.addEventListener('click', event => {
    const button = event.target.closest('[data-detail-action]');
    if (!button || !activeJobDetailPost) return;

    const action = button.dataset.detailAction;
    if (action === 'cv') viewTalentCV(activeJobDetailPost);
    if (action === 'connect' || action === 'apply') {
      contactJobPoster(activeJobDetailPost);
    }
  });

  // =============================================
  // FILTER TABS
  // =============================================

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

  // =============================================
  // SEARCH
  // =============================================

  jobsSearchInput?.addEventListener('input', () => {
    clearTimeout(jobsSearchTimer);
    jobsSearchQuery = jobsSearchInput.value.trim();

    jobsSearchTimer = setTimeout(() => loadJobs(true), 450);

    if (clearJobsSearch) {
      clearJobsSearch.classList.toggle('visible', Boolean(jobsSearchInput.value));
    }
  });

  clearJobsSearch?.addEventListener('click', () => {
    clearTimeout(jobsSearchTimer);
    if (jobsSearchInput) jobsSearchInput.value = '';
    jobsSearchQuery = '';
    clearJobsSearch.classList.remove('visible');
    loadJobs(true);
  });

  // =============================================
  // INFINITE SCROLL
  // =============================================

  function setupJobsInfiniteScroll() {
    if (!jobsLoadTrigger || !('IntersectionObserver' in window)) return;

    if (jobsObserver) jobsObserver.disconnect();

    jobsObserver = new IntersectionObserver(entries => {
      if (
        entries[0]?.isIntersecting &&
        jobsHasMore &&
        !jobsLoading &&
        !jobsSearchQuery
      ) {
        loadJobs(false);
      }
    }, { rootMargin: '700px' });

    jobsObserver.observe(jobsLoadTrigger);
  }

  // =============================================
  // PUBLISH MODAL
  // =============================================

  function openJobsPublishModal() {
    if (!jobsToken()) {
      showJobsLogin();
      return;
    }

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

  // =============================================
  // POST TYPE SWITCHING
  // =============================================

  function selectPublishType(type) {
    selectedPublishType = type === 'talent' ? 'talent' : 'job';

    const postTypeInput = document.getElementById('publishPostType');
    if (postTypeInput) postTypeInput.value = selectedPublishType;

    document.querySelectorAll('.publish-type-option').forEach(option => {
      option.classList.toggle(
        'active',
        option.dataset.postType === selectedPublishType
      );
    });

    const isTalent = selectedPublishType === 'talent';

    document.getElementById('cvField')
      ?.classList.toggle('hidden', !isTalent);

    if (talentCvInput) talentCvInput.required = isTalent;

    document.getElementById('salaryField')
      ?.classList.toggle('hidden', isTalent);

    document.getElementById('employmentField')
      ?.classList.toggle('hidden', isTalent);

    const organizationLabel = document.getElementById('organizationLabel');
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

    const submitLabel = document.querySelector('#publishSubmitBtn span');
    if (submitLabel) {
      submitLabel.textContent = isTalent
        ? 'Publish Talent Profile'
        : 'Publish Job';
    }
  }

  document.querySelectorAll('.publish-type-option').forEach(option => {
    option.addEventListener('click', () => {
      selectPublishType(option.dataset.postType);
    });
  });

    // =============================================
  // PUBLISH POST
  // =============================================

  publishForm?.addEventListener('submit', async event => {
    event.preventDefault();

    if (!jobsToken()) {
      showJobsLogin();
      return;
    }

    const status = document.getElementById('publishStatus');
    const submitButton = document.getElementById('publishSubmitBtn');
    if (!status || !submitButton) return;

    const videoFile = jobVideoInput?.files?.[0];
    const cvFile = talentCvInput?.files?.[0];

    if (!videoFile) {
      status.textContent = 'Please upload a video.';
      status.className = 'publish-error';
      return;
    }

    if (videoFile.size > MAX_VIDEO_SIZE) {
      status.textContent = 'Video must not exceed 100 MB.';
      status.className = 'publish-error';
      return;
    }

    if (selectedPublishType === 'talent' && !cvFile) {
      status.textContent = 'Please attach your CV in PDF format.';
      status.className = 'publish-error';
      return;
    }

    if (selectedPublishType === 'talent' && cvFile.size > MAX_CV_SIZE) {
      status.textContent = 'CV must not exceed 10 MB.';
      status.className = 'publish-error';
      return;
    }

    const formData = new FormData();
    formData.append('postType', selectedPublishType);
    formData.append('title', document.getElementById('jobTitle')?.value.trim() || '');
    formData.append('description', document.getElementById('jobDescription')?.value.trim() || '');
    formData.append('email', document.getElementById('jobEmail')?.value.trim() || '');
    formData.append('organization', document.getElementById('jobOrganization')?.value.trim() || '');
    formData.append('location', document.getElementById('jobLocation')?.value.trim() || '');
    formData.append(
      'salary',
      selectedPublishType === 'job'
        ? (document.getElementById('jobSalary')?.value.trim() || '')
        : ''
    );
    formData.append(
      'employmentType',
      selectedPublishType === 'job'
        ? (document.getElementById('jobEmploymentType')?.value || '')
        : ''
    );
    formData.append('skills', document.getElementById('jobSkills')?.value.trim() || '');
    formData.append('video', videoFile);

    if (selectedPublishType === 'talent' && cvFile) {
      formData.append('cv', cvFile);
    }

    submitButton.disabled = true;
    const originalButtonHTML = submitButton.innerHTML;
    submitButton.innerHTML = '<span class="jobs-button-spinner"></span> Publishing...';
    status.textContent = '';
    status.className = '';

    try {
      const response = await fetch(JOBS_ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jobsToken()}` },
        body: formData
      });

      await readJobsResponse(response);

      status.textContent = 'Published successfully!';
      status.className = 'publish-success';
      publishForm.reset();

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

      removeVideoBtn?.classList.add('hidden');

      const cvFileName = document.getElementById('cvFileName');
      if (cvFileName) cvFileName.textContent = 'Choose your CV document';

      selectPublishType('job');

      window.setTimeout(() => {
        closeJobsPublishModal();

        // Reset to All so the newly published post is visible.
        jobsCurrentType = 'all';
        document.querySelectorAll('.jobs-tab').forEach(tab => {
          tab.classList.toggle('active', tab.dataset.type === 'all');
        });

        if (jobsSearchInput) jobsSearchInput.value = '';
        jobsSearchQuery = '';
        clearJobsSearch?.classList.remove('visible');

        loadJobs(true);
        status.textContent = '';
        status.className = '';
      }, 800);
    } catch (error) {
      console.error('Publish error:', error);
      status.textContent = error.message || 'Publishing failed.';
      status.className = 'publish-error';
    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = originalButtonHTML || `
        <i class="bi bi-send-fill"></i>
        <span>${selectedPublishType === 'talent' ? 'Publish Talent Profile' : 'Publish Job'}</span>
      `;
    }
  });

  // =============================================
  // CLOSE DETAIL MODAL
  // =============================================

  document.getElementById('closeDetailBtn')
    ?.addEventListener('click', closeJobDetails);

  document.getElementById('jobDetailModal')
    ?.addEventListener('click', event => {
      if (event.target.id === 'jobDetailModal') closeJobDetails();
    });

  // =============================================
  // ESCAPE KEY
  // =============================================

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    closeJobDetails();
    if (publishModal?.classList.contains('open')) closeJobsPublishModal();
  });

  // =============================================
  // OPEN A POST FROM URL
  // =============================================

  async function openJobFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const jobId = params.get('job');
    if (!jobId || !/^\d+$/.test(jobId)) return;

    try {
      const response = await fetch(`${JOBS_ENDPOINT}/${encodeURIComponent(jobId)}`);
      const post = await readJobsResponse(response);

      if (!jobsCurrentPosts.some(item => String(item.id) === String(post.id))) {
        jobsCurrentPosts.unshift(post);
      }

      openJobDetails(post);
    } catch (error) {
      console.error('Could not open shared job:', error);
    }
  }

  // =============================================
  // INITIALIZE
  // =============================================

  function initializeJobs() {
    setupJobsInfiniteScroll();
    selectPublishType('job');
    loadJobs(true);
    openJobFromUrl();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeJobs, { once: true });
  } else {
    initializeJobs();
  }

  // Keep these public functions available for existing page integrations.
  window.loadJobs = loadJobs;
  window.openJobsPublishModal = openJobsPublishModal;
  window.closeJobsPublishModal = closeJobsPublishModal;
  window.viewTalentCV = viewTalentCV;
  window.contactJobPoster = contactJobPoster;
  window.openJobDetails = openJobDetails;
  window.closeJobDetails = closeJobDetails;
})();

  // =============================================
  // VIDEO PREVIEW
  // =============================================

  jobVideoInput?.addEventListener('change', () => {
    const file = jobVideoInput.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      alert('Please select a valid video file.');
      jobVideoInput.value = '';
      return;
    }

    if (file.size > MAX_VIDEO_SIZE) {
      alert('Video must not exceed 100 MB.');
      jobVideoInput.value = '';
      return;
    }

    if (jobVideoPreviewUrl) URL.revokeObjectURL(jobVideoPreviewUrl);

    jobVideoPreviewUrl = URL.createObjectURL(file);

    if (jobVideoPreview) {
      jobVideoPreview.src = jobVideoPreviewUrl;
      jobVideoPreview.classList.remove('hidden');
    }
    removeVideoBtn?.classList.remove('hidden');
  });

  removeVideoBtn?.addEventListener('click', () => {
    if (jobVideoInput) jobVideoInput.value = '';

    if (jobVideoPreview) {
      jobVideoPreview.pause();
      jobVideoPreview.removeAttribute('src');
      jobVideoPreview.load();
      jobVideoPreview.classList.add('hidden');
    }

    removeVideoBtn.classList.add('hidden');

    if (jobVideoPreviewUrl) {
      URL.revokeObjectURL(jobVideoPreviewUrl);
      jobVideoPreviewUrl = null;
    }
  });

  // =============================================
  // CV UPLOAD
  // =============================================

  talentCvInput?.addEventListener('change', () => {
    const file = talentCvInput.files?.[0];
    const fileName = document.getElementById('cvFileName');

    if (!file) {
      if (fileName) fileName.textContent = 'Choose your CV document';
      return;
    }

    const isPdf = file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf');

    if (!isPdf) {
      alert('Your CV must be a PDF document.');
      talentCvInput.value = '';
      if (fileName) fileName.textContent = 'Choose your CV document';
      return;
    }

    if (file.size > MAX_CV_SIZE) {
      alert('CV must not exceed 10 MB.');
      talentCvInput.value = '';
      if (fileName) fileName.textContent = 'Choose your CV document';
      return;
    }

    if (fileName) fileName.textContent = file.name;
  });