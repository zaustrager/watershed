import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_SPOTIFY_ADD_BATCH,
  chunkBatches,
  createProposalFromGroups,
  discardProposalGroup,
  mergeProposalGroups,
  removeTrackFromProposalGroup,
  renameProposalGroup
} from "../src/core/proposal-manager.js";

const SAMPLE_GROUPS = [
  {
    id: "g1",
    label: "Summer 2024",
    tracks: [
      { id: "t1", uri: "spotify:track:t1", title: "One", playlistIndex: 0 },
      { id: "t2", uri: "spotify:track:t2", title: "Two", playlistIndex: 1 }
    ]
  },
  {
    id: "g2",
    label: "Fall 2024",
    tracks: [
      { id: "t3", uri: "spotify:track:t3", title: "Three", playlistIndex: 2 }
    ]
  }
];

test("renames, removes tracks, and discards groups cleanly", () => {
  let proposal = createProposalFromGroups(SAMPLE_GROUPS);
  proposal = renameProposalGroup(proposal, "g1", "Warm Months");
  assert.equal(proposal[0].name, "Warm Months");

  // Removing the only track in g2 removes g2
  proposal = removeTrackFromProposalGroup(proposal, "g2", 0);
  assert.equal(proposal.length, 1);

  proposal = discardProposalGroup(proposal, "g1");
  assert.equal(proposal.length, 0);
});

test("merges selected groups and deduplicates identical entries", () => {
  const proposal = createProposalFromGroups([
    SAMPLE_GROUPS[0],
    {
      id: "g2",
      label: "Overlap",
      tracks: [
        { id: "t2", uri: "spotify:track:t2", title: "Two", playlistIndex: 1 },
        { id: "t3", uri: "spotify:track:t3", title: "Three", playlistIndex: 2 }
      ]
    }
  ]);

  const merged = mergeProposalGroups(proposal, ["g1", "g2"], "Combined");
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, "Combined");
  assert.deepEqual(
    merged[0].tracks.map((t) => t.id),
    ["t1", "t2", "t3"]
  );
});

test("chunkBatches splits URIs into batches of at most 100", () => {
  const uris = Array.from({ length: 245 }, (_, i) => `spotify:track:t_${i}`);
  const batches = chunkBatches(uris, MAX_SPOTIFY_ADD_BATCH);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 100);
  assert.equal(batches[1].length, 100);
  assert.equal(batches[2].length, 45);
});
