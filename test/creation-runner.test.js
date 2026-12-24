import test from "node:test";
import assert from "node:assert/strict";
import { executeCreationPlan } from "../src/core/creation-runner.js";
import { addItemsToPlaylist, createPrivatePlaylist } from "../src/spotify/client.js";

test("executeCreationPlan skips completed groups on re-run and resumes partial runs", async () => {
  let log = { entries: {} };
  const createdPlaylists = [];
  const addedBatches = [];

  const groups = [
    {
      name: "Summer 2024",
      uris: ["spotify:track:1", "spotify:track:2", "spotify:track:3"]
    }
  ];

  // Simulate failure after first batch of 2 tracks
  await assert.rejects(
    () =>
      executeCreationPlan({
        sourcePlaylistId: "src_1",
        groups,
        log,
        saveLog: async (next) => {
          log = structuredClone(next);
        },
        createPlaylist: async (name) => {
          createdPlaylists.push(name);
          return { id: "new_pl_1", name, url: "https://open.spotify.com/playlist/new_pl_1" };
        },
        addItems: async (playlistId, uris, onBatchAdded) => {
          addedBatches.push({ playlistId, uris: uris.slice(0, 2) });
          await onBatchAdded({ batchIndex: 1, batchCount: 2, addedInBatch: 2, totalAdded: 2 });
          throw new Error("Simulated network drop");
        }
      }),
    /Simulated network drop/
  );

  // Resume should NOT create a second playlist, and should only add remaining 1 track
  const resumeResult = await executeCreationPlan({
    sourcePlaylistId: "src_1",
    groups,
    log,
    saveLog: async (next) => {
      log = structuredClone(next);
    },
    createPlaylist: async (name) => {
      createdPlaylists.push(name);
      return { id: "should_not_happen", name, url: null };
    },
    addItems: async (playlistId, uris, onBatchAdded) => {
      addedBatches.push({ playlistId, uris });
      await onBatchAdded({ batchIndex: 1, batchCount: 1, addedInBatch: uris.length, totalAdded: uris.length });
    }
  });

  assert.equal(createdPlaylists.length, 1);
  assert.equal(resumeResult.resumed, 1);
  assert.equal(resumeResult.skipped, 0);
  assert.deepEqual(addedBatches[1], {
    playlistId: "new_pl_1",
    uris: ["spotify:track:3"]
  });

  // Running a third time skips completely
  const secondRun = await executeCreationPlan({
    sourcePlaylistId: "src_1",
    groups,
    log,
    saveLog: async () => {},
    createPlaylist: async () => {
      throw new Error("Should not create again");
    },
    addItems: async () => {
      throw new Error("Should not add again");
    }
  });

  assert.equal(secondRun.skipped, 1);
  assert.equal(secondRun.created, 0);
});

test("createPrivatePlaylist uses POST /me/playlists with public=false and addItemsToPlaylist batches by 100", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init.method, body: JSON.parse(init.body) });
    if (url.endsWith("/me/playlists")) {
      return new Response(JSON.stringify({ id: "pl_new", name: "Test", external_urls: { spotify: "https://open.spotify.com/playlist/pl_new" } }), { status: 201 });
    }
    return new Response(JSON.stringify({ snapshot_id: "snap_1" }), { status: 201 });
  };

  const pl = await createPrivatePlaylist("tok", { name: "Test", description: "Desc" }, { fetchImpl: mockFetch });
  assert.equal(pl.id, "pl_new");
  assert.equal(calls[0].body.public, false);
  assert.ok(calls[0].url.endsWith("/v1/me/playlists"));

  const uris = Array.from({ length: 120 }, (_, i) => `spotify:track:${i}`);
  const addRes = await addItemsToPlaylist("tok", "pl_new", uris, { fetchImpl: mockFetch });
  assert.equal(addRes.totalAdded, 120);
  assert.equal(calls.length, 3);
  assert.ok(calls[1].url.endsWith("/v1/playlists/pl_new/items"));
  assert.equal(calls[1].body.uris.length, 100);
  assert.equal(calls[2].body.uris.length, 20);
});
