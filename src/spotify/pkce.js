import crypto from "node:crypto";

const SPOTIFY_AUTHORIZE_URL = "https://accounts.spotify.com/authorize";
const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token";

export const SPOTIFY_SCOPES = [
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-private"
];

/**
 * Encodes a Buffer as base64url without padding.
 * @param {Buffer} buffer
 * @returns {string}
 */
export function toBase64Url(buffer) {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

/**
 * Generates a high-entropy PKCE code verifier (86 chars).
 * @returns {string}
 */
export function generateCodeVerifier() {
  return toBase64Url(crypto.randomBytes(64));
}

/**
 * Derives an S256 PKCE code challenge from a code verifier.
 * @param {string} verifier
 * @returns {string}
 */
export function generateCodeChallenge(verifier) {
  const hash = crypto.createHash("sha256").update(verifier).digest();
  return toBase64Url(hash);
}

/**
 * Generates a random OAuth state token.
 * @returns {string}
 */
export function generateState() {
  return toBase64Url(crypto.randomBytes(24));
}

/**
 * Builds the Spotify Authorization Code + PKCE URL.
 * @param {object} params
 * @param {string} params.clientId
 * @param {string} params.redirectUri
 * @param {string} params.state
 * @param {string} params.codeChallenge
 * @param {string[]} [params.scopes]
 * @returns {string}
 */
export function buildAuthorizeUrl({
  clientId,
  redirectUri,
  state,
  codeChallenge,
  scopes = SPOTIFY_SCOPES
}) {
  const url = new URL(SPOTIFY_AUTHORIZE_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("code_challenge", codeChallenge);
  return url.toString();
}

/**
 * Exchanges an authorization code for access and refresh tokens using PKCE.
 * @param {object} params
 * @param {string} params.clientId
 * @param {string} params.code
 * @param {string} params.redirectUri
 * @param {string} params.codeVerifier
 * @returns {Promise<object>}
 */
export async function exchangeCodeForToken({
  clientId,
  code,
  redirectUri,
  codeVerifier
}) {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier
  });

  const response = await fetch(SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      `Spotify token exchange failed (${response.status}): ${data.error_description || data.error || "Unknown error"}`
    );
  }
  return data;
}

/**
 * Refreshes an expired Spotify access token using a PKCE refresh token.
 * @param {object} params
 * @param {string} params.clientId
 * @param {string} params.refreshToken
 * @returns {Promise<object>}
 */
export async function refreshAccessToken({ clientId, refreshToken }) {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: "refresh_token",
    refresh_token: refreshToken
  });

  const response = await fetch(SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      `Spotify token refresh failed (${response.status}): ${data.error_description || data.error || "Unknown error"}`
    );
  }
  return data;
}
