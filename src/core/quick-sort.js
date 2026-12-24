/**
 * Pure Quick Sort triage state machine.
 * Runs in both Node and browser (no Node-only imports).
 */

export const MAX_QUICK_SORT_BUCKETS = 9;

/**
 * Creates a fresh Quick Sort state for a source playlist.
 * @param {string} sourcePlaylistId
 * @param {Array<{ id?: string, name: string }>} [initialBuckets]
 * @returns {object}
 */
export function createQuickSortState(
  sourcePlaylistId,
  initialBuckets = [
    { id: "b1", name: "Favorites" },
    { id: "b2", name: "Chill" },
    { id: "b3", name: "Upbeat" }
  ]
) {
  return {
    sourcePlaylistId: sourcePlaylistId || "",
    buckets: initialBuckets.slice(0, MAX_QUICK_SORT_BUCKETS).map((b, idx) => ({
      id: b.id || `b${idx + 1}`,
      name: String(b.name || `Playlist ${idx + 1}`).trim(),
      trackIndices: Array.isArray(b.trackIndices) ? [...b.trackIndices] : []
    })),
    skippedIndices: [],
    history: []
  };
}

/**
 * Returns all track indices (0..totalTracks-1) that have not been assigned or skipped.
 * @param {number} totalTracks
 * @param {object} state
 * @returns {number[]}
 */
export function getUnsortedIndices(totalTracks, state) {
  const handled = new Set(state?.skippedIndices || []);
  for (const bucket of state?.buckets || []) {
    for (const idx of bucket.trackIndices || []) {
      handled.add(idx);
    }
  }

  const unsorted = [];
  for (let i = 0; i < totalTracks; i++) {
    if (!handled.has(i)) {
      unsorted.push(i);
    }
  }
  return unsorted;
}

/**
 * Returns the index of the next unsorted song, or null if none remain.
 * @param {number} totalTracks
 * @param {object} state
 * @returns {number|null}
 */
export function getCurrentTrackIndex(totalTracks, state) {
  const unsorted = getUnsortedIndices(totalTracks, state);
  return unsorted.length > 0 ? unsorted[0] : null;
}

/**
 * Assigns the current unsorted song to the bucket at `bucketIndex` (0-based).
 * @param {number} totalTracks
 * @param {object} state
 * @param {number} bucketIndex
 * @returns {object}
 */
export function assignCurrentTrack(totalTracks, state, bucketIndex) {
  if (!state || bucketIndex < 0 || bucketIndex >= state.buckets.length) {
    return state;
  }
  const currentIdx = getCurrentTrackIndex(totalTracks, state);
  if (currentIdx === null) return state;

  const targetBucket = state.buckets[bucketIndex];
  const nextBuckets = state.buckets.map((b, idx) =>
    idx === bucketIndex
      ? { ...b, trackIndices: [...b.trackIndices, currentIdx] }
      : b
  );

  return {
    ...state,
    buckets: nextBuckets,
    history: [
      ...state.history,
      { trackIndex: currentIdx, action: "assign", bucketId: targetBucket.id }
    ]
  };
}

/**
 * Skips the current unsorted song.
 * @param {number} totalTracks
 * @param {object} state
 * @returns {object}
 */
export function skipCurrentTrack(totalTracks, state) {
  if (!state) return state;
  const currentIdx = getCurrentTrackIndex(totalTracks, state);
  if (currentIdx === null) return state;

  return {
    ...state,
    skippedIndices: [...state.skippedIndices, currentIdx],
    history: [...state.history, { trackIndex: currentIdx, action: "skip" }]
  };
}

/**
 * Undoes the most recent assign or skip action.
 * @param {object} state
 * @returns {object}
 */
export function undoLastAction(state) {
  if (!state || !Array.isArray(state.history) || state.history.length === 0) {
    return state;
  }

  const last = state.history[state.history.length - 1];
  const nextHistory = state.history.slice(0, -1);

  if (last.action === "skip") {
    return {
      ...state,
      skippedIndices: state.skippedIndices.filter((idx) => idx !== last.trackIndex),
      history: nextHistory
    };
  }

  if (last.action === "assign") {
    return {
      ...state,
      buckets: state.buckets.map((b) =>
        b.id === last.bucketId
          ? {
              ...b,
              trackIndices: b.trackIndices.filter((idx) => idx !== last.trackIndex)
            }
          : b
      ),
      history: nextHistory
    };
  }

  return state;
}

/**
 * Moves all skipped songs back into the unsorted queue.
 * @param {object} state
 * @returns {object}
 */
export function requeueSkipped(state) {
  if (!state) return state;
  return {
    ...state,
    skippedIndices: [],
    history: state.history.filter((h) => h.action !== "skip")
  };
}

/**
 * Converts non-empty Quick Sort buckets into Preview & Create proposal groups.
 * @param {Array<object>} tracks
 * @param {object} state
 * @returns {Array<{ id: string, name: string, tracks: Array<object> }>}
 */
export function buildProposalFromQuickSort(tracks, state) {
  if (!Array.isArray(tracks) || !state?.buckets) return [];
  return state.buckets
    .filter((b) => b.trackIndices.length > 0)
    .map((b) => ({
      id: `qs_${b.id}`,
      name: b.name,
      tracks: b.trackIndices
        .map((idx) => tracks[idx])
        .filter(Boolean)
        .map((t, i) => ({ ...t, playlistIndex: b.trackIndices[i] }))
    }));
}
