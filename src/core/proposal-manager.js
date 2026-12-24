/**
 * Pure proposal editing and batching helpers for Milestone 3.
 * Runs in both Node and browser (no Node-only imports).
 */

export const MAX_SPOTIFY_ADD_BATCH = 100;

/**
 * Converts Split groups into editable proposal groups.
 * @param {Array<object>} groups
 * @returns {Array<{ id: string, name: string, tracks: Array<object> }>}
 */
export function createProposalFromGroups(groups) {
  if (!Array.isArray(groups)) return [];
  return groups
    .filter((g) => g && Array.isArray(g.tracks) && g.tracks.length > 0)
    .map((g, idx) => ({
      id: g.id || `group_${idx + 1}`,
      name: g.label || g.name || `Playlist ${idx + 1}`,
      tracks: g.tracks.map((t) => ({ ...t }))
    }));
}

/**
 * Renames a proposed group.
 * @param {Array<object>} proposal
 * @param {string} groupId
 * @param {string} newName
 * @returns {Array<object>}
 */
export function renameProposalGroup(proposal, groupId, newName) {
  const trimmed = String(newName || "").trim();
  return proposal.map((g) =>
    g.id === groupId ? { ...g, name: trimmed || g.name } : g
  );
}

/**
 * Discards a proposed group by ID.
 * @param {Array<object>} proposal
 * @param {string} groupId
 * @returns {Array<object>}
 */
export function discardProposalGroup(proposal, groupId) {
  return proposal.filter((g) => g.id !== groupId);
}

/**
 * Removes a single track (by playlistIndex, or track index fallback) from a group.
 * Discards the group if it becomes empty.
 * @param {Array<object>} proposal
 * @param {string} groupId
 * @param {number} trackIdxInGroup
 * @returns {Array<object>}
 */
export function removeTrackFromProposalGroup(proposal, groupId, trackIdxInGroup) {
  return proposal
    .map((g) => {
      if (g.id !== groupId) return g;
      const nextTracks = g.tracks.filter((_, idx) => idx !== trackIdxInGroup);
      return { ...g, tracks: nextTracks };
    })
    .filter((g) => g.tracks.length > 0);
}

/**
 * Merges 2 or more selected groups into a single group with `mergedName`,
 * placing it at the position of the first selected group.
 * Deduplicates identical playlist entries by `playlistIndex` (if present) or `uri`.
 * @param {Array<object>} proposal
 * @param {string[]} selectedIds
 * @param {string} mergedName
 * @returns {Array<object>}
 */
export function mergeProposalGroups(proposal, selectedIds, mergedName) {
  const idSet = new Set(selectedIds || []);
  if (idSet.size < 2) return proposal;

  const selected = proposal.filter((g) => idSet.has(g.id));
  if (selected.length < 2) return proposal;

  const seenKeys = new Set();
  const mergedTracks = [];
  for (const g of selected) {
    for (const t of g.tracks) {
      const key =
        typeof t.playlistIndex === "number" ? `idx:${t.playlistIndex}` : `uri:${t.uri}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        mergedTracks.push(t);
      }
    }
  }

  const targetName =
    String(mergedName || "").trim() ||
    selected.map((g) => g.name).join(" + ");

  const firstId = selected[0].id;
  const result = [];
  for (const g of proposal) {
    if (!idSet.has(g.id)) {
      result.push(g);
    } else if (g.id === firstId) {
      result.push({
        id: `merged_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: targetName,
        tracks: mergedTracks
      });
    }
  }
  return result;
}

/**
 * Splits an array into chunks of at most `size` (default 100 for Spotify).
 * @template T
 * @param {T[]} items
 * @param {number} [size]
 * @returns {T[][]}
 */
export function chunkBatches(items, size = MAX_SPOTIFY_ADD_BATCH) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const batches = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}
