import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { executeCreationPlan } from "./core/creation-runner.js";
import { normalizePlaylistItems } from "./core/playlist-normalizer.js";
import { createMusicBrainzClient } from "./musicbrainz/client.js";
import {
  addItemsToPlaylist,
  createPrivatePlaylist,
  getAllPlaylistItems,
  getCurrentUser,
  getOwnedPlaylists
} from "./spotify/client.js";
import {
  buildAuthorizeUrl,
  exchangeCodeForToken,
  generateCodeChallenge,
  generateCodeVerifier,
  generateState,
  refreshAccessToken
} from "./spotify/pkce.js";
import { createLocalStore } from "./storage/local-store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const CORE_DIR = path.join(__dirname, "core");

/**
 * Loads key=value pairs from .env into process.env if not already set.
 */
function loadDotEnv(envPath = path.resolve(process.cwd(), ".env")) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

const HOST = "127.0.0.1";
const PORT = Number.parseInt(process.env.PORT || "8888", 10) || 8888;
const REDIRECT_URI = `http://${HOST}:${PORT}/callback`;
const GENRE_MAP_PATH = path.resolve(process.cwd(), "genre-map.json");
const store = createLocalStore();
const mbClient = createMusicBrainzClient({
  userAgent: process.env.MUSICBRAINZ_USER_AGENT || undefined
});

const mbJob = {
  running: false,
  stopRequested: false,
  lastError: null
};

async function readGenreMap() {
  try {
    const raw = await fsp.readFile(GENRE_MAP_PATH, "utf8");
    return JSON.parse(raw);
  } catch {
    return { families: {} };
  }
}

async function getGenreProgress() {
  const cache = await store.getPlaylistCache();
  const tagCache = await store.getIsrcTagCache();
  const uniqueIsrcs = Array.from(
    new Set((cache?.tracks || []).map((t) => t.isrc).filter(Boolean))
  );
  const cachedCount = uniqueIsrcs.filter((isrc) => Boolean(tagCache[isrc])).length;
  return {
    uniqueIsrcs,
    tagCache,
    totalUniqueIsrcs: uniqueIsrcs.length,
    cachedCount,
    remainingCount: uniqueIsrcs.length - cachedCount
  };
}

async function runBackgroundGenreLookup() {
  if (mbJob.running) return;
  mbJob.running = true;
  mbJob.stopRequested = false;
  mbJob.lastError = null;

  try {
    const { uniqueIsrcs, tagCache } = await getGenreProgress();
    for (const isrc of uniqueIsrcs) {
      if (mbJob.stopRequested) break;
      if (tagCache[isrc]) continue;

      try {
        const tags = await mbClient.lookupTagsByIsrc(isrc);
        tagCache[isrc] = {
          tags,
          fetchedAt: new Date().toISOString()
        };
        await store.saveIsrcTagCache(tagCache);
      } catch (err) {
        mbJob.lastError = err instanceof Error ? err.message : "MusicBrainz lookup error";
        // Pause briefly on transient error, then continue or stop if requested
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  } finally {
    mbJob.running = false;
    mbJob.stopRequested = false;
  }
}

// Ephemeral in-memory PKCE state map (cleared after callback or 10 minutes).
const pendingAuthStates = new Map();

function getClientId() {
  const id = (process.env.SPOTIFY_CLIENT_ID || "").trim();
  if (!id || id === "your_spotify_client_id_here") return null;
  return id;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(text);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

async function getValidAccessToken() {
  const clientId = getClientId();
  if (!clientId) {
    throw new Error("SPOTIFY_CLIENT_ID is not configured in .env");
  }

  const auth = await store.getAuth();
  if (!auth || !auth.accessToken) {
    throw new Error("Not signed in to Spotify");
  }

  // Refresh if expired or within 60 seconds of expiry.
  if (Date.now() >= (auth.expiresAt || 0) - 60_000) {
    if (!auth.refreshToken) {
      throw new Error("Session expired and no refresh token is available");
    }
    const refreshed = await refreshAccessToken({
      clientId,
      refreshToken: auth.refreshToken
    });
    const updatedAuth = {
      ...auth,
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token || auth.refreshToken,
      expiresAt: Date.now() + (refreshed.expires_in || 3600) * 1000
    };
    await store.saveAuth(updatedAuth);
    return { accessToken: updatedAuth.accessToken, auth: updatedAuth };
  }

  return { accessToken: auth.accessToken, auth };
}

async function forceRefreshAccessToken() {
  const clientId = getClientId();
  const auth = await store.getAuth();
  if (!clientId || !auth?.refreshToken) {
    throw new Error("Cannot refresh Spotify session");
  }
  const refreshed = await refreshAccessToken({
    clientId,
    refreshToken: auth.refreshToken
  });
  const updatedAuth = {
    ...auth,
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token || auth.refreshToken,
    expiresAt: Date.now() + (refreshed.expires_in || 3600) * 1000
  };
  await store.saveAuth(updatedAuth);
  return updatedAuth.accessToken;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

async function serveStatic(res, reqPath) {
  if (reqPath.startsWith("/core/")) {
    const coreFile = path.resolve(CORE_DIR, `.${reqPath.slice("/core".length)}`);
    if (!coreFile.startsWith(CORE_DIR) || path.extname(coreFile) !== ".js") {
      sendText(res, 403, "Forbidden");
      return;
    }
    try {
      const content = await fsp.readFile(coreFile);
      res.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(content);
    } catch (err) {
      sendText(res, err?.code === "ENOENT" ? 404 : 500, "Not found");
    }
    return;
  }

  const safePath = reqPath === "/" ? "/index.html" : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  try {
    const content = await fsp.readFile(resolved);
    const ext = path.extname(resolved);
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(content);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      sendText(res, 404, "Not found");
      return;
    }
    sendText(res, 500, "Internal server error");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/api/status") {
      const clientId = getClientId();
      const auth = await store.getAuth();
      const cache = await store.getPlaylistCache();

      sendJson(res, 200, {
        configured: Boolean(clientId),
        authenticated: Boolean(auth?.accessToken),
        redirectUri: REDIRECT_URI,
        user: auth?.user || null,
        hasCache: Boolean(cache),
        cacheSummary: cache
          ? {
              playlist: cache.playlist,
              importedAt: cache.importedAt,
              trackCount: cache.tracks?.length || 0,
              unprocessableCount: cache.unprocessable?.length || 0
            }
          : null
      });
      return;
    }

    if (req.method === "GET" && pathname === "/auth/login") {
      const clientId = getClientId();
      if (!clientId) {
        sendText(res, 400, "SPOTIFY_CLIENT_ID is not configured in .env");
        return;
      }

      const state = generateState();
      const codeVerifier = generateCodeVerifier();
      const codeChallenge = generateCodeChallenge(codeVerifier);

      pendingAuthStates.set(state, {
        codeVerifier,
        createdAt: Date.now()
      });

      // Prune stale states older than 10 minutes.
      const cutoff = Date.now() - 10 * 60_000;
      for (const [key, value] of pendingAuthStates.entries()) {
        if (value.createdAt < cutoff) pendingAuthStates.delete(key);
      }

      const authUrl = buildAuthorizeUrl({
        clientId,
        redirectUri: REDIRECT_URI,
        state,
        codeChallenge
      });

      res.writeHead(302, { Location: authUrl });
      res.end();
      return;
    }

    if (req.method === "GET" && pathname === "/callback") {
      const errorParam = url.searchParams.get("error");
      if (errorParam) {
        res.writeHead(302, {
          Location: `/?authError=${encodeURIComponent(errorParam)}`
        });
        res.end();
        return;
      }

      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const pending = state ? pendingAuthStates.get(state) : null;
      if (state) pendingAuthStates.delete(state);

      if (!code || !pending) {
        res.writeHead(302, {
          Location: "/?authError=invalid_state"
        });
        res.end();
        return;
      }

      const clientId = getClientId();
      if (!clientId) {
        res.writeHead(302, { Location: "/?authError=missing_client_id" });
        res.end();
        return;
      }

      const tokenData = await exchangeCodeForToken({
        clientId,
        code,
        redirectUri: REDIRECT_URI,
        codeVerifier: pending.codeVerifier
      });

      const user = await getCurrentUser(tokenData.access_token);
      await store.saveAuth({
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || null,
        expiresAt: Date.now() + (tokenData.expires_in || 3600) * 1000,
        scope: tokenData.scope || "",
        user
      });

      res.writeHead(302, { Location: "/" });
      res.end();
      return;
    }

    if (req.method === "POST" && pathname === "/auth/logout") {
      await store.clearAuth();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && pathname === "/api/playlists") {
      const { accessToken, auth } = await getValidAccessToken();
      const playlists = await getOwnedPlaylists(accessToken, auth.user.id, {
        onUnauthorized: forceRefreshAccessToken
      });
      sendJson(res, 200, { playlists });
      return;
    }

    if (req.method === "GET" && pathname === "/api/cache") {
      const cache = await store.getPlaylistCache();
      if (!cache) {
        sendJson(res, 404, { error: "No cached playlist yet." });
        return;
      }
      sendJson(res, 200, cache);
      return;
    }

    if (req.method === "GET" && pathname === "/api/creation-log") {
      const log = await store.getCreationLog();
      sendJson(res, 200, log);
      return;
    }

    if (req.method === "GET" && pathname === "/api/quick-sort") {
      const qs = await store.getQuickSort();
      sendJson(res, 200, { quickSort: qs });
      return;
    }

    if (req.method === "PUT" && pathname === "/api/quick-sort") {
      const body = await readJsonBody(req);
      if (!body || typeof body !== "object" || !Array.isArray(body.buckets)) {
        sendJson(res, 400, { error: "Invalid quick-sort payload" });
        return;
      }
      await store.saveQuickSort(body);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && pathname === "/api/genres/status") {
      const [progress, genreMap] = await Promise.all([
        getGenreProgress(),
        readGenreMap()
      ]);
      sendJson(res, 200, {
        running: mbJob.running,
        lastError: mbJob.lastError,
        totalUniqueIsrcs: progress.totalUniqueIsrcs,
        cachedCount: progress.cachedCount,
        remainingCount: progress.remainingCount,
        genreMapPath: GENRE_MAP_PATH,
        genreMap,
        tagCache: progress.tagCache
      });
      return;
    }

    if (req.method === "POST" && pathname === "/api/genres/start") {
      if (!mbJob.running) {
        runBackgroundGenreLookup();
      }
      sendJson(res, 200, { running: true });
      return;
    }

    if (req.method === "POST" && pathname === "/api/genres/stop") {
      mbJob.stopRequested = true;
      sendJson(res, 200, { stopping: true });
      return;
    }

    if (req.method === "POST" && pathname === "/api/create-playlists") {
      const body = await readJsonBody(req);
      if (body.confirmed !== true) {
        sendJson(res, 400, { error: "Explicit confirmation is required." });
        return;
      }
      const sourcePlaylistId =
        typeof body.sourcePlaylistId === "string" ? body.sourcePlaylistId.trim() : "";
      const groups = Array.isArray(body.groups) ? body.groups : [];
      if (!sourcePlaylistId || groups.length === 0) {
        sendJson(res, 400, { error: "sourcePlaylistId and groups are required." });
        return;
      }

      const { accessToken } = await getValidAccessToken();
      let currentToken = accessToken;
      const log = await store.getCreationLog();

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store",
        Connection: "keep-alive"
      });

      const sendEvent = (eventName, data) => {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      const hooks = {
        onUnauthorized: async () => {
          currentToken = await forceRefreshAccessToken();
          return currentToken;
        },
        onRateLimit: (info) => sendEvent("rate_limit", info)
      };

      try {
        const summary = await executeCreationPlan({
          sourcePlaylistId,
          groups,
          log,
          saveLog: (nextLog) => store.saveCreationLog(nextLog),
          createPlaylist: (name, description) =>
            createPrivatePlaylist(currentToken, { name, description }, hooks),
          addItems: (playlistId, uris, onBatchAdded) =>
            addItemsToPlaylist(currentToken, playlistId, uris, {
              ...hooks,
              onBatchAdded
            }),
          onProgress: (evt) => sendEvent("progress", evt)
        });

        sendEvent("done", {
          created: summary.created,
          resumed: summary.resumed,
          skipped: summary.skipped
        });
      } catch (err) {
        sendEvent("error", {
          message: err instanceof Error ? err.message : "Playlist creation failed"
        });
      } finally {
        res.end();
      }
      return;
    }

    if (req.method === "POST" && pathname === "/api/import") {
      const body = await readJsonBody(req);
      const playlistId = typeof body.playlistId === "string" ? body.playlistId.trim() : "";
      const playlistName =
        typeof body.playlistName === "string" ? body.playlistName.trim() : "";
      if (!playlistId) {
        sendJson(res, 400, { error: "playlistId is required" });
        return;
      }

      const { accessToken } = await getValidAccessToken();

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store",
        Connection: "keep-alive"
      });

      const sendEvent = (eventName, data) => {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      try {
        const result = await getAllPlaylistItems(accessToken, playlistId, {
          onUnauthorized: forceRefreshAccessToken,
          onProgress: (progress) => sendEvent("progress", progress),
          onRateLimit: (info) => sendEvent("rate_limit", info)
        });

        const { tracks, unprocessable } = normalizePlaylistItems(result.items);
        const cachePayload = {
          playlist: {
            id: playlistId,
            name: playlistName || playlistId,
            totalReported: result.total
          },
          importedAt: new Date().toISOString(),
          tracks,
          unprocessable
        };

        await store.savePlaylistCache(cachePayload);
        sendEvent("done", {
          playlist: cachePayload.playlist,
          importedAt: cachePayload.importedAt,
          trackCount: tracks.length,
          unprocessableCount: unprocessable.length
        });
      } catch (err) {
        sendEvent("error", {
          message: err instanceof Error ? err.message : "Import failed"
        });
      } finally {
        res.end();
      }
      return;
    }

    if (req.method === "GET") {
      await serveStatic(res, pathname);
      return;
    }

    sendText(res, 404, "Not found");
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    if (!res.headersSent) {
      sendJson(res, 500, { error: message });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Watershed running at http://${HOST}:${PORT}`);
});
