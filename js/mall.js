(() => {
  'use strict';

  const API = (
    window.API_BASE_URL ||
    'https://vindarr-backend.onrender.com'
  ).replace(/\/$/, '');

  const $ = id => document.getElementById(id);

  const token = () => localStorage.getItem('token') || '';

  const grid = $('mallGrid');
  const modal = $('postModal');
  const detailModal = $('detailModal');

  let page = 1;
  let hasMore = true;
  let loading = false;
  let activeCategory = 'all';
  let previewUrl = null;
  let currentItems = [];
  let currentUserId = null;
  let activeDetailId = null;


  // =====================================
  // HELPERS
  // =====================================

  const esc = value =>
    String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[char]));

  const getId = value => {
    const id = Number(value);
    return Number.isFinite(id) ? id : null;
  };

  const formatDate = value => {
    if (!value) return '';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return '';

    return date.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  const isOwner = item => {
    const creatorId = getId(item?.creator?.id);
    return currentUserId !== null &&
      creatorId !== null &&
      creatorId === currentUserId;
  };

  function findItem(id) {
    return currentItems.find(
      item => Number(item.id) === Number(id)
    );
  }

  function closeAllMenus(except = null) {
    document.querySelectorAll('.listing-menu.open').forEach(menu => {
      if (menu !== except) {
        menu.classList.remove('open');
      }
    });
  }


  // =====================================
  // CURRENT USER
  // =====================================

  async function loadCurrentUser() {
    if (!token()) return;

    try {
      const response = await fetch(`${API}/users/me`, {
        headers: {
          Authorization: `Bearer ${token()}`
        }
      });

      if (!response.ok) return;

      const user = await response.json();

      currentUserId = getId(user?.id);

    } catch (error) {
      console.warn('Could not load current user.', error);
    }
  }


  // =====================================
  // POST MODAL
  // =====================================

  function openPost() {
    if (!token()) {
      location.href = 'login.html';
      return;
    }

    closeAllMenus();

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  }

  function closePost() {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');

    if (!detailModal.classList.contains('open')) {
      document.body.classList.remove('modal-open');
    }
  }

  $('mallPostButton')?.addEventListener('click', openPost);
  $('bottomPostButton')?.addEventListener('click', openPost);
  $('closePostModal')?.addEventListener('click', closePost);

  modal.addEventListener('click', event => {
    if (event.target === modal) closePost();
  });


  // =====================================
  // DETAIL PAGE
  // =====================================

  function openDetail(id) {
    const item = findItem(id);
    if (!item) return;

    activeDetailId = Number(id);

    const email = item.contactEmail
      ? `
        <a
          class="detail-primary-action"
          href="mailto:${encodeURIComponent(item.contactEmail)}?subject=${encodeURIComponent('Enquiry about: ' + item.title)}"
        >
          <span>✉</span>
          Send an enquiry
        </a>
      `
      : `
        <div class="no-contact-note">
          <span>✉</span>
          This poster has not added a public contact email.
        </div>
      `;

    const externalLink = item.externalLink
      ? `
        <a
          class="detail-secondary-action"
          href="${esc(item.externalLink)}"
          target="_blank"
          rel="noopener noreferrer"
        >
          Visit website <span>↗</span>
        </a>
      `
      : '';

    const creator = item.creator || {};
    const creatorName = creator.username || 'Vindarr member';

    $('detailContent').innerHTML = `
      <div class="detail-layout">

        <div class="detail-visual">
          <div class="detail-video-frame">
            <video
              class="detail-video"
              src="${esc(item.videoUrl)}"
              controls
              playsinline
              preload="metadata"
            ></video>

            <span class="detail-video-label">VINDARR MALL</span>
          </div>

          <div class="detail-visual-caption">
            <span>DISCOVERED ON VINDARR</span>
            <span>${esc(formatDate(item.createdAt))}</span>
          </div>
        </div>


        <div class="detail-information">

          <div class="detail-category-row">
            <span class="detail-category">
              ${esc(item.category)}
            </span>

            <span class="detail-location">
              <span>⌖</span>
              ${esc(item.location || 'Location not specified')}
            </span>
          </div>

          <h1>${esc(item.title)}</h1>

          <div class="detail-poster">
            <div class="poster-avatar">
              ${
                creator.avatar
                  ? `<img src="${esc(creator.avatar)}" alt="">`
                  : `<span>${esc(creatorName.charAt(0).toUpperCase())}</span>`
              }
            </div>

            <div>
              <strong>${esc(creatorName)}</strong>
              <small>Posted on ${esc(formatDate(item.createdAt))}</small>
            </div>
          </div>

          <div class="detail-divider"></div>

          <div class="detail-description-heading">
            <span>ABOUT THIS LISTING</span>
          </div>

          <p class="detail-description">
            ${esc(item.description).replace(/\n/g, '<br>')}
          </p>

          <div class="detail-contact-panel">
            <div>
              <span class="contact-panel-eyebrow">INTERESTED?</span>
              <h3>Take the next step.</h3>
              <p>Connect with the person behind this listing.</p>
            </div>

            ${email}
            ${externalLink}
          </div>

          <div class="detail-bottom-note">
            <span>VINDARR</span>
            <span>Discover. Connect. Make it happen.</span>
          </div>

        </div>
      </div>
    `;

    $('detailShareTop').onclick = () => shareListing(id);

    detailModal.classList.add('open');
    detailModal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');

    closeAllMenus();

    const detailVideo = $('detailContent').querySelector('video');

    if (detailVideo) {
      detailVideo.muted = false;
    }
  }

  function closeDetail() {
    const video = $('detailContent').querySelector('video');

    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }

    detailModal.classList.remove('open');
    detailModal.setAttribute('aria-hidden', 'true');

    activeDetailId = null;

    if (!modal.classList.contains('open')) {
      document.body.classList.remove('modal-open');
    }
  }

  $('closeDetail').addEventListener('click', closeDetail);

  detailModal.addEventListener('click', event => {
    if (event.target === detailModal) {
      closeDetail();
    }
  });


  // =====================================
  // CARD HTML
  // =====================================

  function buildCard(item) {
    const id = Number(item.id);
    const creator = item.creator || {};
    const creatorName = creator.username || 'Vindarr member';

    const categoryLabel = String(item.category || 'other')
      .replace(/[-_]/g, ' ');

    const deleteOption = isOwner(item)
      ? `
        <button
          class="menu-option delete-option"
          type="button"
          data-delete="${id}"
        >
          <span>⌫</span>
          Delete listing
        </button>
      `
      : '';

    const mailOption = item.contactEmail
      ? `
        <a
          class="menu-option"
          href="mailto:${encodeURIComponent(item.contactEmail)}?subject=${encodeURIComponent('Enquiry about: ' + item.title)}"
        >
          <span>✉</span>
          Send mail
        </a>
      `
      : `
        <button
          class="menu-option unavailable-option"
          type="button"
          disabled
          title="No public email provided"
        >
          <span>✉</span>
          No public email
        </button>
      `;

    return `
      <article class="mall-card" data-id="${id}">

        <div class="mall-media">
          <video
            src="${esc(item.videoUrl)}"
            muted
            playsinline
            preload="metadata"
            data-video="${id}"
          ></video>

          <span class="video-label">VIDEO</span>

          <button
            class="card-play-button"
            type="button"
            data-play="${id}"
            aria-label="Play listing video"
          >
            <span>▶</span>
          </button>

          <button
            class="sound-toggle"
            type="button"
            data-sound="${id}"
            aria-label="Unmute video"
          >♪</button>
        </div>

        <div class="mall-card-body">

          <div class="card-creator-row">
            <div class="creator-avatar">
              ${
                creator.avatar
                  ? `<img src="${esc(creator.avatar)}" alt="">`
                  : `<span>${esc(creatorName.charAt(0).toUpperCase())}</span>`
              }
            </div>

            <span class="creator-name">
              ${esc(creatorName)}
            </span>

            <div class="listing-menu">
              <button
                class="three-dot-button"
                type="button"
                data-menu-toggle="${id}"
                aria-label="Listing options"
                aria-expanded="false"
              >•••</button>

              <div class="listing-menu-popover">
                ${mailOption}

                <button
                  class="menu-option"
                  type="button"
                  data-share="${id}"
                >
                  <span>↗</span>
                  Share
                </button>

                <button
                  class="menu-option"
                  type="button"
                  data-open="${id}"
                >
                  <span>◉</span>
                  View listing
                </button>

                ${deleteOption}
              </div>
            </div>
          </div>

          <button
            class="card-title-button"
            type="button"
            data-open="${id}"
          >
            ${esc(item.title)}
          </button>

          <div class="card-bottom-row">
            <span class="category-pill category-${esc(item.category)}">
              ${esc(categoryLabel)}
            </span>

            ${
              item.location
                ? `<span class="card-location">${esc(item.location)}</span>`
                : ''
            }
          </div>

        </div>
      </article>
    `;
  }


  // =====================================
  // LOAD LISTINGS
  // =====================================

  async function loadListings(reset = false) {
    if (loading || (!hasMore && !reset)) return;

    loading = true;

    if (reset) {
      page = 1;
      hasMore = true;
      currentItems = [];

      grid.innerHTML = `
        <div class="mall-loading">Loading listings…</div>
      `;
    }

    $('loadMoreMall').disabled = true;

    const params = new URLSearchParams({
      page: String(page),
      limit: '16',
      category: activeCategory,
      q: $('mallQuery').value.trim(),
      location: $('mallLocation').value.trim()
    });

    try {
      const response = await fetch(`${API}/listings?${params}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to load listings.');
      }

      const items = Array.isArray(data.results) ? data.results : [];

      currentItems = reset
        ? items
        : currentItems.concat(items);

      if (reset) grid.innerHTML = '';

      if (items.length) {
        grid.insertAdjacentHTML(
          'beforeend',
          items.map(buildCard).join('')
        );
      } else if (reset) {
        grid.innerHTML = `
          <div class="mall-empty">
            <div class="empty-icon">⌕</div>
            <h3>No listings found</h3>
            <p>Try another search or explore a different category.</p>
          </div>
        `;
      }

      hasMore = Boolean(data.hasMore);
      page += 1;

      $('mallResultCount').textContent =
        `${data.total ?? currentItems.length} listings to discover`;

      $('loadMoreMall').hidden = !hasMore;

    } catch (error) {
      if (reset) {
        grid.innerHTML = `
          <div class="mall-empty">
            <h3>We couldn't load the Mall</h3>
            <p>${esc(error.message)}</p>
            <button type="button" id="retryMall">Try again</button>
          </div>
        `;
      }
    } finally {
      loading = false;
      $('loadMoreMall').disabled = false;
    }
  }


  // =====================================
  // CARD MENU + VIDEO INTERACTIONS
  // =====================================

  grid.addEventListener('click', async event => {

    const menuToggle = event.target.closest('[data-menu-toggle]');

    if (menuToggle) {
      event.stopPropagation();

      const card = menuToggle.closest('.mall-card');
      const menu = card?.querySelector('.listing-menu');

      if (!menu) return;

      const wasOpen = menu.classList.contains('open');

      closeAllMenus(menu);

      menu.classList.toggle('open', !wasOpen);
      menuToggle.setAttribute('aria-expanded', String(!wasOpen));

      return;
    }


    const soundButton = event.target.closest('[data-sound]');

    if (soundButton) {
      const id = soundButton.dataset.sound;
      const video = grid.querySelector(`video[data-video="${id}"]`);

      if (video) {
        video.muted = !video.muted;
        soundButton.textContent = video.muted ? '♪' : '♫';
        soundButton.setAttribute(
          'aria-label',
          video.muted ? 'Unmute video' : 'Mute video'
        );
      }

      return;
    }


    const playButton = event.target.closest('[data-play]');

    if (playButton) {
      const id = playButton.dataset.play;
      const video = grid.querySelector(`video[data-video="${id}"]`);

      if (!video) return;

      if (video.paused) {
        video.muted = true;
        video.play().catch(() => {});
        playButton.classList.add('playing');
        playButton.innerHTML = '<span>Ⅱ</span>';
      } else {
        video.pause();
        playButton.classList.remove('playing');
        playButton.innerHTML = '<span>▶</span>';
      }

      return;
    }


    const deleteButton = event.target.closest('[data-delete]');

    if (deleteButton) {
      await deleteListing(Number(deleteButton.dataset.delete));
      return;
    }


    const shareButton = event.target.closest('[data-share]');

    if (shareButton) {
      await shareListing(Number(shareButton.dataset.share));
      closeAllMenus();
      return;
    }


    const openButton = event.target.closest('[data-open]');

    if (openButton) {
      openDetail(Number(openButton.dataset.open));
      return;
    }


    if (event.target.closest('.listing-menu-popover')) {
      return;
    }

    closeAllMenus();
  });


  document.addEventListener('click', event => {
    if (!event.target.closest('.listing-menu')) {
      closeAllMenus();
    }

    if (event.target.closest('#retryMall')) {
      loadListings(true);
    }
  });


  // =====================================
  // DELETE LISTING
  // =====================================

  async function deleteListing(id) {
    const item = findItem(id);

    if (!item || !isOwner(item)) {
      alert('You can only delete your own listings.');
      return;
    }

    const confirmed = confirm(
      `Delete "${item.title}" from the Mall? This action cannot be undone.`
    );

    if (!confirmed) return;

    try {
      const response = await fetch(`${API}/listings/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token()}`
        }
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || 'Could not delete this listing.');
      }

      currentItems = currentItems.filter(
        listing => Number(listing.id) !== Number(id)
      );

      const card = grid.querySelector(
        `.mall-card[data-id="${id}"]`
      );

      card?.remove();

      if (activeDetailId === id) {
        closeDetail();
      }

      $('mallResultCount').textContent =
        `${Math.max(0, currentItems.length)} listings currently loaded`;

      if (!grid.querySelector('.mall-card')) {
        grid.innerHTML = `
          <div class="mall-empty">
            <h3>Your Mall is clear</h3>
            <p>There are no listings to show in this view.</p>
          </div>
        `;
      }

      closeAllMenus();

    } catch (error) {
      alert(error.message || 'Could not delete this listing.');
    }
  }


  // =====================================
  // SHARE
  // =====================================

  async function shareListing(id) {
    const item = findItem(id);

    const url = new URL('mall.html', location.href);
    url.searchParams.set('listing', id);

    try {
      if (navigator.share) {
        await navigator.share({
          title: item?.title || 'Vindarr Mall listing',
          text: item?.description || 'Discover this listing on Vindarr.',
          url: url.toString()
        });
      } else {
        await navigator.clipboard.writeText(url.toString());
        alert('Listing link copied.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        alert('Could not share this listing.');
      }
    }
  }


  // =====================================
  // FILTERS + SEARCH
  // =====================================

  $('categoryFilters').addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (!button) return;

    activeCategory = button.dataset.category;

    document
      .querySelectorAll('#categoryFilters [data-category]')
      .forEach(item => {
        item.classList.toggle('active', item === button);
      });

    loadListings(true);
  });

  $('mallSearchForm').addEventListener('submit', event => {
    event.preventDefault();
    loadListings(true);
  });

  $('loadMoreMall').addEventListener('click', () => {
    loadListings(false);
  });


  // =====================================
  // VIDEO PREVIEW
  // =====================================

  $('listingVideo').addEventListener('change', () => {
    const file = $('listingVideo').files[0];
    const preview = $('videoPreview');
    const status = $('listingStatus');

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }

    preview.hidden = true;
    preview.removeAttribute('src');

    if (!file) return;

    if (!file.type.startsWith('video/')) {
      $('listingVideo').value = '';
      status.textContent = 'Only video files are accepted.';
      return;
    }

    if (file.size > 100 * 1024 * 1024) {
      $('listingVideo').value = '';
      status.textContent = 'Video must be 100 MB or smaller.';
      return;
    }

    previewUrl = URL.createObjectURL(file);
    preview.src = previewUrl;
    preview.hidden = false;
    status.textContent = '';
  });


  // =====================================
  // PUBLISH LISTING
  // =====================================

  $('listingForm').addEventListener('submit', async event => {
    event.preventDefault();

    const file = $('listingVideo').files[0];
    const status = $('listingStatus');
    const button = $('publishListing');

    if (!token()) {
      location.href = 'login.html';
      return;
    }

    if (!file || !file.type.startsWith('video/')) {
      status.textContent = 'Choose a video first.';
      return;
    }

    if (file.size > 100 * 1024 * 1024) {
      status.textContent = 'Video must be 100 MB or smaller.';
      return;
    }

    button.disabled = true;

    try {
      status.textContent = 'Uploading your video…';

      const formData = new FormData();
      formData.append('video', file);

      const uploadResponse = await fetch(
        `${API}/listings/upload-video`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token()}`
          },
          body: formData
        }
      );

      const uploadData = await uploadResponse.json();

      if (!uploadResponse.ok) {
        throw new Error(uploadData.message || 'Video upload failed.');
      }

      status.textContent = 'Publishing your listing…';

      const payload = {
        title: $('listingTitle').value.trim(),
        description: $('listingDescription').value.trim(),
        category: $('listingCategory').value,
        location: $('listingLocation').value.trim(),
        externalLink: $('listingLink').value.trim(),
        contactEmail: $('listingEmail').value.trim(),
        videoUrl: uploadData.videoUrl,
        videoPublicId: uploadData.publicId
      };

      const response = await fetch(`${API}/listings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token()}`
        },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Could not publish listing.');
      }

      status.textContent = 'Your listing is now live.';

      $('listingForm').reset();
      $('videoPreview').hidden = true;
      $('videoPreview').removeAttribute('src');

      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        previewUrl = null;
      }

      setTimeout(() => {
        closePost();
        loadListings(true);
      }, 700);

    } catch (error) {
      status.textContent = error.message || 'Something went wrong.';
    } finally {
      button.disabled = false;
    }
  });


  // =====================================
  // KEYBOARD
  // =====================================

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeAllMenus();
      closePost();
      closeDetail();
    }
  });


  // =====================================
  // SHARED LISTING URL
  // =====================================

  async function openSharedListing() {
    const id = new URLSearchParams(location.search).get('listing');

    if (!id) return;

    try {
      const response = await fetch(
        `${API}/listings/${encodeURIComponent(id)}`
      );

      if (!response.ok) return;

      const item = await response.json();

      if (!findItem(item.id)) {
        currentItems.unshift(item);
      }

      openDetail(Number(item.id));

    } catch (error) {
      console.warn('Could not open shared listing.', error);
    }
  }


  // =====================================
  // INITIALIZE
  // =====================================

  async function initialize() {
    await loadCurrentUser();
    await loadListings(true);
    await openSharedListing();
  }

  initialize();

})();