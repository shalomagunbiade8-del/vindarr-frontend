
/* =========================================================
   VINDARR JOBS — PROTECTED CV VIEWER
   Retrieves a talent CV through the authenticated backend.

   Endpoint:
   GET /jobs/:id/cv

   Query:
   cv-viewer.html?jobId=123
========================================================= */

'use strict';

/* =========================================================
   CONFIGURATION
========================================================= */

const CV_API_BASE =
  (typeof window.API_BASE_URL === 'string' &&
    window.API_BASE_URL.trim())
    ? window.API_BASE_URL.trim().replace(/\/+$/, '')
    : 'https://vindarr-backend.onrender.com';

const CV_JOBS_ENDPOINT = `${CV_API_BASE}/jobs`;

/*
 * Add your actual login token key here if it is different.
 * The script also checks common Vindarr token key names.
 */
const TOKEN_STORAGE_KEYS = [
  'token',
  'accessToken',
  'access_token',
  'authToken',
  'auth_token',
  'vindarrToken',
  'vindarr_token',
  'jwt',
  'userToken'
];

let cvBlobUrl = null;
let cvAbortController = null;
let cvRequestNumber = 0;

/* =========================================================
   DOM ELEMENTS
========================================================= */

const cvLoading = document.getElementById('cvLoading');
const cvError = document.getElementById('cvError');
const cvErrorTitle = document.getElementById('cvErrorTitle');
const cvErrorMessage = document.getElementById('cvErrorMessage');
const cvPdfContainer = document.getElementById('cvPdfContainer');
const cvPdfFrame = document.getElementById('cvPdfFrame');
const cvDocumentStatus = document.getElementById('cvDocumentStatus');

const retryCvBtn = document.getElementById('retryCvBtn');
const reloadCvBtn = document.getElementById('reloadCvBtn');

/* =========================================================
   JOB ID
========================================================= */

function getJobId() {
  const params = new URLSearchParams(window.location.search);

  return (
    params.get('jobId') ||
    params.get('id') ||
    ''
  ).trim();
}

/* =========================================================
   TOKEN EXTRACTION
========================================================= */

function extractToken(value) {
  if (!value) {
    return null;
  }

  if (typeof value !== 'string') {
    if (typeof value === 'object') {
      return (
        value.accessToken ||
        value.access_token ||
        value.token ||
        value.jwt ||
        null
      );
    }

    return null;
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return null;
  }

  /*
   * Some applications store the token as a JSON string,
   * for example:
   * {"accessToken":"..."}
   */
  try {
    const parsed = JSON.parse(trimmed);

    if (typeof parsed === 'string') {
      return parsed.trim() || null;
    }

    if (parsed && typeof parsed === 'object') {
      return (
        parsed.accessToken ||
        parsed.access_token ||
        parsed.token ||
        parsed.jwt ||
        null
      );
    }
  } catch {
    // It is not JSON. Treat it as a plain token.
  }

  return trimmed;
}

function getStoredToken() {
  /*
   * Check explicitly configured common token keys first.
   */
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of TOKEN_STORAGE_KEYS) {
      try {
        const value = extractToken(storage.getItem(key));

        if (value) {
          return value;
        }
      } catch (error) {
        console.warn(`Unable to read token key "${key}".`, error);
      }
    }
  }

  /*
   * Fallback: inspect other storage keys containing
   * "token" or "auth", but only return recognizable
   * token values.
   */
  for (const storage of [localStorage, sessionStorage]) {
    try {
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);

        if (!key) {
          continue;
        }

        if (!/(token|auth)/i.test(key)) {
          continue;
        }

        const value = extractToken(storage.getItem(key));

        if (value) {
          return value;
        }
      }
    } catch (error) {
      console.warn('Unable to inspect authentication storage.', error);
    }
  }

  return null;
}

/* =========================================================
   UI HELPERS
========================================================= */

function showLoading(message = 'Retrieving protected document...') {
  cvLoading.classList.remove('hidden');
  cvError.classList.add('hidden');
  cvPdfContainer.classList.add('hidden');

  cvDocumentStatus.textContent = message;
}

function showError(title, message) {
  cvLoading.classList.add('hidden');
  cvPdfContainer.classList.add('hidden');
  cvError.classList.remove('hidden');

  cvErrorTitle.textContent = title;
  cvErrorMessage.textContent = message;
  cvDocumentStatus.textContent = 'Document unavailable';
}

function showPdf() {
  cvLoading.classList.add('hidden');
  cvError.classList.add('hidden');
  cvPdfContainer.classList.remove('hidden');

  cvDocumentStatus.textContent = 'CV document loaded';
}

function releasePreviousBlob() {
  if (cvBlobUrl) {
    URL.revokeObjectURL(cvBlobUrl);
    cvBlobUrl = null;
  }

  cvPdfFrame.src = 'about:blank';
}

/* =========================================================
   ERROR RESPONSE HANDLING
========================================================= */

async function getErrorMessage(response) {
  let message = '';

  try {
    const contentType =
      response.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      const data = await response.json();

      message =
        data.message ||
        data.error ||
        '';
    } else {
      message = await response.text();
    }
  } catch {
    message = '';
  }

  if (Array.isArray(message)) {
    message = message.join(', ');
  }

  if (typeof message !== 'string') {
    message = '';
  }

  return message.trim();
}

/* =========================================================
   LOAD PROTECTED CV
========================================================= */

async function loadTalentCV() {
  const requestNumber = ++cvRequestNumber;
  const jobId = getJobId();

  if (!jobId) {
    showError(
      'Invalid CV link',
      'No job or talent profile ID was provided. Return to Jobs and open the CV again.'
    );
    return;
  }

  const token = getStoredToken();

  if (!token) {
    showError(
      'Login required',
      'Your Vindarr login session could not be found. Please sign in again and reopen this CV.'
    );
    return;
  }

  /*
   * Cancel an earlier request if the user reloads.
   */
  if (cvAbortController) {
    cvAbortController.abort();
  }

  cvAbortController = new AbortController();

  releasePreviousBlob();

  showLoading();

  if (retryCvBtn) {
    retryCvBtn.disabled = true;
  }

  if (reloadCvBtn) {
    reloadCvBtn.disabled = true;
  }

  try {
    const response = await fetch(
      `${CV_JOBS_ENDPOINT}/${encodeURIComponent(jobId)}/cv`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/pdf'
        },
        credentials: 'omit',
        cache: 'no-store',
        signal: cvAbortController.signal
      }
    );

    /*
     * Ignore results from an older request.
     */
    if (requestNumber !== cvRequestNumber) {
      return;
    }

    if (response.status === 401) {
      showError(
        'Session expired',
        'Your Vindarr session has expired. Sign in again, then reopen the talent CV.'
      );
      return;
    }

    if (response.status === 403) {
      showError(
        'Access denied',
        'You are not authorized to view this CV. Please sign in with an eligible Vindarr account.'
      );
      return;
    }

    if (response.status === 404) {
      showError(
        'CV not found',
        'This talent profile does not have an available protected CV document.'
      );
      return;
    }

    if (!response.ok) {
      const serverMessage = await getErrorMessage(response);

      showError(
        'Unable to load CV',
        serverMessage ||
          `The server returned an error (${response.status}). Please try again.`
      );
      return;
    }

    const contentType =
      response.headers.get('content-type') || '';

    /*
     * Do not display an HTML or JSON error page as a PDF.
     */
    if (
      !contentType.toLowerCase().includes('application/pdf') &&
      !contentType.toLowerCase().includes('application/octet-stream')
    ) {
      const serverMessage = await getErrorMessage(response);

      showError(
        'Invalid document response',
        serverMessage ||
          'The server did not return a PDF document. Please contact support if the problem continues.'
      );
      return;
    }

    const blob = await response.blob();

    if (requestNumber !== cvRequestNumber) {
      return;
    }

    if (!blob || blob.size === 0) {
      showError(
        'Empty document',
        'The server returned an empty CV document.'
      );
      return;
    }

    const pdfBlob = new Blob(
      [blob],
      { type: 'application/pdf' }
    );

    cvBlobUrl = URL.createObjectURL(pdfBlob);

    cvPdfFrame.src = cvBlobUrl;

    showPdf();

  } catch (error) {
    if (error.name === 'AbortError') {
      return;
    }

    console.error('Vindarr CV viewer error:', error);

    showError(
      'Connection problem',
      'The CV could not be retrieved. Check your internet connection and try again.'
    );

  } finally {
    if (requestNumber === cvRequestNumber) {
      if (retryCvBtn) {
        retryCvBtn.disabled = false;
      }

      if (reloadCvBtn) {
        reloadCvBtn.disabled = false;
      }
    }
  }
}

/* =========================================================
   BUTTON EVENTS
========================================================= */

if (retryCvBtn) {
  retryCvBtn.addEventListener('click', () => {
    loadTalentCV();
  });
}

if (reloadCvBtn) {
  reloadCvBtn.addEventListener('click', () => {
    loadTalentCV();
  });
}

/* =========================================================
   CLEANUP
========================================================= */

window.addEventListener('pagehide', () => {
  if (cvAbortController) {
    cvAbortController.abort();
  }

  releasePreviousBlob();
});

/* =========================================================
   INITIALIZE
========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  loadTalentCV();
});
