console.log("Vindarr Story Experience Loaded");

// =====================================================
// URL AND STATE
// =====================================================

const params = new URLSearchParams(window.location.search);

const storyId = params.get("id");

const token = localStorage.getItem("token");

let currentStory = null;
let expanded = false;
let loadingStory = false;

let currentLikeCount = 0;


// =====================================================
// ELEMENT HELPERS
// =====================================================

function storyElement(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const element = storyElement(id);

  if (element) {
    element.textContent = value ?? "";
  }
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function showStoryLoading(show) {
  const loader = storyElement("storyLoading");

  if (loader) {
    loader.hidden = !show;
  }
}

function showStoryError(message) {
  showStoryLoading(false);

  const error = storyElement("storyError");
  const page = storyElement("storyPage");

  if (page) {
    page.hidden = true;
  }

  if (error) {
    error.hidden = false;
  }

  setText(
    "storyErrorMessage",
    message || "This story may have been removed or is temporarily unavailable."
  );
}


// =====================================================
// DATE
// =====================================================

function formatDate(date) {
  if (!date) return "Recently published";

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) {
    return "Recently published";
  }

  return parsed.toLocaleDateString("en-NG", {
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}


// =====================================================
// READING TIME
// =====================================================

function calculateReadTime(content) {
  const words = String(content || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .length;

  return Math.max(1, Math.ceil(words / 220));
}


// =====================================================
// CURRENT USER
// =====================================================

function getStoryCurrentUser() {
  try {
    if (typeof getCurrentUser === "function") {
      return getCurrentUser();
    }

    const possibleKeys = [
      "user",
      "currentUser",
      "userData"
    ];

    for (const key of possibleKeys) {
      const value = localStorage.getItem(key);

      if (!value) continue;

      try {
        return JSON.parse(value);
      } catch {
        continue;
      }
    }

  } catch (error) {
    console.warn("Could not retrieve current user:", error);
  }

  return null;
}


// =====================================================
// LOAD STORY
// =====================================================

async function loadStory() {
  if (loadingStory) return;

  if (!storyId) {
    showStoryError("No story ID was provided.");
    return;
  }

  loadingStory = true;
  showStoryLoading(true);

  try {
    const headers = {
      Accept: "application/json"
    };

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(
      `${API_BASE_URL}/stories/${encodeURIComponent(storyId)}`,
      { headers }
    );

    if (!response.ok) {
      let message = "Unable to load this story.";

      try {
        const data = await response.json();
        message = data.message || message;
      } catch {
        // Keep fallback message.
      }

      throw new Error(message);
    }

    const story = await response.json();

    if (!story || !story.id) {
      throw new Error("The story could not be found.");
    }

    currentStory = story;

    renderStory(story);

  } catch (error) {
    console.error("Story loading failed:", error);

    showStoryError(error.message);

  } finally {
    loadingStory = false;
    showStoryLoading(false);
  }
}


// =====================================================
// STORY MEDIA
// =====================================================

function getStoryMediaType(story) {
  if (story.mediaType === "video" || story.videoUrl) {
    return "video";
  }

  return "image";
}

function getStoryMediaUrl(story) {
  if (getStoryMediaType(story) === "video") {
    return story.videoUrl || story.mediaUrl || "";
  }

  return (
    story.imageUrl ||
    story.image ||
    story.mediaUrl ||
    "https://images.unsplash.com/photo-1499750310107-5fef28a66643?q=80&w=1400&auto=format&fit=crop"
  );
}


// =====================================================
// STORY CONTENT FORMAT
// =====================================================

function formatStoryContent(content) {
  const paragraphs = String(content || "")
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean);

  if (!paragraphs.length) {
    return "<p>This story has no written content.</p>";
  }

  return paragraphs.map(paragraph => {
    const lines = paragraph
      .split("\n")
      .map(line => escapeHtml(line))
      .join("<br>");

    return `<p>${lines}</p>`;
  }).join("");
}


// =====================================================
// RENDER STORY
// =====================================================

function renderStory(story) {
  if (!story) return;

  const page = storyElement("storyPage");

  if (page) {
    page.hidden = false;
  }

  const title = story.title || "Untitled story";

  const username =
    story.username ||
    story.user?.username ||
    "creator";

  const avatar =
    story.avatar ||
    story.user?.avatar ||
    "https://i.pravatar.cc/200";

  const mediaType = getStoryMediaType(story);
  const mediaUrl = getStoryMediaUrl(story);

  const content = story.content || "";

  const readTime = calculateReadTime(content);

  // -----------------------------------------------
  // HERO MEDIA
  // -----------------------------------------------

  const heroImage = storyElement("storyHeroImage");
  const heroVideo = storyElement("storyHeroVideo");

  if (heroImage && heroVideo) {
    heroImage.hidden = true;
    heroVideo.hidden = true;

    heroVideo.pause();
    heroVideo.removeAttribute("src");
    heroVideo.load();

    if (mediaType === "video" && mediaUrl) {
      heroVideo.src = mediaUrl;
      heroVideo.hidden = false;

      heroVideo.load();

      heroVideo.play().catch(() => {});
    } else {
      heroImage.src = mediaUrl;
      heroImage.hidden = false;
    }
  }

  // -----------------------------------------------
  // AUTHOR
  // -----------------------------------------------

  const authorAvatar = storyElement("storyAuthorAvatar");

  if (authorAvatar) {
    authorAvatar.src = avatar;
    authorAvatar.onerror = () => {
      authorAvatar.src = "https://i.pravatar.cc/200";
    };
  }

  const footerAvatar = storyElement("storyFooterAvatar");

  if (footerAvatar) {
    footerAvatar.src = avatar;
    footerAvatar.onerror = () => {
      footerAvatar.src = "https://i.pravatar.cc/200";
    };
  }

  setText("storyAuthorName", `@${username}`);
  setText("storyFooterName", `@${username}`);

  // -----------------------------------------------
  // TITLE
  // -----------------------------------------------

  document.title = `${title} | Vindarr`;

  setText("storyTitle", title);

  // -----------------------------------------------
  // DATE AND READING TIME
  // -----------------------------------------------

  const formattedDate = formatDate(story.createdAt);

  setText(
    "storyMeta",
    `${formattedDate} · ${readTime} min read`
  );

  setText(
    "storyReadingTime",
    `${readTime} min read`
  );

  setText(
    "storyDate",
    formattedDate
  );

  // -----------------------------------------------
  // ARTICLE BODY
  // -----------------------------------------------

  const body = storyElement("storyBody");

  if (body) {
    body.innerHTML = formatStoryContent(content);

    expanded = false;

    const readMoreButton = storyElement("storyReadMore");

    if (content.length > 1200) {
      body.classList.add("collapsed");

      if (readMoreButton) {
        readMoreButton.hidden = false;
        readMoreButton.classList.remove("expanded");

        readMoreButton.innerHTML = `
          <span>Continue reading</span>
          <i class="bi bi-arrow-down"></i>
        `;
      }

    } else {
      body.classList.remove("collapsed");

      if (readMoreButton) {
        readMoreButton.hidden = true;
      }
    }
  }

  // -----------------------------------------------
  // LIKE COUNT
  // -----------------------------------------------

  currentLikeCount = Number(story.likesCount || 0);

  setText("storyLikeCount", currentLikeCount);

  // -----------------------------------------------
  // SAVED STATE
  // -----------------------------------------------

  updateSavedState();

  // -----------------------------------------------
  // OWNER CONTROLS
  // -----------------------------------------------

  checkStoryOwnership(story);

  // -----------------------------------------------
  // INITIAL PROGRESS
  // -----------------------------------------------

  updateReadingProgress();
}


// =====================================================
// READ MORE / READ LESS
// =====================================================

function toggleStoryContent() {
  const body = storyElement("storyBody");
  const button = storyElement("storyReadMore");

  if (!body || !button) return;

  expanded = !expanded;

  if (expanded) {
    body.classList.remove("collapsed");

    button.classList.add("expanded");

    button.innerHTML = `
      <span>Show less</span>
      <i class="bi bi-arrow-up"></i>
    `;

  } else {
    body.classList.add("collapsed");

    button.classList.remove("expanded");

    button.innerHTML = `
      <span>Continue reading</span>
      <i class="bi bi-arrow-down"></i>
    `;

    body.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }

  updateReadingProgress();
}


// =====================================================
// OWNER CONTROLS
// =====================================================

function checkStoryOwnership(story) {
  const currentUser = getStoryCurrentUser();

  const editButton = storyElement("editStoryBtn");
  const deleteButton = storyElement("deleteStoryBtn");

  if (!editButton || !deleteButton) return;

  const currentUserId =
    currentUser?.id ||
    currentUser?.userId;

  const storyUserId =
    story.userId ||
    story.user?.id;

  const isOwner =
    currentUserId &&
    storyUserId &&
    String(currentUserId) === String(storyUserId);

  editButton.hidden = !isOwner;
  deleteButton.hidden = !isOwner;
}


// =====================================================
// STORY MENU
// =====================================================

function toggleStoryMenu() {
  const menu = storyElement("storyMenu");

  if (!menu) return;

  menu.classList.toggle("show");
}

function closeStoryMenu() {
  storyElement("storyMenu")?.classList.remove("show");
}


// =====================================================
// EDIT STORY
// =====================================================

async function editCurrentStory() {
  if (!currentStory) return;

  if (!token) {
    window.location.href = "login.html";
    return;
  }

  const title = prompt(
    "Edit story title",
    currentStory.title || ""
  );

  if (title === null) return;

  const content = prompt(
    "Edit story content",
    currentStory.content || ""
  );

  if (content === null) return;

  if (!title.trim() || !content.trim()) {
    alert("Title and story content cannot be empty.");
    return;
  }

  closeStoryMenu();

  try {
    const response = await fetch(
      `${API_BASE_URL}/stories/${encodeURIComponent(storyId)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim()
        })
      }
    );

    if (!response.ok) {
      throw new Error("Unable to update story.");
    }

    alert("Story updated successfully.");

    await loadStory();

  } catch (error) {
    console.error("Story update failed:", error);
    alert(error.message || "Unable to update story.");
  }
}


// =====================================================
// DELETE STORY
// =====================================================

async function deleteCurrentStory() {
  if (!currentStory) return;

  if (!token) {
    window.location.href = "login.html";
    return;
  }

  const confirmed = confirm(
    "Are you sure you want to delete this story? This action cannot be undone."
  );

  if (!confirmed) return;

  closeStoryMenu();

  try {
    const response = await fetch(
      `${API_BASE_URL}/stories/${encodeURIComponent(storyId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (!response.ok) {
      throw new Error("Unable to delete story.");
    }

    window.location.href = "stories.html";

  } catch (error) {
    console.error("Story deletion failed:", error);

    alert(error.message || "Unable to delete story.");
  }
}


// =====================================================
// LIKE STORY
// =====================================================

async function likeStory(id) {
  if (!id) return;

  if (!token) {
    window.location.href = "login.html";
    return;
  }

  const button = storyElement("storyLikeBtn");

  if (button) {
    button.disabled = true;
  }

  try {
    const response = await fetch(
      `${API_BASE_URL}/stories/${encodeURIComponent(id)}/like`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (!response.ok) {
      throw new Error("Unable to like this story.");
    }

    const result = await response.json().catch(() => ({}));

    if (typeof result.likesCount === "number") {
      currentLikeCount = result.likesCount;
      setText("storyLikeCount", currentLikeCount);
    } else {
      await loadStory();
    }

    if (button) {
      button.classList.toggle("liked");

      const icon = button.querySelector("i");

      if (icon) {
        icon.className = button.classList.contains("liked")
          ? "bi bi-heart-fill"
          : "bi bi-heart";
      }
    }

  } catch (error) {
    console.error("Story like failed:", error);
    alert(error.message || "Unable to like story.");
  } finally {
    if (button) {
      button.disabled = false;
    }
  }
}


// =====================================================
// SAVE STORY
// =====================================================

function getSavedStories() {
  try {
    const saved = JSON.parse(
      localStorage.getItem("savedStories") || "[]"
    );

    return Array.isArray(saved) ? saved.map(String) : [];

  } catch {
    return [];
  }
}

function updateSavedState() {
  const saved = getSavedStories();

  const isSaved = saved.includes(String(storyId));

  const button = storyElement("storySaveBtn");
  const label = storyElement("storySaveLabel");

  if (button) {
    button.classList.toggle("saved", isSaved);

    button.innerHTML = `
      <i class="bi ${isSaved ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
    `;
  }

  if (label) {
    label.textContent = isSaved ? "Saved" : "Save";
  }
}

function saveStory(id) {
  if (!id) return;

  const storyIdString = String(id);

  let saved = getSavedStories();

  if (saved.includes(storyIdString)) {
    saved = saved.filter(item => item !== storyIdString);
  } else {
    saved.push(storyIdString);
  }

  localStorage.setItem(
    "savedStories",
    JSON.stringify(saved)
  );

  updateSavedState();
}


// =====================================================
// COMMENTS
// =====================================================

function openComments() {
  if (!storyId) return;

  window.location.href =
    `comments.html?story=${encodeURIComponent(storyId)}`;
}


// =====================================================
// SHARE
// =====================================================

async function shareCurrentStory() {
  if (!currentStory) return;

  const url = new URL(
    "story.html",
    window.location.href
  );

  url.searchParams.set("id", storyId);

  const shareData = {
    title: currentStory.title || "Vindarr Story",
    text: "Discover this story on Vindarr.",
    url: url.toString()
  };

  try {
    if (navigator.share) {
      await navigator.share(shareData);
      return;
    }

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareData.url);

      alert("Story link copied.");

      return;
    }

    const temporaryInput = document.createElement("textarea");

    temporaryInput.value = shareData.url;

    temporaryInput.style.position = "fixed";
    temporaryInput.style.opacity = "0";

    document.body.appendChild(temporaryInput);

    temporaryInput.select();

    const copied = document.execCommand("copy");

    temporaryInput.remove();

    if (copied) {
      alert("Story link copied.");
    } else {
      prompt("Copy this story link:", shareData.url);
    }

  } catch (error) {
    if (error.name !== "AbortError") {
      console.error("Story sharing failed:", error);
    }
  }
}


// =====================================================
// READING PROGRESS
// =====================================================

function updateReadingProgress() {
  const progress = storyElement("storyProgressBar");

  if (!progress) return;

  const documentHeight =
    document.documentElement.scrollHeight;

  const viewportHeight = window.innerHeight;

  const scrollableHeight =
    documentHeight - viewportHeight;

  if (scrollableHeight <= 0) {
    progress.style.width = "100%";
    return;
  }

  const scrollPosition =
    window.scrollY || window.pageYOffset;

  const percentage = Math.min(
    100,
    Math.max(
      0,
      (scrollPosition / scrollableHeight) * 100
    )
  );

  progress.style.width = `${percentage}%`;
}


// =====================================================
// CLOSE MENU WHEN CLICKING OUTSIDE
// =====================================================

document.addEventListener("click", event => {
  const menu = storyElement("storyMenu");

  const wrapper = document.querySelector(".story-menu-wrapper");

  if (
    menu &&
    wrapper &&
    !wrapper.contains(event.target)
  ) {
    menu.classList.remove("show");
  }
});


// =====================================================
// KEYBOARD
// =====================================================

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeStoryMenu();
  }
});


// =====================================================
// SCROLL LISTENERS
// =====================================================

window.addEventListener(
  "scroll",
  updateReadingProgress,
  { passive: true }
);

window.addEventListener(
  "resize",
  updateReadingProgress
);


// =====================================================
// INITIALIZE
// =====================================================

document.addEventListener("DOMContentLoaded", () => {
  loadStory();
});