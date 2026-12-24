/**
 * Normalizes raw Spotify `/playlists/{id}/items` entries into processable tracks
 * and an explicit list of unprocessable entries (local files, unavailable tracks,
 * or non-track items) so nothing is silently dropped.
 */

/**
 * Formats artist names from a raw Spotify track or episode object.
 * @param {object|null|undefined} item
 * @returns {string}
 */
function formatRawArtists(item) {
  if (!item) return "";
  if (Array.isArray(item.artists) && item.artists.length > 0) {
    return item.artists
      .map((a) => (a && typeof a.name === "string" ? a.name : ""))
      .filter(Boolean)
      .join(", ");
  }
  if (item.show && typeof item.show.name === "string") {
    return item.show.name;
  }
  return "";
}

/**
 * Builds an unprocessable item record for display to the user.
 * @param {number} index
 * @param {string} reason
 * @param {string} detail
 * @param {object|null|undefined} entry
 * @param {object|null|undefined} item
 * @returns {object}
 */
function makeUnprocessable(index, reason, detail, entry, item) {
  return {
    index,
    position: index + 1,
    reason,
    detail,
    title: item?.name || "(Unknown title)",
    artists: formatRawArtists(item) || "(Unknown artist)",
    uri: item?.uri || null,
    addedAt: entry?.added_at ?? null,
    isLocal: Boolean(entry?.is_local || item?.is_local),
    type: item?.type || "unknown"
  };
}

/**
 * Separates raw playlist item entries into normalized `tracks` and `unprocessable`.
 * @param {Array<object>} rawEntries
 * @returns {{ tracks: Array<object>, unprocessable: Array<object> }}
 */
export function normalizePlaylistItems(rawEntries) {
  if (!Array.isArray(rawEntries)) {
    return { tracks: [], unprocessable: [] };
  }

  const tracks = [];
  const unprocessable = [];

  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i];
    if (!entry || typeof entry !== "object") {
      unprocessable.push(
        makeUnprocessable(i, "unavailable", "Empty playlist entry", entry, null)
      );
      continue;
    }

    // Support both `item` and `track` property names across Spotify API versions.
    const item = entry.item ?? entry.track ?? null;

    if (entry.is_local === true || item?.is_local === true) {
      unprocessable.push(
        makeUnprocessable(i, "local_file", "Local file (not in Spotify catalog)", entry, item)
      );
      continue;
    }

    if (!item) {
      unprocessable.push(
        makeUnprocessable(i, "unavailable", "Track is null or removed from Spotify", entry, null)
      );
      continue;
    }

    if (item.type && item.type !== "track") {
      unprocessable.push(
        makeUnprocessable(
          i,
          "unsupported_type",
          `Unsupported item type: ${item.type}`,
          entry,
          item
        )
      );
      continue;
    }

    if (item.is_playable === false) {
      const reasonDetail = item.restrictions?.reason
        ? `Unavailable (${item.restrictions.reason})`
        : "Track is not playable in your market";
      unprocessable.push(
        makeUnprocessable(i, "unavailable", reasonDetail, entry, item)
      );
      continue;
    }

    if (!item.id || !item.uri) {
      unprocessable.push(
        makeUnprocessable(i, "missing_identifier", "Missing track ID or URI", entry, item)
      );
      continue;
    }

    tracks.push({
      id: item.id,
      uri: item.uri,
      title: typeof item.name === "string" ? item.name : "(Untitled)",
      artists: Array.isArray(item.artists)
        ? item.artists
            .filter((a) => a && typeof a.name === "string")
            .map((a) => ({ id: a.id ?? null, name: a.name }))
        : [],
      album: typeof item.album?.name === "string" ? item.album.name : "",
      releaseDate:
        typeof item.album?.release_date === "string" ? item.album.release_date : "",
      addedAt: typeof entry.added_at === "string" ? entry.added_at : null,
      durationMs: typeof item.duration_ms === "number" ? item.duration_ms : 0,
      isrc:
        typeof item.external_ids?.isrc === "string" ? item.external_ids.isrc : null
    });
  }

  return { tracks, unprocessable };
}
