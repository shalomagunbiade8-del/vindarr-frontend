(() => {
  const API = (
    window.API_BASE_URL ||
    'https://vindarr-backend.onrender.com'
  ).replace(/\/$/, '');

  const $ = (id) => document.getElementById(id);

  const token = () =>
    localStorage.getItem('token') || '';

  const modal = $('postModal');
  const form = $('listingForm');
  const status = $('listingStatus');

  let previewUrl = null;

  // =====================================
  // POST MODAL
  // =====================================

  function openModal() {
    if (!token()) {
      window.location.href = 'login.html';
      return;
    }

    modal.classList.add('open');

    modal.setAttribute(
      'aria-hidden',
      'false'
    );

    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    modal.classList.remove('open');

    modal.setAttribute(
      'aria-hidden',
      'true'
    );

    document.body.style.overflow = '';
  }

  $('topPostButton')?.addEventListener(
    'click',
    (e) => {
      e.preventDefault();
      openModal();
    }
  );

  $('bottomPostButton')?.addEventListener(
    'click',
    openModal
  );

  $('closePostModal')?.addEventListener(
    'click',
    closeModal
  );

  modal?.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
    }
  });

  // =====================================
  // VIDEO PREVIEW AND VALIDATION
  // =====================================

  $('listingVideo')?.addEventListener(
    'change',
    () => {
      const file = $('listingVideo').files[0];

      const preview = $('videoPreview');

      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }

      previewUrl = null;
      preview.hidden = true;

      if (!file) return;

      if (!file.type.startsWith('video/')) {
        $('listingVideo').value = '';

        status.textContent =
          'Please select a video file. Images are not accepted.';

        return;
      }

      if (file.size > 100 * 1024 * 1024) {
        $('listingVideo').value = '';

        status.textContent =
          'Video must be 100 MB or smaller.';

        return;
      }

      previewUrl = URL.createObjectURL(file);

      preview.src = previewUrl;

      preview.hidden = false;

      status.textContent = '';
    }
  );

  // =====================================
  // PUBLISH LISTING
  // =====================================

  form?.addEventListener(
    'submit',
    async (e) => {
      e.preventDefault();

      const file = $('listingVideo').files[0];

      if (!token()) {
        window.location.href = 'login.html';
        return;
      }

      if (!file || !file.type.startsWith('video/')) {
        status.textContent =
          'Choose a video before publishing.';

        return;
      }

      const button = $('publishListing');

      button.disabled = true;

      status.textContent =
        'Uploading your video…';

      try {
        // STEP 1: UPLOAD VIDEO

        const uploadData = new FormData();

        uploadData.append('video', file);

        const uploadRes = await fetch(
          `${API}/listings/upload-video`,
          {
            method: 'POST',

            headers: {
              Authorization: `Bearer ${token()}`,
            },

            body: uploadData,
          }
        );

        const uploaded = await uploadRes.json();

        if (!uploadRes.ok) {
          throw new Error(
            uploaded.message || 'Video upload failed.'
          );
        }

        // STEP 2: CREATE LISTING

        status.textContent =
          'Publishing your listing…';

        const payload = {
          title: $('listingTitle').value.trim(),

          description:
            $('listingDescription').value.trim(),

          category:
            $('listingCategory').value,

          location:
            $('listingLocation').value.trim(),

          externalLink:
            $('listingLink').value.trim(),

          contactEmail:
            $('listingEmail').value.trim(),

          videoUrl: uploaded.videoUrl,

          videoPublicId: uploaded.publicId,
        };

        const createRes = await fetch(
          `${API}/listings`,
          {
            method: 'POST',

            headers: {
              'Content-Type': 'application/json',

              Authorization: `Bearer ${token()}`,
            },

            body: JSON.stringify(payload),
          }
        );

        const created = await createRes.json();

        if (!createRes.ok) {
          throw new Error(
            created.message || 'Could not publish listing.'
          );
        }

        status.textContent =
          'Your listing is live.';

        form.reset();

        $('videoPreview').hidden = true;

        $('videoPreview').removeAttribute('src');

        if (previewUrl) {
          URL.revokeObjectURL(previewUrl);
        }

        previewUrl = null;

        await loadFeatured();

        setTimeout(closeModal, 700);

      } catch (err) {
        status.textContent =
          err.message ||
          'Something went wrong. Please try again.';

      } finally {
        button.disabled = false;
      }
    }
  );

  // =====================================
  // HTML ESCAPING
  // =====================================

  function escapeHtml(value = '') {
    return String(value).replace(
      /[&<>"']/g,
      (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      }[c])
    );
  }

  // =====================================
  // COMMUNITY LISTING CARD
  // =====================================

  function card(item) {
    const creator =
      item.creator?.username || 'Vindarr member';

    const location =
      item.location || 'Location not specified';

    return `
      <article class="community-card">

        <video
          src="${escapeHtml(item.videoUrl)}"
          muted
          playsinline
          loop
          preload="metadata"
        ></video>

        <div class="community-card-body">

          <h3>${escapeHtml(item.title)}</h3>

          <p>${escapeHtml(item.description)}</p>

          <div class="card-meta">

            <span>
              ${escapeHtml(item.category)}
              ·
              ${escapeHtml(location)}
            </span>

            <span>
              by ${escapeHtml(creator)}
            </span>

          </div>

        </div>

      </article>
    `;
  }

  // =====================================
  // LOAD FEATURED COMMUNITY LISTINGS
  // =====================================

  async function loadFeatured() {
    const container = $('communityListings');

    if (!container) return;

    try {
      const res = await fetch(
        `${API}/listings/featured?limit=6`
      );

      if (!res.ok) {
        throw new Error(
          'Could not load listings'
        );
      }

      const data = await res.json();

      const items = data.results || [];

      container.innerHTML = items.length
        ? items.map(card).join('')
        : `
          <div class="loading-state">
            No community listings yet.
            Be the first to post.
          </div>
        `;

    } catch {
      container.innerHTML = `
        <div class="loading-state">
          Community listings are temporarily unavailable.
        </div>
      `;
    }
  }

  // =====================================
  // DISCOVER SEARCH
  // =====================================

  $('discoverSearchForm')?.addEventListener(
    'submit',
    (e) => {
      e.preventDefault();

      const q =
        $('discoverQuery').value.trim();

      const location =
        $('discoverLocation').value.trim();

      if (q.length < 2) {
        $('discoverQuery').focus();
        return;
      }

      const params = new URLSearchParams({
        q,
        location,
      });

      window.location.href =
        `discover-results.html?${params.toString()}`;
    }
  );

  // =====================================
  // POPULAR SEARCHES
  // =====================================

  document.querySelectorAll('[data-query]')
    .forEach((button) => {
      button.addEventListener('click', () => {
        $('discoverQuery').value =
          button.dataset.query || '';

        $('discoverSearchForm').requestSubmit();
      });
    });

  // =====================================
  // INITIALIZE
  // =====================================

  loadFeatured();

})();