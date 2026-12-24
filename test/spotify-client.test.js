import test from "node:test";
import assert from "node:assert/strict";
import {
  getAllPlaylistItems,
  getOwnedPlaylists,
  parseRetryAfterSeconds
} from "../src/spotify/client.js";

test("parseRetryAfterSeconds respects positive integers and falls back safely", () => {
  assert.equal(parseRetryAfterSeconds("7"), 7);
  assert.equal(parseRetryAfterSeconds("0"), 2);
  assert.equal(parseRetryAfterSeconds(null), 2);
});

test("getAllPlaylistItems paginates /playlists/{id}/items and respects Retry-After on 429", async () => {
  const requestedUrls = [];
  const rateLimitEvents = [];
  const progressEvents = [];
  const sleepCalls = [];
  let callCount = 0;

  const mockFetch = async (url) => {
    requestedUrls.push(url);
    callCount += 1;

    // First call hits 429 with Retry-After: 3
    if (callCount === 1) {
      return new Response(JSON.stringify({ error: { message: "Rate limited" } }), {
        status: 429,
        headers: { "Retry-After": "3" }
      });
    }

    // Second call returns page 1
    if (callCount === 2) {
      return new Response(
        JSON.stringify({
          total: 2,
          items: [{ added_at: "2024-01-01T00:00:00Z", track: { id: "t1", uri: "spotify:track:t1", name: "One" } }],
          next: "https://api.spotify.com/v1/playlists/pl1/items?offset=1&limit=100"
        }),
        { status: 200 }
      );
    }

    // Third call returns page 2
    return new Response(
      JSON.stringify({
        total: 2,
        items: [{ added_at: "2024-01-02T00:00:00Z", track: { id: "t2", uri: "spotify:track:t2", name: "Two" } }],
        next: null
      }),
      { status: 200 }
    );
  };

  const result = await getAllPlaylistItems("fake_token", "pl1", {
    fetchImpl: mockFetch,
    sleepImpl: async (ms) => {
      sleepCalls.push(ms);
    },
    onRateLimit: (info) => rateLimitEvents.push(info),
    onProgress: (p) => progressEvents.push(p)
  });

  assert.equal(result.total, 2);
  assert.equal(result.items.length, 2);
  assert.deepEqual(sleepCalls, [3000]);
  assert.equal(rateLimitEvents.length, 1);
  assert.equal(rateLimitEvents[0].retryAfterSeconds, 3);
  assert.equal(progressEvents.length, 2);
  assert.ok(requestedUrls[0].includes("/playlists/pl1/items"));
});

test("getOwnedPlaylists filters to playlists owned by the current user", async () => {
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        items: [
          { id: "p1", name: "My Big List", owner: { id: "user_a" }, items: { total: 1350 }, public: false },
          { id: "p2", name: "Friend List", owner: { id: "user_b" }, items: { total: 42 }, public: true }
        ],
        next: null
      }),
      { status: 200 }
    );

  const owned = await getOwnedPlaylists("fake_token", "user_a", { fetchImpl: mockFetch });
  assert.equal(owned.length, 1);
  assert.equal(owned[0].id, "p1");
  assert.equal(owned[0].totalItems, 1350);
});
