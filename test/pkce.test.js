import test from "node:test";
import assert from "node:assert/strict";
import {
  SPOTIFY_SCOPES,
  buildAuthorizeUrl,
  generateCodeChallenge,
  generateCodeVerifier
} from "../src/spotify/pkce.js";

test("PKCE verifier and S256 challenge are base64url without padding", () => {
  const verifier = generateCodeVerifier();
  const challenge = generateCodeChallenge(verifier);

  assert.ok(verifier.length >= 43);
  assert.doesNotMatch(verifier, /[+/=]/);
  assert.doesNotMatch(challenge, /[+/=]/);
});

test("authorize URL uses loopback IP, S256 PKCE, and minimal playlist scopes", () => {
  const urlStr = buildAuthorizeUrl({
    clientId: "test_client_id",
    redirectUri: "http://127.0.0.1:8888/callback",
    state: "sample_state",
    codeChallenge: "sample_challenge"
  });

  const parsed = new URL(urlStr);
  assert.equal(parsed.origin, "https://accounts.spotify.com");
  assert.equal(parsed.searchParams.get("redirect_uri"), "http://127.0.0.1:8888/callback");
  assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
  assert.equal(parsed.searchParams.get("code_challenge"), "sample_challenge");
  assert.equal(parsed.searchParams.get("scope"), SPOTIFY_SCOPES.join(" "));
  assert.deepEqual(SPOTIFY_SCOPES, [
    "playlist-read-private",
    "playlist-read-collaborative",
    "playlist-modify-private"
  ]);
});
