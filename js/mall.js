(() => {

  const API = (
    window.API_BASE_URL ||
    'https://vindarr-backend.onrender.com'
  ).replace(/\/$/, '');

  const $ = (id) =>
    document.getElementById(id);

  const token = () =>
    localStorage.getItem('token') || '';

  const grid = $('mallGrid');

  const modal = $('postModal');

  const detailModal = $('detailModal');


  // =====================================
  // STATE
  // =====================================

  let page = 1;

  let hasMore = true;

  let loading = false;

  let activeCategory = 'all';

  let previewUrl = null;

  let currentItems = [];


  // =====================================
  // HTML ESCAPING
  // =====================================

  const esc = (v = '') =>
    String(v).replace(
      /[&<>"']/g,
      c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[c])
    );


  // =====================================
  // POST MODAL
  // =====================================

  const openPost = () => {

    if (!token()) {
      location.href = 'login.html';
      return;
    }

    modal.classList.add('open');

    modal.setAttribute(
      'aria-hidden',
      'false'
    );

    document.body.style.overflow = 'hidden';

  };


  const closePost = () => {

    modal.classList.remove('open');

    modal.setAttribute(
      'aria-hidden',
      'true'
    );

    document.body.style.overflow = '';

  };


  $('mallPostButton').addEventListener(
    'click',
    openPost
  );

  $('bottomPostButton').addEventListener(
    'click',
    openPost
  );

  $('closePostModal').addEventListener(
    'click',
    closePost
  );


  modal.addEventListener('click', e => {

    if (e.target === modal) {
      closePost();
    }

  });


  // =====================================
  // DETAIL MODAL
  // =====================================

  function closeDetail() {

    detailModal.classList.remove('open');

    detailModal.setAttribute(
      'aria-hidden',
      'true'
    );

    document.body.style.overflow = '';

  }


  $('closeDetail').addEventListener(
    'click',
    closeDetail
  );


  detailModal.addEventListener('click', e => {

    if (e.target === detailModal) {
      closeDetail();
    }

  });


  document.addEventListener('keydown', e => {

    if (e.key === 'Escape') {
      closePost();
      closeDetail();
    }

  });


  // =====================================
  // BUILD LISTING CARD
  // =====================================

  function buildCard(item) {

    const location =
      item.location || 'Location not specified';

    const creator =
      item.creator?.username || 'Vindarr member';


    const contact = item.contactEmail

      ? `
        <a
          class="contact-action"
          href="mailto:${encodeURIComponent(item.contactEmail)}?subject=${encodeURIComponent('Enquiry about: ' + item.title)}"
        >
          Email
        </a>
      `

      : `
        <button
          class="contact-action"
          data-contact="${item.id}"
        >
          Contact
        </button>
      `;


    return `

      <article
        class="mall-card"
        data-id="${item.id}"
      >

        <div class="mall-media">

          <video
            src="${esc(item.videoUrl)}"
            muted
            playsinline
            loop
            preload="metadata"
            data-video="${item.id}"
          ></video>


          <button
            class="sound-toggle"
            data-sound="${item.id}"
            aria-label="Unmute video"
          >
            ♪
          </button>

        </div>


        <div class="mall-card-body">

          <div class="mall-card-top">

            <span>
              ${esc(item.category)}
            </span>

            <span>
              ${esc(location)}
            </span>

          </div>


          <h3>
            ${esc(item.title)}
          </h3>


          <p>
            ${esc(item.description)}
          </p>


          <div class="mall-card-meta">

            <span>
              By ${esc(creator)}
            </span>

            <span>
              ${new Date(item.createdAt).toLocaleDateString()}
            </span>

          </div>


          <div class="mall-actions">

            <button data-open="${item.id}">
              View
            </button>

            ${contact}

            <button data-share="${item.id}">
              Share
            </button>

          </div>

        </div>

      </article>

    `;

  }


  // =====================================
  // LOAD MALL LISTINGS
  // =====================================

  async function loadListings(reset = false) {

    if (loading || (!hasMore && !reset)) {
      return;
    }

    loading = true;

    if (reset) {

      page = 1;

      hasMore = true;

      currentItems = [];

      grid.innerHTML = `
        <div class="mall-loading">
          Loading listings…
        </div>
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

      const res = await fetch(
        `${API}/listings?${params}`
      );

      const data = await res.json();

      if (!res.ok) {

        throw new Error(
          data.message || 'Unable to load listings.'
        );

      }


      const items = data.results || [];

      currentItems = currentItems.concat(items);


      if (reset) {
        grid.innerHTML = '';
      }


      if (items.length) {

        grid.insertAdjacentHTML(
          'beforeend',
          items.map(buildCard).join('')
        );

      } else if (reset) {

        grid.innerHTML = `
          <div class="mall-loading">
            No listings found.
            Try another search or category.
          </div>
        `;

      }


      hasMore = !!data.hasMore;

      page += 1;


      $('mallResultCount').textContent =
        `${data.total ?? currentItems.length} community listings`;


      $('loadMoreMall').hidden = !hasMore;


    } catch (err) {

      if (reset) {

        grid.innerHTML = `
          <div class="mall-loading">
            ${esc(err.message)}
          </div>
        `;

      }

    } finally {

      loading = false;

      $('loadMoreMall').disabled = false;

    }

  }


  // =====================================
  // CARD INTERACTIONS
  // =====================================

  grid.addEventListener('click', async (e) => {

    // SOUND BUTTON

    const sound = e.target.closest('[data-sound]');

    if (sound) {

      const video = grid.querySelector(
        `video[data-video="${sound.dataset.sound}"]`
      );

      if (video) {

        video.muted = !video.muted;

        sound.textContent =
          video.muted ? '♪' : '♫';

      }

      return;
    }


    // OPEN DETAILS

    const open = e.target.closest('[data-open]');

    if (open) {

      showDetail(
        Number(open.dataset.open)
      );

      return;
    }


    // SHARE

    const share = e.target.closest('[data-share]');

    if (share) {

      shareListing(
        Number(share.dataset.share)
      );

      return;
    }


    // CONTACT

    const contact = e.target.closest('[data-contact]');

    if (contact) {

      showDetail(
        Number(contact.dataset.contact),
        true
      );

      return;
    }

  });


  // =====================================
  // FIND LISTING
  // =====================================

  function findItem(id) {

    return currentItems.find(
      x => Number(x.id) === Number(id)
    );

  }


  // =====================================
  // EXPANDED LISTING DETAILS
  // =====================================

  function showDetail(id, contactOnly = false) {

    const item = findItem(id);

    if (!item) return;


    const emailAction = item.contactEmail

      ? `
        <a
          href="mailto:${encodeURIComponent(item.contactEmail)}?subject=${encodeURIComponent('Enquiry about: ' + item.title)}"
        >
          Email the poster
        </a>
      `

      : `
        <span class="detail-meta">
          The poster has not published a contact email.
        </span>
      `;


    $('detailContent').innerHTML = `

      <video
        src="${esc(item.videoUrl)}"
        controls
        muted
        playsinline
      ></video>


      <h2>
        ${esc(item.title)}
      </h2>


      <div class="detail-meta">

        ${esc(item.category)}
        ·
        ${esc(item.location || 'Location not specified')}
        ·
        by ${esc(item.creator?.username || 'Vindarr member')}

      </div>


      <p>
        ${esc(item.description)}
      </p>


      <div class="detail-actions">

        ${emailAction}


        ${
          item.externalLink
            ? `
              <a
                href="${esc(item.externalLink)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                Visit link
              </a>
            `
            : ''
        }


        <button id="detailShare">
          Share listing
        </button>

      </div>

    `;


    detailModal.classList.add('open');

    detailModal.setAttribute(
      'aria-hidden',
      'false'
    );

    document.body.style.overflow = 'hidden';


    $('detailShare').addEventListener(
      'click',
      () => shareListing(id)
    );


    if (contactOnly && !item.contactEmail) {

      $('detailContent').scrollIntoView({
        block: 'nearest'
      });

    }

  }


  // =====================================
  // SHARE LISTING
  // =====================================

  async function shareListing(id) {

    const url =
      `${location.origin}${location.pathname.replace(/mall\.html$/, 'mall.html')}?listing=${id}`;

    const item = findItem(id);


    try {

      if (navigator.share) {

        await navigator.share({

          title: item?.title || 'Vindarr listing',

          url

        });

      } else {

        await navigator.clipboard.writeText(url);

        alert('Listing link copied.');

      }

    } catch (e) {

      if (e.name !== 'AbortError') {

        alert('Could not share this listing.');

      }

    }

  }


  // =====================================
  // CATEGORY FILTERS
  // =====================================

  $('categoryFilters').addEventListener(
    'click',
    e => {

      const button = e.target.closest(
        '[data-category]'
      );

      if (!button) return;


      activeCategory = button.dataset.category;


      document
        .querySelectorAll('#categoryFilters button')
        .forEach(b => {

          b.classList.toggle(
            'active',
            b === button
          );

        });


      loadListings(true);

    }
  );


  // =====================================
  // SEARCH
  // =====================================

  $('mallSearchForm').addEventListener(
    'submit',
    e => {

      e.preventDefault();

      loadListings(true);

    }
  );


  // =====================================
  // LOAD MORE
  // =====================================

  $('loadMoreMall').addEventListener(
    'click',
    () => loadListings(false)
  );


  // =====================================
  // VIDEO PREVIEW
  // =====================================

  $('listingVideo').addEventListener(
    'change',
    () => {

      const file =
        $('listingVideo').files[0];

      const preview =
        $('videoPreview');


      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }

      previewUrl = null;

      preview.hidden = true;


      if (!file) return;


      if (!file.type.startsWith('video/')) {

        $('listingVideo').value = '';

        $('listingStatus').textContent =
          'Only video files are accepted.';

        return;

      }


      if (file.size > 100 * 1024 * 1024) {

        $('listingVideo').value = '';

        $('listingStatus').textContent =
          'Video must be 100 MB or smaller.';

        return;

      }


      previewUrl = URL.createObjectURL(file);

      preview.src = previewUrl;

      preview.hidden = false;

      $('listingStatus').textContent = '';

    }
  );


  // =====================================
  // PUBLISH LISTING
  // =====================================

  $('listingForm').addEventListener(
    'submit',
    async e => {

      e.preventDefault();


      const file =
        $('listingVideo').files[0];

      const status =
        $('listingStatus');

      const button =
        $('publishListing');


      if (!token()) {

        location.href = 'login.html';

        return;

      }


      if (!file || !file.type.startsWith('video/')) {

        status.textContent =
          'Choose a video first.';

        return;

      }


      button.disabled = true;


      try {

        // UPLOAD VIDEO

        status.textContent =
          'Uploading video…';


        const fd = new FormData();

        fd.append('video', file);


        const upRes = await fetch(
          `${API}/listings/upload-video`,
          {
            method: 'POST',

            headers: {
              Authorization: `Bearer ${token()}`
            },

            body: fd
          }
        );


        const up = await upRes.json();


        if (!upRes.ok) {

          throw new Error(
            up.message || 'Upload failed.'
          );

        }


        // CREATE LISTING

        status.textContent =
          'Publishing listing…';


        const payload = {

          title:
            $('listingTitle').value.trim(),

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

          videoUrl:
            up.videoUrl,

          videoPublicId:
            up.publicId

        };


        const res = await fetch(
          `${API}/listings`,
          {
            method: 'POST',

            headers: {
              'Content-Type': 'application/json',

              Authorization: `Bearer ${token()}`
            },

            body: JSON.stringify(payload)
          }
        );


        const data = await res.json();


        if (!res.ok) {

          throw new Error(
            data.message || 'Could not publish listing.'
          );

        }


        status.textContent =
          'Listing published.';


        $('listingForm').reset();

        $('videoPreview').hidden = true;


        if (previewUrl) {

          URL.revokeObjectURL(previewUrl);

        }

        previewUrl = null;


        setTimeout(() => {

          closePost();

          loadListings(true);

        }, 600);


      } catch (err) {

        status.textContent =
          err.message || 'Something went wrong.';

      } finally {

        button.disabled = false;

      }

    }
  );


  // =====================================
  // INITIALIZE MALL
  // =====================================

  loadListings(true);


  // =====================================
  // OPEN LISTING FROM SHARED URL
  // =====================================

  const listingId =
    new URLSearchParams(location.search)
      .get('listing');


  if (listingId) {

    fetch(
      `${API}/listings/${encodeURIComponent(listingId)}`
    )

      .then(r => r.ok ? r.json() : null)

      .then(item => {

        if (!item) return;

        currentItems.unshift(item);

        showDetail(Number(item.id));

      })

      .catch(() => {});

  }

})();