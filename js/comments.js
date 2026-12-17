
/* =========================================================
   VINDARR COMMENTS
   Nested replies, ownership, soft deletion and threads
========================================================= */

'use strict';


// =========================================================
// PAGE PARAMETERS
// =========================================================

const params = new URLSearchParams(window.location.search);

const videoId = params.get('video');
const storyId = params.get('story');

let token = localStorage.getItem('token');

const COMMENTS_BASE = String(API_BASE_URL || '').replace(/\/+$/, '');


// =========================================================
// STATE
// =========================================================

let comments = [];
let replyingTo = null;
let currentUserId = null;
let loadingComments = false;
let sendingComment = false;


// =========================================================
// DOM
// =========================================================

const commentsList = document.getElementById('commentsList');
const commentCount = document.getElementById('commentCount');
const commentInput = document.getElementById('commentInput');
const sendCommentBtn = document.getElementById('sendCommentBtn');


// =========================================================
// JWT USER ID
// =========================================================

function getCurrentUserId() {
  if (!token) return null;

  try {
    const parts = token.split('.');

    if (parts.length !== 3) return null;

    const base64 = parts[1]
      .replace(/-/g, '+')
      .replace(/_/g, '/');

    const padded = base64.padEnd(
      Math.ceil(base64.length / 4) * 4,
      '='
    );

    const payload = JSON.parse(
      decodeURIComponent(
        atob(padded)
          .split('')
          .map(char =>
            '%' + char.charCodeAt(0)
              .toString(16)
              .padStart(2, '0')
          )
          .join('')
      )
    );

    const id =
      payload.userId ??
      payload.id ??
      payload.sub;

    const parsed = Number(id);

    return Number.isInteger(parsed) && parsed > 0
      ? parsed
      : null;

  } catch (error) {
    console.warn('Unable to identify current user from token.');
    return null;
  }
}

currentUserId = getCurrentUserId();


// =========================================================
// API HEADERS
// =========================================================

function getHeaders() {
  return token
    ? {
        Authorization: `Bearer ${token}`
      }
    : {};
}


// =========================================================
// LOAD COMMENTS
// =========================================================

async function loadComments() {
  if (!commentsList || loadingComments) return;

  loadingComments = true;

  commentsList.innerHTML = `
    <div class="comments-loading">
      <div class="loading-spinner"></div>
      <p>Loading conversation...</p>
    </div>
  `;

  try {
    let url = '';

    if (storyId) {
      url = `${COMMENTS_BASE}/comments/story/${encodeURIComponent(storyId)}`;
    } else if (videoId) {
      url = `${COMMENTS_BASE}/comments/video/${encodeURIComponent(videoId)}`;
    } else {
      renderEmptyState(
        'Nothing to comment on',
        'Open a video or story to join the conversation.'
      );

      updateCount(0);
      return;
    }

    const response = await fetch(url, {
      method: 'GET',
      headers: getHeaders()
    });

    if (!response.ok) {
      throw new Error('Failed to load comments.');
    }

    const data = await response.json();

    comments = Array.isArray(data)
      ? data
      : Array.isArray(data?.data)
        ? data.data
        : [];

    renderComments(comments);

  } catch (error) {
    console.error('Load comments error:', error);

    commentsList.innerHTML = `
      <div class="empty-comments">
        <div class="empty-comments-icon">
          <i class="bi bi-exclamation-circle"></i>
        </div>

        <h3>Unable to load comments</h3>

        <p>Please check your connection and try again.</p>

        <button
          type="button"
          class="comment-reply-btn"
          data-action="reload"
          style="margin-top:16px;"
        >
          <i class="bi bi-arrow-clockwise"></i>
          Try again
        </button>
      </div>
    `;

  } finally {
    loadingComments = false;
  }
}


// =========================================================
// UPDATE COMMENT COUNT
// =========================================================

function updateCount(count) {
  if (!commentCount) return;

  commentCount.textContent = Number(count) || 0;
}


// =========================================================
// BUILD NESTED COMMENT TREE
// =========================================================

function buildCommentTree(allComments) {
  const map = new Map();

  const roots = [];

  // Create a node for every comment.
  allComments.forEach(comment => {
    map.set(String(comment.id), {
      ...comment,
      children: []
    });
  });

  // Attach replies to their direct parents.
  allComments.forEach(comment => {
    const node = map.get(String(comment.id));

    if (comment.parentId !== null &&
        comment.parentId !== undefined &&
        String(comment.parentId) !== '') {

      const parent = map.get(String(comment.parentId));

      if (parent && parent !== node) {
        parent.children.push(node);
      } else {
        // Parent missing: keep this comment visible.
        roots.push(node);
      }

    } else {
      roots.push(node);
    }
  });

  return roots;
}


// =========================================================
// RENDER COMMENTS
// =========================================================

function renderComments(allComments) {
  if (!commentsList) return;

  updateCount(allComments.length);

  if (!allComments.length) {
    renderEmptyState(
      'No comments yet',
      'Start the conversation. Be the first to share your thoughts.'
    );

    return;
  }

  const tree = buildCommentTree(allComments);

  commentsList.innerHTML = tree
    .map(comment => renderCommentThread(comment, 0))
    .join('');
}


// =========================================================
// RENDER EMPTY STATE
// =========================================================

function renderEmptyState(title, description) {
  if (!commentsList) return;

  commentsList.innerHTML = `
    <div class="empty-comments">

      <div class="empty-comments-icon">
        <i class="bi bi-chat-heart"></i>
      </div>

      <h3>${escapeHtml(title)}</h3>

      <p>${escapeHtml(description)}</p>

    </div>
  `;
}


// =========================================================
// RENDER COMMENT THREAD
// =========================================================

function renderCommentThread(comment, depth = 0) {
  const isReply = depth > 0;

  const children = Array.isArray(comment.children)
    ? comment.children
    : [];

  const childHtml = children.length
    ? `
      <div class="comment-replies">
        ${children
          .map(child =>
            renderCommentThread(child, depth + 1)
          )
          .join('')}
      </div>
    `
    : '';

  return `
    <div
      class="comment-thread"
      data-thread-id="${escapeHtml(comment.id)}"
    >

      ${renderSingleComment(comment, isReply)}

      ${childHtml}

    </div>
  `;
}


// =========================================================
// COMMENT OWNERSHIP
// =========================================================

function isOwnComment(comment) {
  if (!currentUserId) return false;

  const authorId =
    comment.author?.id ??
    comment.author?.userId ??
    comment.user?.id ??
    comment.user?.userId;

  return Number(authorId) === currentUserId;
}


// =========================================================
// RENDER SINGLE COMMENT
// =========================================================

function renderSingleComment(comment, isReply = false) {
  const author =
    comment.author ||
    comment.user ||
    {};

  const username =
    author.username ||
    author.name ||
    'User';

  const avatar = normalizeAvatar(
    author.avatar
  );

  const message =
    comment.isDeleted
      ? 'This comment was deleted'
      : comment.text || comment.content || '';

  const deleted = Boolean(comment.isDeleted);

  const own = isOwnComment(comment);

  const createdAt =
    comment.createdAt ||
    comment.created_at;

  const replyButton = !deleted
    ? `
      <button
        type="button"
        class="comment-reply-btn"
        data-action="reply"
        data-comment-id="${escapeHtml(comment.id)}"
        data-username="${escapeHtml(username)}"
      >
        <i class="bi bi-reply"></i>
        Reply
      </button>
    `
    : '';

  const deleteButton = own && !deleted
    ? `
      <button
        type="button"
        class="comment-delete-btn"
        data-action="delete"
        data-comment-id="${escapeHtml(comment.id)}"
      >
        <i class="bi bi-trash3"></i>
        Delete
      </button>
    `
    : '';

  return `
    <article
      class="
        comment-card
        ${isReply ? 'comment-reply' : ''}
        ${deleted ? 'comment-deleted' : ''}
      "
      data-comment-id="${escapeHtml(comment.id)}"
    >

      <img
        class="comment-avatar"
        src="${escapeHtml(avatar)}"
        alt=""
        loading="lazy"
        onerror="this.onerror=null;this.src='https://i.pravatar.cc/100';"
      >

      <div class="comment-body">

        <div class="comment-topline">

          <div class="comment-user">
            ${deleted ? 'Deleted user' : '@' + escapeHtml(username)}
          </div>

        </div>

        <div class="${deleted ? 'comment-deleted-text' : 'comment-text'}">
          ${escapeHtml(message)}
        </div>

        <div class="comment-actions-row">

          <span class="comment-time">
            ${escapeHtml(formatCommentTime(createdAt))}
          </span>

          ${replyButton}

          ${deleteButton}

        </div>

      </div>

    </article>
  `;
}


// =========================================================
// START REPLY
// =========================================================

function startReply(commentId, username) {
  const comment = comments.find(
    item => String(item.id) === String(commentId)
  );

  if (!comment) {
    console.warn('Comment not found:', commentId);
    return;
  }

  if (comment.isDeleted) {
    return;
  }

  replyingTo = {
    id: comment.id,
    username:
      username ||
      comment.author?.username ||
      comment.user?.username ||
      'User'
  };

  showReplyIndicator();

  if (commentInput) {
    commentInput.placeholder =
      `Reply to @${replyingTo.username}`;

    commentInput.focus();
  }

  document
    .querySelector('.comment-composer')
    ?.scrollIntoView({
      behavior: 'smooth',
      block: 'end'
    });
}


// =========================================================
// CANCEL REPLY
// =========================================================

function cancelReply() {
  replyingTo = null;

  hideReplyIndicator();

  if (commentInput) {
    commentInput.placeholder = 'Add a comment...';
  }
}


// =========================================================
// SHOW REPLY INDICATOR
// =========================================================

function showReplyIndicator() {
  if (!commentInput) return;

  let indicator = document.getElementById(
    'replyingIndicator'
  );

  if (!indicator) {
    indicator = document.createElement('div');

    indicator.id = 'replyingIndicator';
    indicator.className = 'replying-indicator';

    const composerInner = document.querySelector(
      '.composer-inner'
    );

    composerInner?.parentNode?.insertBefore(
      indicator,
      composerInner
    );
  }

  indicator.innerHTML = `
    <span>
      <i class="bi bi-reply-fill"></i>
      Replying to
      <strong>
        @${escapeHtml(replyingTo?.username || 'User')}
      </strong>
    </span>

    <button
      type="button"
      data-action="cancel-reply"
      aria-label="Cancel reply"
    >
      <i class="bi bi-x-lg"></i>
    </button>
  `;

  indicator.classList.add('visible');
}


// =========================================================
// HIDE REPLY INDICATOR
// =========================================================

function hideReplyIndicator() {
  document
    .getElementById('replyingIndicator')
    ?.classList.remove('visible');
}


// =========================================================
// SUBMIT COMMENT OR REPLY
// =========================================================

async function submitComment() {
  if (!commentInput || sendingComment) return;

  const text = commentInput.value.trim();

  if (!text) return;

  if (!token) {
    window.location.href = 'login.html';
    return;
  }

  if (text.length > 5000) {
    alert('Your comment is too long.');
    return;
  }

  if (!videoId && !storyId) {
    alert('Nothing to comment on.');
    return;
  }

  sendingComment = true;

  updateSendButton();

  try {
    const body = {
      text,

      ...(storyId
        ? { storyId: Number(storyId) }
        : { videoId: Number(videoId) }),

      ...(replyingTo?.id
        ? { parentId: Number(replyingTo.id) }
        : {})
    };

    const response = await fetch(
      `${COMMENTS_BASE}/comments`,
      {
        method: 'POST',

        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },

        body: JSON.stringify(body)
      }
    );

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        data?.message || 'Unable to post comment.'
      );
    }

    commentInput.value = '';

    cancelReply();

    autoResizeInput();

    await loadComments();

    commentsList?.scrollTo?.({
      top: commentsList.scrollHeight,
      behavior: 'smooth'
    });

  } catch (error) {
    console.error('Submit comment error:', error);

    alert(
      error.message || 'Unable to post comment.'
    );

  } finally {
    sendingComment = false;
    updateSendButton();
  }
}


// =========================================================
// DELETE COMMENT
// =========================================================

async function deleteComment(commentId) {
  if (!token) {
    window.location.href = 'login.html';
    return;
  }

  const comment = comments.find(
    item => String(item.id) === String(commentId)
  );

  if (!comment || !isOwnComment(comment)) {
    alert('You can only delete your own comments.');
    return;
  }

  if (comment.isDeleted) return;

  const confirmed = window.confirm(
    'Delete this comment? Any replies from other users will remain in the conversation.'
  );

  if (!confirmed) return;

  try {
    const response = await fetch(
      `${COMMENTS_BASE}/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'DELETE',

        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        data?.message || 'Unable to delete comment.'
      );
    }

    // If the user was replying to the deleted comment,
    // return the composer to normal mode.
    if (
      replyingTo &&
      String(replyingTo.id) === String(commentId)
    ) {
      cancelReply();
    }

    await loadComments();

  } catch (error) {
    console.error('Delete comment error:', error);

    alert(
      error.message || 'Unable to delete comment.'
    );
  }
}


// =========================================================
// SEND BUTTON STATE
// =========================================================

function updateSendButton() {
  if (!sendCommentBtn || !commentInput) return;

  const hasText = commentInput.value.trim().length > 0;

  sendCommentBtn.disabled =
    !hasText || sendingComment;

  sendCommentBtn.innerHTML = sendingComment
    ? '<i class="bi bi-arrow-repeat"></i>'
    : '<i class="bi bi-arrow-up"></i>';
}


// =========================================================
// TEXTAREA AUTO RESIZE
// =========================================================

function autoResizeInput() {
  if (!commentInput) return;

  commentInput.style.height = 'auto';

  commentInput.style.height =
    Math.min(commentInput.scrollHeight, 130) + 'px';

  updateSendButton();
}


// =========================================================
// EVENT DELEGATION
// =========================================================

commentsList?.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');

  if (!button) return;

  const action = button.dataset.action;

  if (action === 'reply') {
    startReply(
      button.dataset.commentId,
      button.dataset.username
    );
  }

  if (action === 'delete') {
    deleteComment(
      button.dataset.commentId
    );
  }

  if (action === 'reload') {
    loadComments();
  }
});


// =========================================================
// COMPOSER EVENTS
// =========================================================

sendCommentBtn?.addEventListener(
  'click',
  submitComment
);

commentInput?.addEventListener(
  'input',
  autoResizeInput
);

commentInput?.addEventListener(
  'keydown',
  event => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.isComposing
    ) {
      event.preventDefault();
      submitComment();
    }
  }
);


// =========================================================
// REPLY INDICATOR EVENTS
// =========================================================

document.addEventListener('click', event => {
  const button = event.target.closest(
    '[data-action="cancel-reply"]'
  );

  if (button) {
    cancelReply();
  }
});


// =========================================================
// ESCAPE KEY
// =========================================================

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && replyingTo) {
    cancelReply();
  }
});


// =========================================================
// SAFE HTML
// =========================================================

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}


// =========================================================
// AVATAR
// =========================================================

function normalizeAvatar(avatar) {
  const fallback = 'https://i.pravatar.cc/100';

  if (typeof avatar !== 'string') {
    return fallback;
  }

  const value = avatar.trim();

  if (!value) return fallback;

  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  if (value.startsWith('/')) {
    return COMMENTS_BASE + value;
  }

  return COMMENTS_BASE + '/' + value;
}


// =========================================================
// COMMENT TIME
// =========================================================

function formatCommentTime(date) {
  if (!date) return '';

  const created = new Date(date);

  if (Number.isNaN(created.getTime())) {
    return '';
  }

  const seconds = Math.max(
    0,
    Math.floor(
      (Date.now() - created.getTime()) / 1000
    )
  );

  if (seconds < 60) return 'now';

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours}h`;

  const days = Math.floor(hours / 24);

  if (days < 7) return `${days}d`;

  return created.toLocaleDateString();
}


// =========================================================
// GLOBAL FUNCTIONS
// =========================================================

window.submitComment = submitComment;
window.startReply = startReply;
window.cancelReply = cancelReply;
window.deleteComment = deleteComment;


// =========================================================
// INITIALIZE
// =========================================================

loadComments();
