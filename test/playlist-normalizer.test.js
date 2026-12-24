import test from "node:test";
import assert from "node:assert/strict";
import { normalizePlaylistItems } from "../src/core/playlist-normalizer.js";

test("normalizes valid tracks with all required fields (track and item shapes)", () => {
  const sampleEntries = [
    {
      added_at: "2024-07-14T18:22:00Z",
      is_local: false,
      track: {
        id: "sample_id_1",
        uri: "spotify:track:sample_id_1",
        name: "Alpine Dawn",
        type: "track",
        is_playable: true,
        duration_ms: 214000,
        artists: [
          { id: "art_1", name: "River Pines" },
          { id: "art_2", name: "Moss Choir" }
        ],
        album: {
          name: "Highland Echoes",
          release_date: "2018-05-11"
        },
        external_ids: {
          isrc: "USXYZ1800001"
        }
      }
    },
    {
      added_at: "2025-01-03T09:00:00Z",
      is_local: false,
      item: {
        id: "sample_id_2",
        uri: "spotify:track:sample_id_2",
        name: "Glacier Creek",
        type: "track",
        duration_ms: 182500,
        artists: [{ id: "art_3", name: "Timberline" }],
        album: {
          name: "Winter Thaw",
          release_date: "2024"
        },
        external_ids: {}
      }
    }
  ];

  const { tracks, unprocessable } = normalizePlaylistItems(sampleEntries);
  assert.equal(unprocessable.length, 0);
  assert.equal(tracks.length, 2);

  assert.deepEqual(tracks[0], {
    id: "sample_id_1",
    uri: "spotify:track:sample_id_1",
    title: "Alpine Dawn",
    artists: [
      { id: "art_1", name: "River Pines" },
      { id: "art_2", name: "Moss Choir" }
    ],
    album: "Highland Echoes",
    releaseDate: "2018-05-11",
    addedAt: "2024-07-14T18:22:00Z",
    durationMs: 214000,
    isrc: "USXYZ1800001"
  });

  assert.equal(tracks[1].id, "sample_id_2");
  assert.equal(tracks[1].isrc, null);
});

test("lists local files, unavailable tracks, null items, and episodes as unprocessable", () => {
  const sampleEntries = [
    {
      added_at: "2023-03-01T10:00:00Z",
      is_local: true,
      track: {
        name: "Campfire Demo.mp3",
        uri: "spotify:local:Campfire:Demo:180",
        artists: [{ name: "Home Recording" }],
        is_local: true
      }
    },
    {
      added_at: "2023-04-01T10:00:00Z",
      is_local: false,
      track: null
    },
    {
      added_at: "2023-05-01T10:00:00Z",
      is_local: false,
      track: {
        id: "unavail_1",
        uri: "spotify:track:unavail_1",
        name: "Vanished Single",
        type: "track",
        is_playable: false,
        restrictions: { reason: "market" },
        artists: [{ name: "Mist" }]
      }
    },
    {
      added_at: "2023-06-01T10:00:00Z",
      is_local: false,
      item: {
        id: "ep_1",
        uri: "spotify:episode:ep_1",
        name: "Mountain Weather Podcast",
        type: "episode",
        show: { name: "Trail Cast" }
      }
    }
  ];

  const { tracks, unprocessable } = normalizePlaylistItems(sampleEntries);
  assert.equal(tracks.length, 0);
  assert.equal(unprocessable.length, 4);

  assert.equal(unprocessable[0].reason, "local_file");
  assert.equal(unprocessable[0].position, 1);
  assert.equal(unprocessable[1].reason, "unavailable");
  assert.equal(unprocessable[2].reason, "unavailable");
  assert.match(unprocessable[2].detail, /market/);
  assert.equal(unprocessable[3].reason, "unsupported_type");
  assert.equal(unprocessable[3].artists, "Trail Cast");
});
