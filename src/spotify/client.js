import { MAX_SPOTIFY_ADD_BATCH, chunkBatches } from "../core/proposal-manager.js";

const SPOTIFY_API_BASE = "https://api.spotify.com/v1";

/**
 * Sleeps for the specified number of milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parses the Retry-After header (seconds) into a positive integer >= 1.
 * @param {string|null} headerValue
 * @returns {number}
 */
export function parseRetryAfterSeconds(headerValue) {
  if (!headerValue) return 2;
  const parsed = Number.parseInt(headerValue, 10);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return 2;
}

/**
 * Performs a Spotify Web API request with automatic 429 Retry-After handling
 * and optional 401 token refresh.
 * @param {string} url
 * @param {object} options
 * @param {object} [hooks]
 * @param {Function} [hooks.onRateLimit]
 * @param {Function} [hooks.onUnauthorized]
 * @param {Function} [hooks.fetchImpl]
 * @param {Function} [hooks.sleepImpl]
 * @param {number} [hooks.maxRetries]
 * @returns {Promise<object>}
 */
export async function spotifyFetchJson(url, options = {}, hooks = {}) {
  const {
    onRateLimit,
    onUnauthorized,
    fetchImpl = fetch,
    sleepImpl = sleep,
    maxRetries = 5
  } = hooks;

  let refreshed = false;
  let currentHeaders = { ...(options.headers || {}) };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetchImpl(url, {
      ...options,
      headers: currentHeaders
    });

    if (response.status === 429) {
      if (attempt >= maxRetries) {
        throw new Error("Spotify rate limit exceeded after maximum retries.");
      }
      const retryAfterSeconds = parseRetryAfterSeconds(
        response.headers.get("Retry-After")
      );
      if (onRateLimit) {
        onRateLimit({ retryAfterSeconds, attempt: attempt + 1 });
      }
      await sleepImpl(retryAfterSeconds * 1000);
      continue;
    }

    if (response.status === 401 && !refreshed && onUnauthorized) {
      refreshed = true;
      const newAccessToken = await onUnauthorized();
      currentHeaders = {
        ...currentHeaders,
        Authorization: `Bearer ${newAccessToken}`
      };
      continue;
    }

    const rawText = await response.text().catch(() => "");
    let data = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      // Spotify sometimes returns plain-text errors on 403 (e.g. dashboard allowlist).
    }
    if (!response.ok) {
      const msg =
        data?.error?.message ||
        (rawText && rawText.trim()) ||
        `HTTP ${response.status}`;
      throw new Error(`Spotify API error (${response.status}): ${msg}`);
    }

    return data;
  }

  throw new Error("Spotify API request failed after retries.");
}

/**
 * Fetches the authenticated user's Spotify profile.
 * @param {string} accessToken
 * @param {object} [hooks]
 * @returns {Promise<{ id: string, displayName: string }>}
 */
export async function getCurrentUser(accessToken, hooks = {}) {
  const data = await spotifyFetchJson(
    `${SPOTIFY_API_BASE}/me`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    hooks
  );
  return {
    id: data.id,
    displayName: data.display_name || data.id
  };
}

/**
 * Fetches all playlists owned by the given user ID.
 * @param {string} accessToken
 * @param {string} userId
 * @param {object} [hooks]
 * @returns {Promise<Array<object>>}
 */
export async function getOwnedPlaylists(accessToken, userId, hooks = {}) {
  const owned = [];
  let offset = 0;
  const limit = 50;

  while (true) {
    const url = `${SPOTIFY_API_BASE}/me/playlists?limit=${limit}&offset=${offset}`;
    const page = await spotifyFetchJson(
      url,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      hooks
    );

    const items = Array.isArray(page.items) ? page.items : [];
    for (const pl of items) {
      if (pl && pl.owner?.id === userId) {
        owned.push({
          id: pl.id,
          name: pl.name || "(Untitled playlist)",
          totalItems: pl.items?.total ?? pl.tracks?.total ?? 0,
          public: Boolean(pl.public),
          collaborative: Boolean(pl.collaborative),
          snapshotId: pl.snapshot_id || null
        });
      }
    }

    if (!page.next || items.length === 0) {
      break;
    }
    offset += items.length;
  }

  return owned;
}

/**
 * Fetches every page of `/playlists/{id}/items` for a playlist.
 * @param {string} accessToken
 * @param {string} playlistId
 * @param {object} [options]
 * @param {Function} [options.onProgress]
 * @param {Function} [options.onRateLimit]
 * @param {Function} [options.onUnauthorized]
 * @param {Function} [options.fetchImpl]
 * @param {Function} [options.sleepImpl]
 * @returns {Promise<{ total: number, items: Array<object> }>}
 */
export async function getAllPlaylistItems(accessToken, playlistId, options = {}) {
  const { onProgress, ...hooks } = options;
  const allItems = [];
  let offset = 0;
  const limit = 100;
  let total = 0;
  let pageNumber = 0;

  while (true) {
    pageNumber += 1;
    const url = `${SPOTIFY_API_BASE}/playlists/${encodeURIComponent(playlistId)}/items?limit=${limit}&offset=${offset}&additional_types=track,episode`;
    const page = await spotifyFetchJson(
      url,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      hooks
    );

    const pageItems = Array.isArray(page.items) ? page.items : [];
    if (typeof page.total === "number") {
      total = page.total;
    }
    allItems.push(...pageItems);

    if (onProgress) {
      onProgress({
        fetched: allItems.length,
        total: total || allItems.length,
        page: pageNumber
      });
    }

    if (!page.next || pageItems.length === 0) {
      break;
    }
    offset += pageItems.length;
  }

  return {
    total: total || allItems.length,
    items: allItems
  };
}

/**
 * Creates a new private playlist for the authenticated user (`POST /me/playlists`).
 * @param {string} accessToken
 * @param {object} params
 * @param {string} params.name
 * @param {string} [params.description]
 * @param {object} [hooks]
 * @returns {Promise<{ id: string, name: string, url: string | null }>}
 */
export async function createPrivatePlaylist(
  accessToken,
  { name, description = "" },
  hooks = {}
) {
  const data = await spotifyFetchJson(
    `${SPOTIFY_API_BASE}/me/playlists`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name,
        description,
        public: false,
        collaborative: false
      })
    },
    hooks
  );

  return {
    id: data.id,
    name: data.name || name,
    url: data.external_urls?.spotify || null
  };
}

/**
 * Adds track URIs to a playlist in batches of up to 100 (`POST /playlists/{id}/items`).
 * Calls `onBatchAdded({ batchIndex, batchCount, addedInBatch, totalAdded })` after each batch.
 * @param {string} accessToken
 * @param {string} playlistId
 * @param {string[]} uris
 * @param {object} [options]
 * @returns {Promise<{ totalAdded: number }>}
 */
export async function addItemsToPlaylist(
  accessToken,
  playlistId,
  uris,
  options = {}
) {
  const { onBatchAdded, ...hooks } = options;
  const batches = chunkBatches(uris, MAX_SPOTIFY_ADD_BATCH);
  let totalAdded = 0;

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    await spotifyFetchJson(
      `${SPOTIFY_API_BASE}/playlists/${encodeURIComponent(playlistId)}/items`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ uris: batch })
      },
      hooks
    );
    totalAdded += batch.length;
    if (onBatchAdded) {
      await onBatchAdded({
        batchIndex: i + 1,
        batchCount: batches.length,
        addedInBatch: batch.length,
        totalAdded
      });
    }
  }

  return { totalAdded };
}
