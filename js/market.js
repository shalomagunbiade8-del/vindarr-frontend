
// =====================================
// VINDARR MARKET
// Immersive Product Discovery Feed
// Existing backend and functionality retained
// =====================================

let currentMarketType = "all";
let marketItems = [];
let currentItem = null;
let loading = false;
let observer = null;
let hideTimer = null;

const marketContainer = document.getElementById("marketFeedList");
const loadingScreen = document.getElementById("marketLoading");
const marketFeed = document.getElementById("marketFeed");

const PAGE_TYPES = ["ebook", "fashion", "essential"];

// =====================================
// HELPERS
// =====================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function resolveMediaUrl(path) {
    if (!path) return "";

    const value = String(path).trim();

    if (/^https?:\/\//i.test(value)) return value;

    return `${API_BASE_URL}${value.startsWith("/") ? "" : "/"}${value}`;
}

function isVideoFile(path) {
    return /\.(mp4|mov|webm|m4v)(?:[?#].*)?$/i.test(String(path || ""));
}

function getProductMedia(item) {
    let media = "";

    if (item.type === "ebook") {
        media = item.coverUrl || "";
    } else {
        media = item.fileUrl || "";
    }

    return {
        url: resolveMediaUrl(media),
        isVideo: item.type !== "ebook" && isVideoFile(media),
        isEbook: item.type === "ebook"
    };
}

function getAvatarUrl(item) {
    return item.creatorAvatar
        ? resolveMediaUrl(item.creatorAvatar)
        : "https://i.pravatar.cc/150";
}

function getCommentCount(item) {
    if (Array.isArray(item.comments)) {
        return item.comments.length;
    }

    return Number(item.commentsCount ?? item.commentCount ?? item.comments ?? 0) || 0;
}

function getSavedProducts() {
    try {
        const saved = JSON.parse(localStorage.getItem("savedProducts") || "[]");
        return Array.isArray(saved) ? saved.map(String) : [];
    } catch {
        return [];
    }
}

function isProductSaved(id) {
    return getSavedProducts().includes(String(id));
}

function getProductById(id) {
    return marketItems.find(item => String(item.id) === String(id));
}

// =====================================
// LOADING
// =====================================

function showLoading() {
    if (loadingScreen) loadingScreen.style.display = "flex";
}

function hideLoading() {
    if (loadingScreen) loadingScreen.style.display = "none";
}

// =====================================
// LOAD MARKET
// =====================================

async function loadMarket() {
    if (loading || !marketContainer) return;

    loading = true;
    showLoading();

    try {
        let url = `${API_BASE_URL}/videos/market`;

        if (currentMarketType !== "all") {
            url += `?type=${encodeURIComponent(currentMarketType)}`;
        }

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Unable to load marketplace.");
        }

        const result = await response.json();

        marketItems = Array.isArray(result)
            ? result
            : Array.isArray(result.data)
                ? result.data
                : [];

        marketItems = marketItems.filter(item =>
            PAGE_TYPES.includes(item.type)
        );

        if (!marketItems.length) {
            marketContainer.innerHTML = `
                <div class="market-empty-state">
                    <div class="market-empty-icon">
                        <i class="bi bi-bag"></i>
                    </div>
                    <h2>No products found</h2>
                    <p>There are no products in this category yet.</p>
                </div>
            `;

            currentItem = null;
            hideLoading();
            loading = false;
            return;
        }

        currentItem = marketItems[0];
        renderMarket();

        if (marketFeed) {
            marketFeed.scrollTo({ top: 0, behavior: "instant" });
        }

    } catch (error) {
        console.error("Market loading error:", error);

        marketContainer.innerHTML = `
            <div class="market-empty-state">
                <div class="market-empty-icon">
                    <i class="bi bi-wifi-off"></i>
                </div>
                <h2>Unable to load marketplace</h2>
                <p>Please check your connection and try again.</p>
                <button class="market-retry-btn" onclick="loadMarket()">
                    Try again
                </button>
            </div>
        `;

    } finally {
        hideLoading();
        loading = false;
    }
}

// =====================================
// REFRESH
// =====================================

async function refreshMarket() {
    marketItems = [];
    currentItem = null;

    if (marketFeed) {
        marketFeed.scrollTo({ top: 0, behavior: "instant" });
    }

    await loadMarket();
}

// =====================================
// CATEGORY SWITCHING
// =====================================

document.querySelectorAll(".market-tab").forEach(button => {
    button.addEventListener("click", () => {
        document.querySelectorAll(".market-tab").forEach(tab => {
            tab.classList.remove("active-category");
        });

        button.classList.add("active-category");
        currentMarketType = button.dataset.type || "all";

        refreshMarket();
    });
});

// =====================================
// INITIALIZE
// =====================================

window.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".market-tab").forEach(tab => {
        tab.classList.toggle(
            "active-category",
            tab.dataset.type === currentMarketType
        );
    });

    loadMarket();
});

// =====================================
// RENDER MARKET
// =====================================

function renderMarket() {
    if (!marketContainer) return;

    marketContainer.innerHTML = "";

    marketItems.forEach(item => {
        const media = getProductMedia(item);

        if (!media.url) return;

        const card = document.createElement("article");
        card.className = "single-video";
        card.dataset.id = item.id;

        const avatar = escapeHTML(getAvatarUrl(item));
        const mediaURL = escapeHTML(media.url);
        const username = escapeHTML(item.creatorUsername || "Vindarr Seller");
        const title = escapeHTML(item.title || "Untitled product");
        const description = escapeHTML(item.context || "");
        const price = Number(item.price || 0).toLocaleString("en-NG");
        const comments = getCommentCount(item);
        const saved = isProductSaved(item.id);

        const mediaElement = media.isVideo
            ? `
                <video
                    class="market-video"
                    src="${mediaURL}"
                    autoplay
                    muted
                    loop
                    playsinline
                    preload="metadata"
                ></video>
            `
            : `
                <img
                    class="market-image ${media.isEbook ? "ebook-cover" : ""}"
                    src="${mediaURL}"
                    alt="${title}"
                    loading="lazy"
                >
            `;

        card.innerHTML = `
            ${mediaElement}

            <div class="market-media-shade"></div>

            <!-- TOP PRODUCT CONTROLS -->
            <div class="video-top">
                <button
                    class="top-circle"
                    type="button"
                    data-action="back"
                    aria-label="Go back"
                >
                    <i class="bi bi-arrow-left"></i>
                </button>

                <button
                    class="top-circle"
                    type="button"
                    data-action="more"
                    data-id="${escapeHTML(item.id)}"
                    aria-label="More product options"
                >
                    <i class="bi bi-three-dots"></i>
                </button>

                <div class="product-more-menu">
                    <button type="button" data-action="share" data-id="${escapeHTML(item.id)}">
                        <i class="bi bi-share"></i>
                        Share product
                    </button>

                    <button type="button" data-action="email" data-id="${escapeHTML(item.id)}">
                        <i class="bi bi-envelope"></i>
                        Email seller
                    </button>

                    <button type="button" data-action="open" data-id="${escapeHTML(item.id)}">
                        <i class="bi bi-box-arrow-up-right"></i>
                        View product
                    </button>
                </div>
            </div>

            <!-- RIGHT-SIDE ACTION RAIL -->
            <div class="video-actions">

                <div class="action-item">
                    <button
                        class="action-btn"
                        type="button"
                        data-action="comments"
                        data-id="${escapeHTML(item.id)}"
                        aria-label="Read reviews"
                    >
                        <i class="bi bi-chat-square-text"></i>
                    </button>
                    <span>${comments.toLocaleString()}</span>
                </div>

                <div class="action-item">
                    <button
                        class="action-btn ${saved ? "is-saved" : ""}"
                        type="button"
                        data-action="save"
                        data-id="${escapeHTML(item.id)}"
                        aria-label="Save product"
                    >
                        <i class="bi ${saved ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
                    </button>
                    <span>${saved ? "Saved" : "Save"}</span>
                </div>

                <div class="action-item">
                    <button
                        class="action-btn"
                        type="button"
                        data-action="share"
                        data-id="${escapeHTML(item.id)}"
                        aria-label="Share product"
                    >
                        <i class="bi bi-send"></i>
                    </button>
                    <span>Share</span>
                </div>

                <div class="action-item">
                    <button
                        class="action-btn"
                        type="button"
                        data-action="email"
                        data-id="${escapeHTML(item.id)}"
                        aria-label="Email seller"
                    >
                        <i class="bi bi-envelope"></i>
                    </button>
                    <span>Order</span>
                </div>

            </div>

            <!-- PRODUCT INFORMATION -->
            <div class="video-info">

                <div class="creator-row">

                    <img
                        class="creator-avatar"
                        src="${avatar}"
                        alt="${username}"
                        data-action="seller"
                        data-username="${username}"
                        onerror="this.src='https://i.pravatar.cc/150'"
                    >

                    <div class="creator-details">
                        <div class="creator-name">@${username}</div>
                        <div class="market-price">₦${price}</div>
                    </div>

                </div>

                <div class="video-description">

                    <strong>${title}</strong>

                    <div
                        class="description-text collapsed"
                        id="desc-${escapeHTML(item.id)}"
                    >${description}</div>

                    ${
                        description.length > 120
                            ? `
                                <button
                                    class="read-more"
                                    type="button"
                                    data-action="description"
                                    data-id="${escapeHTML(item.id)}"
                                >...more <i class="bi bi-chevron-down"></i></button>
                            `
                            : ""
                    }

                </div>

                <div class="product-purchase-row">

                    <div class="audio-pill">
                        <i class="bi bi-bag"></i>
                        <span>Vindarr Marketplace</span>
                    </div>

                    <button
                        class="follow-btn"
                        type="button"
                        data-action="buy"
                        data-id="${escapeHTML(item.id)}"
                    >
                        Buy Now
                        <i class="bi bi-arrow-up-right"></i>
                    </button>

                </div>

            </div>

            <!-- REVIEW BAR -->
            <div class="comment-bar">

                <button
                    class="comment-input"
                    type="button"
                    data-action="comments"
                    data-id="${escapeHTML(item.id)}"
                >
                    <i class="bi bi-chat"></i>
                    <span>Write a review...</span>
                </button>

                <button
                    class="send-btn"
                    type="button"
                    data-action="share"
                    data-id="${escapeHTML(item.id)}"
                    aria-label="Share product"
                >
                    <i class="bi bi-send"></i>
                </button>

            </div>
        `;

        marketContainer.appendChild(card);
    });

    setupObserver();
    updateCurrentProduct();
}

// =====================================
// PRODUCT ACTIONS
// =====================================

// BUY NOW
function buyNow(id) {
    window.location.href = `product.html?id=${encodeURIComponent(id)}`;
}

// REVIEWS
function openReviews(id) {
    window.location.href = `comments.html?video=${encodeURIComponent(id)}`;
}

// SAVE PRODUCT
function saveProduct(id) {
    const saved = getSavedProducts();
    const key = String(id);

    if (saved.includes(key)) {
        const updated = saved.filter(item => item !== key);
        localStorage.setItem("savedProducts", JSON.stringify(updated));
    } else {
        saved.push(key);
        localStorage.setItem("savedProducts", JSON.stringify(saved));
    }

    const card = document.querySelector(`.single-video[data-id="${CSS.escape(key)}"]`);
    const button = card?.querySelector('[data-action="save"]');
    const label = button?.nextElementSibling;

    if (button) {
        const isSaved = saved.includes(key);
        button.classList.toggle("is-saved", isSaved);
        button.innerHTML = `<i class="bi ${isSaved ? "bi-bookmark-fill" : "bi-bookmark"}"></i>`;
        if (label) label.textContent = isSaved ? "Saved" : "Save";
    }
}

// SHARE PRODUCT
async function shareProduct(id) {
    const url = `${window.location.origin}/product.html?id=${encodeURIComponent(id)}`;

    try {
        if (navigator.share) {
            await navigator.share({
                title: "Vindarr Marketplace",
                text: "Check out this product on Vindarr",
                url
            });
        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            alert("Product link copied");
        } else {
            window.prompt("Copy this product link:", url);
        }
    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Share error:", error);
        }
    }
}

// EMAIL SELLER
function emailSeller(email, productTitle, productId) {
    if (!email) {
        alert("This seller has not provided an email address.");
        return;
    }

    const subject = `Inquiry about ${productTitle || "your product"} on Vindarr`;

    const body = `Hello,

I found your "${productTitle || "product"}" on Vindarr and I would like to make an inquiry.

Product:
${productTitle || "N/A"}

Vindarr Product:
${window.location.origin}/product.html?id=${productId}

Please let me know more details.

Thank you.`;

    const mailto =
        `mailto:${email}` +
        `?subject=${encodeURIComponent(subject)}` +
        `&body=${encodeURIComponent(body)}`;

    window.location.href = mailto;
}

// SELLER PROFILE
function openSeller(username) {
    window.location.href = `profile.html?user=${encodeURIComponent(username)}`;
}

// READ MORE
function toggleDescription(id) {
    const text = document.getElementById(`desc-${id}`);
    if (!text) return;

    const button = text.nextElementSibling;
    const collapsed = text.classList.toggle("collapsed");

    if (button) {
        button.innerHTML = collapsed
            ? '...more <i class="bi bi-chevron-down"></i>'
            : 'Show less <i class="bi bi-chevron-up"></i>';
    }
}

// =====================================
// CLICK HANDLING
// =====================================

marketContainer?.addEventListener("click", event => {
    const control = event.target.closest("[data-action]");
    if (!control) return;

    const action = control.dataset.action;
    const id = control.dataset.id;
    const item = id ? getProductById(id) : null;

    switch (action) {
        case "back":
            history.back();
            break;

        case "more": {
            const card = control.closest(".single-video");
            const menu = card?.querySelector(".product-more-menu");

            document.querySelectorAll(".product-more-menu.active").forEach(openMenu => {
                if (openMenu !== menu) openMenu.classList.remove("active");
            });

            menu?.classList.toggle("active");
            break;
        }

        case "buy":
        case "open":
            buyNow(id);
            break;

        case "comments":
            openReviews(id);
            break;

        case "save":
            saveProduct(id);
            break;

        case "share":
            shareProduct(id);
            break;

        case "email":
            if (item) {
                emailSeller(item.creatorEmail, item.title, item.id);
            }
            break;

        case "seller":
            openSeller(control.dataset.username || "");
            break;

        case "description":
            toggleDescription(id);
            break;
    }
});

// Close open menus when tapping elsewhere
document.addEventListener("click", event => {
    if (event.target.closest(".product-more-menu, [data-action='more']")) return;

    document.querySelectorAll(".product-more-menu.active").forEach(menu => {
        menu.classList.remove("active");
    });
});

// =====================================
// VIDEO PLAY / PAUSE
// =====================================

marketContainer?.addEventListener("click", event => {
    if (!event.target.classList.contains("market-video")) return;

    const video = event.target;

    if (video.paused) {
        video.play().catch(() => {});
    } else {
        video.pause();
    }
});

// DOUBLE CLICK TO MUTE / UNMUTE
marketContainer?.addEventListener("dblclick", event => {
    if (!event.target.classList.contains("market-video")) return;

    event.target.muted = !event.target.muted;
});

// =====================================
// AUTOPLAY OBSERVER
// =====================================

function setupObserver() {
    if (observer) observer.disconnect();

    observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            const video = entry.target;

            if (!video.classList.contains("market-video")) return;

            if (entry.isIntersecting && !document.hidden) {
                video.play().catch(() => {});
            } else {
                video.pause();
            }
        });
    }, {
        root: marketFeed,
        threshold: 0.65
    });

    document.querySelectorAll(".market-video").forEach(video => {
        observer.observe(video);
    });
}

// =====================================
// CURRENT PRODUCT TRACKING
// =====================================

function updateCurrentProduct() {
    if (!marketFeed) return;

    const cards = document.querySelectorAll(".single-video");
    const feedRect = marketFeed.getBoundingClientRect();
    const center = feedRect.top + feedRect.height / 2;

    let nearestCard = null;
    let nearestDistance = Infinity;

    cards.forEach(card => {
        const rect = card.getBoundingClientRect();
        const cardCenter = rect.top + rect.height / 2;
        const distance = Math.abs(center - cardCenter);

        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestCard = card;
        }
    });

    if (nearestCard) {
        currentItem = getProductById(nearestCard.dataset.id);
    }
}

marketFeed?.addEventListener("scroll", updateCurrentProduct, { passive: true });

// =====================================
// PAGE VISIBILITY
// =====================================

document.addEventListener("visibilitychange", () => {
    document.querySelectorAll(".market-video").forEach(video => {
        if (document.hidden) {
            video.pause();
        } else {
            const rect = video.getBoundingClientRect();
            const visible = rect.bottom > 0 && rect.top < window.innerHeight;

            if (visible) video.play().catch(() => {});
        }
    });
});

// =====================================
// CLEANUP
// =====================================

window.addEventListener("beforeunload", () => {
    if (observer) observer.disconnect();
    clearTimeout(hideTimer);
});
