/**
 * Pure genre/sub-genre mapping and grouping logic for Milestone 5.
 * Runs in both Node and browser (no Node-only imports).
 */

import { detectDuplicates } from "./grouper.js";

/**
 * Normalizes a tag entry (`{ name, count }` or string) into `{ name, count }`.
 * @param {string|{ name: string, count?: number }} tag
 * @returns {{ name: string, count: number } | null}
 */
function normalizeTag(tag) {
  if (typeof tag === "string") {
    const name = tag.trim().toLowerCase();
    return name ? { name, count: 1 } : null;
  }
  if (tag && typeof tag.name === "string") {
    const name = tag.name.trim().toLowerCase();
    return name ? { name, count: typeof tag.count === "number" ? tag.count : 1 } : null;
  }
  return null;
}

/**
 * Maps a track's MusicBrainz tags to a genre & optional sub-genre using `genreMap`.
 * Sub-genres are checked before top-level family tags so more specific tags win.
 * Songs without tags or without a matching rule go to "Unsorted".
 *
 * @param {Array<string|{ name: string, count?: number }>} rawTags
 * @param {object} genreMap
 * @returns {{ genre: string, subgenre: string|null, label: string, matchedTag: string|null }}
 */
export function mapTagsToGenre(rawTags, genreMap) {
  const tags = (Array.isArray(rawTags) ? rawTags : [])
    .map(normalizeTag)
    .filter(Boolean)
    .sort((a, b) => b.count - a.count);

  if (tags.length === 0 || !genreMap?.families) {
    return { genre: "Unsorted", subgenre: null, label: "Unsorted", matchedTag: null };
  }

  const families = genreMap.families;

  // Build lookup tables for subgenres (priority) and family tags.
  const subgenreLookup = new Map();
  const familyLookup = new Map();

  for (const [familyName, config] of Object.entries(families)) {
    if (!config || typeof config !== "object") continue;

    if (config.subgenres && typeof config.subgenres === "object") {
      for (const [subName, subTags] of Object.entries(config.subgenres)) {
        for (const t of Array.isArray(subTags) ? subTags : []) {
          const key = String(t).trim().toLowerCase();
          if (key && !subgenreLookup.has(key)) {
            subgenreLookup.set(key, {
              genre: familyName,
              subgenre: subName,
              label: `${familyName} · ${subName}`
            });
          }
        }
      }
    }

    for (const t of Array.isArray(config.tags) ? config.tags : []) {
      const key = String(t).trim().toLowerCase();
      if (key && !familyLookup.has(key)) {
        familyLookup.set(key, {
          genre: familyName,
          subgenre: null,
          label: familyName
        });
      }
    }
  }

  // First pass: check subgenres by tag priority (highest vote count first).
  for (const tag of tags) {
    const subMatch = subgenreLookup.get(tag.name);
    if (subMatch) {
      return { ...subMatch, matchedTag: tag.name };
    }
  }

  // Second pass: check top-level genre family tags.
  for (const tag of tags) {
    const famMatch = familyLookup.get(tag.name);
    if (famMatch) {
      return { ...famMatch, matchedTag: tag.name };
    }
  }

  return { genre: "Unsorted", subgenre: null, label: "Unsorted", matchedTag: null };
}

/**
 * Groups tracks by mapped genre/sub-genre using cached MusicBrainz tags.
 * Tracks without ISRCs or without matching tags go to "Unsorted".
 *
 * @param {Array<object>} tracks
 * @param {Record<string, { tags: Array<object> }>} tagCache
 * @param {object} genreMap
 * @param {{ level?: "subgenre" | "family" }} [options]
 * @returns {{ groups: Array<object>, duplicates: object }}
 */
export function groupTracksByGenre(tracks, tagCache, genreMap, options = {}) {
  const level = options.level === "family" ? "family" : "subgenre";
  const dupInfo = detectDuplicates(tracks || []);
  const groupMap = new Map();

  (tracks || []).forEach((track, index) => {
    const cached = track?.isrc ? tagCache?.[track.isrc] : null;
    const rawTags = cached?.tags || [];
    const mapped = mapTagsToGenre(rawTags, genreMap);

    const groupLabel = level === "family" ? mapped.genre : mapped.label;
    const groupId = `genre_${groupLabel.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
    const dupFlag = dupInfo.flagsByIndex.get(index) || {
      isDuplicate: false,
      reasons: []
    };

    if (!groupMap.has(groupId)) {
      groupMap.set(groupId, {
        id: groupId,
        label: groupLabel,
        isUnsorted: mapped.genre === "Unsorted",
        count: 0,
        duplicateCount: 0,
        tracks: []
      });
    }

    const group = groupMap.get(groupId);
    group.count += 1;
    if (dupFlag.isDuplicate) group.duplicateCount += 1;
    group.tracks.push({
      ...track,
      playlistIndex: index,
      isDuplicate: dupFlag.isDuplicate,
      duplicateReasons: dupFlag.reasons,
      genreTags: rawTags.map((t) => t.name || t).slice(0, 5),
      matchedTag: mapped.matchedTag
    });
  });

  const groups = Array.from(groupMap.values()).sort((a, b) => {
    if (a.isUnsorted !== b.isUnsorted) return a.isUnsorted ? 1 : -1;
    return b.count - a.count || a.label.localeCompare(b.label);
  });

  return {
    groups,
    duplicates: {
      totalDuplicateEntries: dupInfo.totalDuplicateEntries,
      exactIdDuplicates: dupInfo.exactIdDuplicates,
      isrcDuplicates: dupInfo.isrcDuplicates
    }
  };
}
