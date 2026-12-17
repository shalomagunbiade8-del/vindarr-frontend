/* =====================================================
   VINDARR SEARCH & EXPLORE
   Mixed discovery feed + live search
===================================================== */

'use strict';

/* =====================================================
   ELEMENTS
===================================================== */

const searchInput = document.getElementById('globalSearch');
const searchResults = document.getElementById('searchResults');
const clearSearchBtn = document.getElementById('clearSearchBtn');

const feedHeading = document.getElementById('feedHeading');
const feedSubheading = document.getElementById('feedSubheading');

let searchTimeout = null;
let exploreRequestId = 0;
let activeSearchRequestId = 0;

/* =====================================================
   CONFIGURATION
===================================================== */

const SEARCH_API = `${String(API_BASE_URL || '').replace(/\/+$/, '')}/search`;

/*
  These are non-empty search terms used to populate
  the initial Explore feed through the existing API.

  No new backend endpoint is required.
*/

const EXPLORE_SEARCH_TERMS = [
  'business',
  'fashion',
  'food',
  'creator'
];

/* =====================================================
   HTML SAFETY HELPERS
===================================================== */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    };

    return entities[character];
  });
}

function safeUrl(value, fallback = '') {
  const url = String(value || '').trim();

  if (!url) return fallback;

  if (/^(https?:\/\/|\/|\.\/)/i.test(url)) {
    return escapeHtml(url);
  }

  return fallback;
}

function getVideoUrl(item) {
  return item?.videoUrl || item?.file || '';
}

function getImageUrl(item) {
  return (
    item?.coverImage ||
    item?.coverUrl ||
    item?.imageUrl ||
    item?.thumbnail ||
    item?.avatar ||
    ''
  );
}

function getDisplayTitle(item, fallback = 'Untitled') {
  return item?.title || item?.name || fallback;
}

function getUsername(item) {
  return (
    item?.username ||
    item?.creatorUsername ||
    item?.user?.username ||
    'Vindarr member'
  );
}

function getItemKey(item, type) {
  if (item?.id !== undefined && item?.id !== null) {
    return `${type}:${item.id}`;
  }

  if (type === 'creator') {
    return `${type}:${getUsername(item)}`;
  }

  return `${type}:${getDisplayTitle(item)}:${getImageUrl(item)}`;
}

/* =====================================================
   API REQUEST HELPER
===================================================== */

async function fetchSearchData(query) {
  const cleanQuery = String(query || '').trim();

  /*
    Never allow an empty search request.
  */

  if (!cleanQuery) {
    return null;
  }

  const response = await fetch(
    `${SEARCH_API}?q=${encodeURIComponent(cleanQuery)}`
  );

  if (!response.ok) {
    throw new Error(`Search request failed: ${response.status}`);
  }

  return await response.json();
}

/* =====================================================
   SEARCH INPUT
===================================================== */

if (searchInput) {
  searchInput.addEventListener('input', event => {
    const query = event.target.value.trim();

    clearTimeout(searchTimeout);

    if (clearSearchBtn) {
      clearSearchBtn.hidden = !query;
    }

    /*
      If the search is cleared, return to Explore.
      Do not send an empty search to the backend.
    */

    if (!query) {
      activeSearchRequestId++;
      renderExplore();
      return;
    }

    searchTimeout = setTimeout(() => {
      searchAll(query);
    }, 400);
  });

  /*
    Allow users to submit immediately using Enter.
  */

  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();

      clearTimeout(searchTimeout);

      const query = searchInput.value.trim();

      if (query) {
        searchAll(query);
      }
    }
  });
}

/* =====================================================
   CLEAR SEARCH
===================================================== */

if (clearSearchBtn) {
  clearSearchBtn.addEventListener('click', () => {
    if (!searchInput) return;

    searchInput.value = '';
    clearSearchBtn.hidden = true;

    clearTimeout(searchTimeout);

    activeSearchRequestId++;

    searchInput.focus();

    renderExplore();
  });
}

/* =====================================================
   SEARCH LOADING
===================================================== */

function renderLoading() {
  if (!searchResults) return;

  searchResults.innerHTML = `
    <div class="search-loading">
      <div class="search-spinner"></div>
      <span>Searching Vindarr...</span>
    </div>
  `;
}

/* =====================================================
   LIVE SEARCH API
===================================================== */

async function searchAll(query) {
  const cleanQuery = String(query || '').trim();

  /*
    Prevent empty searches.
  */

  if (!cleanQuery) {
    renderExplore();
    return;
  }

  const requestId = ++activeSearchRequestId;

  if (feedHeading) {
    feedHeading.textContent = 'Search results';
  }

  if (feedSubheading) {
    feedSubheading.textContent = `Showing results for "${cleanQuery}"`;
  }

  renderLoading();

  try {
    const data = await fetchSearchData(cleanQuery);

    /*
      Ignore older responses if the user has
      already entered a newer search.
    */

    if (requestId !== activeSearchRequestId) {
      return;
    }

    /*
      If the user cleared the input while the
      request was running, do not show old results.
    */

    if (!searchInput || searchInput.value.trim() !== cleanQuery) {
      return;
    }

    renderResults(data || {});

  } catch (error) {
    console.error('Vindarr search error:', error);

    if (requestId !== activeSearchRequestId) {
      return;
    }

    searchResults.innerHTML = `
      <div class="search-empty">
        <h3>Search unavailable</h3>
        <p>Please check your connection and try again.</p>
      </div>
    `;
  }
}

/* =====================================================
   NORMALIZE SEARCH DATA
===================================================== */

function normalizeSearchData(data = {}) {
  return {
    videos: Array.isArray(data.videos) ? data.videos : [],
    ebooks: Array.isArray(data.ebooks) ? data.ebooks : [],
    products: Array.isArray(data.products) ? data.products : [],
    creators: Array.isArray(data.creators) ? data.creators : [],
    stories: Array.isArray(data.stories) ? data.stories : []
  };
}

/* =====================================================
   RENDER SEARCH RESULTS
===================================================== */

function renderResults(data) {
  if (!searchResults) return;

  const {
    videos,
    ebooks,
    products,
    creators,
    stories
  } = normalizeSearchData(data);

  const hasResults =
    videos.length ||
    ebooks.length ||
    products.length ||
    creators.length ||
    stories.length;

  if (!hasResults) {
    searchResults.innerHTML = `
      <div class="search-empty">
        <h3>No results found</h3>
        <p>Try searching with another word.</p>
      </div>
    `;

    return;
  }

  let html = '';

  /* ==========================
     CREATORS
  ========================== */

  if (creators.length) {
    html += `
      <section class="search-section">

        <h3 class="search-title">People</h3>

        <div class="creator-results">

          ${creators.map(user => {
            const username = getUsername(user);

            const avatar = safeUrl(
              user.avatar,
              'https://i.pravatar.cc/100'
            );

            return `
              <div
                class="creator-card"
                data-action="creator"
                data-username="${escapeHtml(username)}"
              >

                <img
                  src="${avatar}"
                  alt="${escapeHtml(username)}"
                  loading="lazy"
                >

                <div>
                  <h4>${escapeHtml(username)}</h4>
                  <p>${escapeHtml(user.bio || 'Vindarr Creator')}</p>
                </div>

              </div>
            `;
          }).join('')}

        </div>

      </section>
    `;
  }

  /* ==========================
     VIDEOS
  ========================== */

  if (videos.length) {
    html += `
      <section class="search-section">

        <h3 class="search-title">Videos</h3>

        <div class="search-video-grid">

          ${videos.map(video => {
            const videoUrl = safeUrl(getVideoUrl(video));

            return `
              <div
                class="search-video-card"
                data-action="video"
                data-id="${escapeHtml(video.id)}"
              >

                ${
                  videoUrl
                    ? `
                      <video
                        muted
                        playsinline
                        loop
                        preload="metadata"
                        src="${videoUrl}"
                      ></video>
                    `
                    : `
                      <div class="search-empty">
                        Video unavailable
                      </div>
                    `
                }

                <div class="search-video-info">

                  <h4>
                    ${escapeHtml(getDisplayTitle(video))}
                  </h4>

                  <p>
                    @${escapeHtml(getUsername(video))}
                  </p>

                </div>

              </div>
            `;
          }).join('')}

        </div>

      </section>
    `;
  }

  /* ==========================
     EBOOKS
  ========================== */

  if (ebooks.length) {
    html += `
      <section class="search-section">

        <h3 class="search-title">Ebooks</h3>

        <div class="search-product-grid">

          ${ebooks.map(book => {
            const cover = safeUrl(
              book.coverImage || book.coverUrl,
              'https://placehold.co/600x800'
            );

            return `
              <div
                class="search-product-card"
                data-action="ebook"
                data-id="${escapeHtml(book.id)}"
              >

                <img
                  src="${cover}"
                  alt="${escapeHtml(getDisplayTitle(book))}"
                  loading="lazy"
                >

                <h4>${escapeHtml(getDisplayTitle(book))}</h4>

                <p class="product-price">
                  ₦${Number(book.price || 0).toLocaleString()}
                </p>

              </div>
            `;
          }).join('')}

        </div>

      </section>
    `;
  }

  /* ==========================
     STORIES
  ========================== */

  if (stories.length) {
    html += `
      <section class="search-section">

        <h3 class="search-title">Stories</h3>

        <div class="search-product-grid">

          ${stories.map(story => {
            const mediaUrl = safeUrl(
              story.videoUrl || story.imageUrl,
              'https://placehold.co/600x800'
            );

            const isVideo = Boolean(story.videoUrl);

            return `
              <div
                class="search-product-card story-card"
                data-action="story"
                data-id="${escapeHtml(story.id)}"
              >

                ${
                  isVideo
                    ? `
                      <video
                        muted
                        playsinline
                        loop
                        preload="metadata"
                        src="${mediaUrl}"
                      ></video>
                    `
                    : `
                      <img
                        src="${mediaUrl}"
                        alt="${escapeHtml(getDisplayTitle(story, 'Story'))}"
                        loading="lazy"
                      >
                    `
                }

                <h4>${escapeHtml(getDisplayTitle(story, 'Story'))}</h4>

                <p>@${escapeHtml(getUsername(story))}</p>

              </div>
            `;
          }).join('')}

        </div>

      </section>
    `;
  }

  /* ==========================
     PRODUCTS
  ========================== */

  if (products.length) {
    html += `
      <section class="search-section">

        <h3 class="search-title">Products</h3>

        <div class="search-product-grid">

          ${products.map(product => {
            const videoUrl = safeUrl(getVideoUrl(product));

            const cover = safeUrl(
              getImageUrl(product),
              'https://placehold.co/600x800?text=Product'
            );

            return `
              <div
                class="search-product-card"
                data-action="product"
                data-id="${escapeHtml(product.id)}"
              >

                ${
                  videoUrl
                    ? `
                      <video
                        muted
                        playsinline
                        loop
                        preload="metadata"
                        src="${videoUrl}"
                      ></video>
                    `
                    : `
                      <img
                        src="${cover}"
                        alt="${escapeHtml(getDisplayTitle(product))}"
                        loading="lazy"
                      >
                    `
                }

                <h4>${escapeHtml(getDisplayTitle(product))}</h4>

                <p class="product-price">
                  ₦${Number(product.price || 0).toLocaleString()}
                </p>

              </div>
            `;
          }).join('')}

        </div>

      </section>
    `;
  }

  searchResults.innerHTML = html;
}

/* =====================================================
   EXPLORE FEED HELPERS
===================================================== */

function deduplicateItems(items, type) {
  const seen = new Set();

  return items.filter(item => {
    const key = getItemKey(item, type);

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);

    return true;
  });
}

/*
  Combine content from different searches without
  displaying all videos first, then all products, etc.
*/

function mixExploreItems(collections) {
  const types = [
    'creator',
    'video',
    'product',
    'story',
    'ebook'
  ];

  const result = [];
  let hasItems = true;
  let index = 0;

  while (hasItems) {
    hasItems = false;

    types.forEach(type => {
      const collection = collections[type] || [];

      if (index < collection.length) {
        result.push({
          type,
          item: collection[index]
        });

        hasItems = true;
      }
    });

    index++;
  }

  return result;
}

/* =====================================================
   EXPLORE CARD
===================================================== */

function renderExploreCard(entry, index) {
  const { type, item } = entry;

  const sizeClass =
    index % 11 === 0
      ? 'explore-card-large'
      : index % 5 === 0
        ? 'explore-card-tall'
        : index % 7 === 0
          ? 'explore-card-wide'
          : '';

  const title = escapeHtml(
    getDisplayTitle(
      item,
      type === 'creator' ? getUsername(item) : 'Explore'
    )
  );

  const username = escapeHtml(getUsername(item));

  const id = escapeHtml(item.id ?? '');

  /* ==========================
     CREATOR
  ========================== */

  if (type === 'creator') {
    const avatar = safeUrl(
      item.avatar,
      'https://i.pravatar.cc/150'
    );

    return `
      <article
        class="explore-card explore-creator ${sizeClass}"
        data-action="creator"
        data-username="${username}"
      >

        <img
          src="${avatar}"
          alt="${username}"
          loading="lazy"
        >

        <div class="explore-card-overlay">

          <h4 class="explore-card-title">
            @${username}
          </h4>

          <p class="explore-card-subtitle">
            ${escapeHtml(item.bio || 'Vindarr Creator')}
          </p>

        </div>

        <span class="explore-card-type">
          <i class="bi bi-person-fill"></i>
        </span>

      </article>
    `;
  }

  /* ==========================
     VIDEO
  ========================== */

  if (type === 'video') {
    const videoUrl = safeUrl(getVideoUrl(item));

    if (!videoUrl) return '';

    return `
      <article
        class="explore-card ${sizeClass}"
        data-action="video"
        data-id="${id}"
      >

        <video
          muted
          autoplay
          playsinline
          loop
          preload="metadata"
          src="${videoUrl}"
        ></video>

        <div class="explore-card-overlay">

          <h4 class="explore-card-title">${title}</h4>

          <p class="explore-card-subtitle">
            @${username}
          </p>

        </div>

        <span class="explore-card-type">
          <i class="bi bi-play-fill"></i>
        </span>

      </article>
    `;
  }

  /* ==========================
     STORY
  ========================== */

  if (type === 'story') {
    const videoUrl = safeUrl(item.videoUrl);
    const imageUrl = safeUrl(
      item.imageUrl,
      'https://placehold.co/600x800'
    );

    return `
      <article
        class="explore-card ${sizeClass} story-card"
        data-action="story"
        data-id="${id}"
      >

        ${
          videoUrl
            ? `
              <video
                muted
                autoplay
                playsinline
                loop
                preload="metadata"
                src="${videoUrl}"
              ></video>
            `
            : `
              <img
                src="${imageUrl}"
                alt="${title}"
                loading="lazy"
              >
            `
        }

        <div class="explore-card-overlay">

          <h4 class="explore-card-title">${title}</h4>

          <p class="explore-card-subtitle">
            @${username}
          </p>

        </div>

        <span class="explore-card-type">
          <i class="bi bi-circle-fill"></i>
        </span>

      </article>
    `;
  }

  /* ==========================
     PRODUCTS AND EBOOKS
  ========================== */

  if (type === 'product' || type === 'ebook') {
    const videoUrl = safeUrl(getVideoUrl(item));

    const imageUrl = safeUrl(
      getImageUrl(item),
      'https://placehold.co/600x800?text=Vindarr'
    );

    const price = Number(item.price || 0).toLocaleString();

    return `
      <article
        class="explore-card ${sizeClass}"
        data-action="${type}"
        data-id="${id}"
      >

        ${
          videoUrl
            ? `
              <video
                muted
                autoplay
                playsinline
                loop
                preload="metadata"
                src="${videoUrl}"
              ></video>
            `
            : `
              <img
                src="${imageUrl}"
                alt="${title}"
                loading="lazy"
              >
            `
        }

        <div class="explore-card-overlay">

          <h4 class="explore-card-title">${title}</h4>

          <p class="explore-card-subtitle">
            ₦${price}
          </p>

        </div>

        <span class="explore-card-type">
          <i class="bi ${
            type === 'ebook'
              ? 'bi-book-fill'
              : 'bi-bag-fill'
          }"></i>
        </span>

      </article>
    `;
  }

  return '';
}

/* =====================================================
   INITIAL EXPLORE FEED
===================================================== */

async function renderExplore() {
  if (!searchResults) return;

  const requestId = ++exploreRequestId;

  if (feedHeading) {
    feedHeading.textContent = 'Explore';
  }

  if (feedSubheading) {
    feedSubheading.textContent =
      'Discover people, stories and ideas.';
  }

  searchResults.innerHTML = `
    <div class="search-loading">
      <div class="search-spinner"></div>
      <span>Loading Explore...</span>
    </div>
  `;

  const collections = {
    creator: [],
    video: [],
    product: [],
    story: [],
    ebook: []
  };

  /*
    Use the existing search endpoint with non-empty
    discovery terms. This is not an empty search.
  */

  const responses = await Promise.allSettled(
    EXPLORE_SEARCH_TERMS.map(term => fetchSearchData(term))
  );

  /*
    Ignore this Explore response if another
    Explore request has since started.
  */

  if (requestId !== exploreRequestId) {
    return;
  }

  /*
    If the user has started typing, do not replace
    their search screen with Explore results.
  */

  if (searchInput && searchInput.value.trim()) {
    return;
  }

  let successfulRequests = 0;

  responses.forEach(result => {
    if (result.status !== 'fulfilled' || !result.value) {
      return;
    }

    successfulRequests++;

    const data = normalizeSearchData(result.value);

    collections.creator.push(...data.creators);
    collections.video.push(...data.videos);
    collections.product.push(...data.products);
    collections.story.push(...data.stories);
    collections.ebook.push(...data.ebooks);
  });

  /*
    Remove duplicate results across discovery searches.
  */

  collections.creator = deduplicateItems(
    collections.creator,
    'creator'
  );

  collections.video = deduplicateItems(
    collections.video,
    'video'
  );

  collections.product = deduplicateItems(
    collections.product,
    'product'
  );

  collections.story = deduplicateItems(
    collections.story,
    'story'
  );

  collections.ebook = deduplicateItems(
    collections.ebook,
    'ebook'
  );

  const mixedItems = mixExploreItems(collections);

  if (!mixedItems.length) {
    /*
      No fabricated content is displayed. The page
      remains a clean Explore surface without the
      previous large empty-state message.
    */

    searchResults.innerHTML = successfulRequests
      ? '<div class="explore-grid"></div>'
      : `
        <div class="search-empty">
          <h3>Explore is temporarily unavailable</h3>
          <p>Please try again shortly.</p>
        </div>
      `;

    return;
  }

  searchResults.innerHTML = `
    <div class="explore-grid">

      ${mixedItems.map((entry, index) => {
        return renderExploreCard(entry, index);
      }).join('')}

    </div>
  `;

  /*
    Try to start video previews.
    Browsers may restrict autoplay depending on
    their media and data-saving settings.
  */

  searchResults.querySelectorAll('video').forEach(video => {
    video.muted = true;
    video.play().catch(() => {});
  });
}

/* =====================================================
   CLICK HANDLING
===================================================== */

if (searchResults) {
  searchResults.addEventListener('click', event => {
    const card = event.target.closest('[data-action]');

    if (!card) return;

    const action = card.dataset.action;
    const id = card.dataset.id;
    const username = card.dataset.username;

    switch (action) {
      case 'creator':
        if (username) openCreator(username);
        break;

      case 'video':
        if (id) openVideo(id);
        break;

      case 'ebook':
        if (id) openEbook(id);
        break;

      case 'product':
        if (id) openProduct(id);
        break;

      case 'story':
        if (id) openStory(id);
        break;
    }
  });
}

/* =====================================================
   CAMERA SEARCH
===================================================== */

function openRecordSearch() {
  window.location.href = 'record-search.html';
}

/* =====================================================
   OPEN VIDEO
===================================================== */

function openVideo(id) {
  window.location.href = `video.html?id=${encodeURIComponent(id)}`;
}

/* =====================================================
   OPEN EBOOK
===================================================== */

function openEbook(id) {
  window.location.href = `product.html?id=${encodeURIComponent(id)}`;
}

/* =====================================================
   OPEN PRODUCT
===================================================== */

function openProduct(id) {
  window.location.href = `product.html?id=${encodeURIComponent(id)}`;
}

/* =====================================================
   OPEN CREATOR
===================================================== */

function openCreator(username) {
  window.location.href =
    `profile.html?user=${encodeURIComponent(username)}`;
}

/* =====================================================
   OPEN STORY
===================================================== */

function openStory(id) {
  window.location.href = `story.html?id=${encodeURIComponent(id)}`;
}

/* =====================================================
   VIDEO PREVIEWS
===================================================== */

document.addEventListener('mouseover', event => {
  const video = event.target.closest('.search-results video');

  if (video) {
    video.play().catch(() => {});
  }
});

document.addEventListener('mouseout', event => {
  const video = event.target.closest('.search-results video');

  if (video) {
    video.pause();

    try {
      video.currentTime = 0;
    } catch (error) {
      // Ignore media reset errors.
    }
  }
});

/* =====================================================
   INITIALIZE
===================================================== */

function initializeVindarrSearch() {
  if (!searchResults) return;

  if (searchInput) {
    searchInput.value = '';
  }

  if (clearSearchBtn) {
    clearSearchBtn.hidden = true;
  }

  renderExplore();
}

if (document.readyState === 'loading') {
  document.addEventListener(
    'DOMContentLoaded',
    initializeVindarrSearch,
    { once: true }
  );
} else {
  initializeVindarrSearch();
}