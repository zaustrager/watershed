import test from "node:test";
import assert from "node:assert/strict";
import {
  assignCurrentTrack,
  buildProposalFromQuickSort,
  createQuickSortState,
  getCurrentTrackIndex,
  getUnsortedIndices,
  requeueSkipped,
  skipCurrentTrack,
  undoLastAction
} from "../src/core/quick-sort.js";

const SAMPLE_TRACKS = [
  { id: "t0", uri: "spotify:track:t0", title: "Song Zero", artists: [{ name: "A" }] },
  { id: "t1", uri: "spotify:track:t1", title: "Song One", artists: [{ name: "B" }] },
  { id: "t2", uri: "spotify:track:t2", title: "Song Two", artists: [{ name: "C" }] }
];

test("Quick Sort assigns with number keys, skips, and undoes step by step", () => {
  let qs = createQuickSortState("pl_1", [
    { id: "b1", name: "Dawn" },
    { id: "b2", name: "Dusk" }
  ]);

  assert.equal(getCurrentTrackIndex(3, qs), 0);

  // Assign track 0 to bucket 0 (key 1)
  qs = assignCurrentTrack(3, qs, 0);
  assert.equal(getCurrentTrackIndex(3, qs), 1);
  assert.deepEqual(qs.buckets[0].trackIndices, [0]);

  // Skip track 1 (key S)
  qs = skipCurrentTrack(3, qs);
  assert.equal(getCurrentTrackIndex(3, qs), 2);
  assert.deepEqual(qs.skippedIndices, [1]);

  // Undo skip -> track 1 returns to front
  qs = undoLastAction(qs);
  assert.equal(getCurrentTrackIndex(3, qs), 1);
  assert.deepEqual(qs.skippedIndices, []);

  // Assign track 1 to bucket 1 (key 2)
  qs = assignCurrentTrack(3, qs, 1);
  assert.equal(getCurrentTrackIndex(3, qs), 2);

  // Undo assign -> track 1 returns to front
  qs = undoLastAction(qs);
  assert.equal(getCurrentTrackIndex(3, qs), 1);
  assert.deepEqual(qs.buckets[1].trackIndices, []);
});

test("requeueSkipped brings skipped songs back and buildProposalFromQuickSort builds non-empty groups", () => {
  let qs = createQuickSortState("pl_1", [
    { id: "b1", name: "Dawn" },
    { id: "b2", name: "Dusk" }
  ]);

  qs = assignCurrentTrack(3, qs, 0); // t0 -> Dawn
  qs = skipCurrentTrack(3, qs); // t1 skipped
  qs = assignCurrentTrack(3, qs, 0); // t2 -> Dawn

  assert.equal(getCurrentTrackIndex(3, qs), null);
  assert.deepEqual(getUnsortedIndices(3, qs), []);

  const proposal = buildProposalFromQuickSort(SAMPLE_TRACKS, qs);
  assert.equal(proposal.length, 1);
  assert.equal(proposal[0].name, "Dawn");
  assert.deepEqual(
    proposal[0].tracks.map((t) => t.id),
    ["t0", "t2"]
  );

  qs = requeueSkipped(qs);
  assert.equal(getCurrentTrackIndex(3, qs), 1);
});
