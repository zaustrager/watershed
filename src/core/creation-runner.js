import crypto from "node:crypto";

/**
 * Computes a deterministic signature for a proposed playlist so running twice
 * does not create duplicate playlists, and partial runs can resume.
 * @param {string} sourcePlaylistId
 * @param {string} name
 * @param {string[]} uris
 * @returns {string}
 */
export function computeGroupSignature(sourcePlaylistId, name, uris) {
  const payload = JSON.stringify({
    sourcePlaylistId: sourcePlaylistId || "",
    name: String(name || "").trim(),
    uris: Array.isArray(uris) ? uris : []
  });
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 24);
}

/**
 * Executes a confirmed playlist creation plan with idempotency and resume support.
 * Saves `log` after creating each playlist and after every batch of added items.
 *
 * @param {object} params
 * @param {string} params.sourcePlaylistId
 * @param {Array<{ name: string, uris: string[] }>} params.groups
 * @param {{ entries: Record<string, object> }} params.log
 * @param {(log: object) => Promise<void>} params.saveLog
 * @param {(name: string, description: string) => Promise<{ id: string, name: string, url: string | null }>} params.createPlaylist
 * @param {(playlistId: string, uris: string[], onBatchAdded: Function) => Promise<void>} params.addItems
 * @param {(event: object) => void} [params.onProgress]
 * @returns {Promise<{ created: number, resumed: number, skipped: number, log: object }>}
 */
export async function executeCreationPlan({
  sourcePlaylistId,
  groups,
  log,
  saveLog,
  createPlaylist,
  addItems,
  onProgress
}) {
  const currentLog = log && log.entries ? log : { entries: {} };
  let created = 0;
  let resumed = 0;
  let skipped = 0;

  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    const name = String(group.name || "").trim();
    const uris = Array.isArray(group.uris) ? group.uris.filter(Boolean) : [];
    if (!name || uris.length === 0) continue;

    const signature = computeGroupSignature(sourcePlaylistId, name, uris);
    let entry = currentLog.entries[signature];

    if (entry && entry.status === "completed") {
      skipped += 1;
      onProgress?.({
        type: "group_skipped",
        index: i + 1,
        totalGroups: groups.length,
        name,
        spotifyPlaylistId: entry.spotifyPlaylistId,
        spotifyPlaylistUrl: entry.spotifyPlaylistUrl
      });
      continue;
    }

    if (!entry) {
      onProgress?.({
        type: "creating_playlist",
        index: i + 1,
        totalGroups: groups.length,
        name,
        totalTracks: uris.length
      });

      const playlist = await createPlaylist(
        name,
        `Created by Watershed from ${sourcePlaylistId}`
      );

      entry = {
        signature,
        sourcePlaylistId,
        name,
        spotifyPlaylistId: playlist.id,
        spotifyPlaylistUrl: playlist.url || null,
        totalTracks: uris.length,
        addedCount: 0,
        status: "in_progress",
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      currentLog.entries[signature] = entry;
      await saveLog(currentLog);
      created += 1;
    } else {
      resumed += 1;
      onProgress?.({
        type: "resuming_playlist",
        index: i + 1,
        totalGroups: groups.length,
        name,
        alreadyAdded: entry.addedCount || 0,
        totalTracks: uris.length
      });
    }

    const startOffset = entry.addedCount || 0;
    const remainingUris = uris.slice(startOffset);

    if (remainingUris.length > 0) {
      await addItems(entry.spotifyPlaylistId, remainingUris, async (batchInfo) => {
        entry.addedCount = startOffset + batchInfo.totalAdded;
        entry.updatedAt = new Date().toISOString();
        await saveLog(currentLog);
        onProgress?.({
          type: "batch_added",
          index: i + 1,
          totalGroups: groups.length,
          name,
          addedCount: entry.addedCount,
          totalTracks: uris.length
        });
      });
    }

    entry.addedCount = uris.length;
    entry.status = "completed";
    entry.completedAt = new Date().toISOString();
    entry.updatedAt = entry.completedAt;
    await saveLog(currentLog);

    onProgress?.({
      type: "group_completed",
      index: i + 1,
      totalGroups: groups.length,
      name,
      spotifyPlaylistId: entry.spotifyPlaylistId,
      spotifyPlaylistUrl: entry.spotifyPlaylistUrl,
      totalTracks: uris.length
    });
  }

  return { created, resumed, skipped, log: currentLog };
}
