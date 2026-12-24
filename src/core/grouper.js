/**
 * Pure grouping, combined-rule matching, and duplicate detection logic.
 * Free of any UI or Spotify API dependencies; runs in both Node and browser.
 */

export const DIMENSIONS = [
  { id: "added_year", label: "Year added" },
  { id: "added_season", label: "Season added" },
  { id: "added_month", label: "Month added" },
  { id: "release_decade", label: "Release decade" },
  { id: "artist", label: "Primary artist" }
];

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
];

/**
 * Parses an ISO date/timestamp string into { year, month (1-12) } in UTC.
 * @param {string|null|undefined} iso
 * @returns {{ year: number, month: number } | null}
 */
function parseYearMonth(iso) {
  if (!iso || typeof iso !== "string") return null;
  const match = iso.match(/^(\d{4})(?:-(\d{2}))?/);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = match[2] ? Number.parseInt(match[2], 10) : 1;
  if (!Number.isFinite(year) || month < 1 || month > 12) return null;
  return { year, month };
}

/**
 * Returns { key, label, sortKey } for a given track and dimension ID.
 * @param {object} track
 * @param {string} dimension
 * @returns {{ key: string, label: string, sortKey: string }}
 */
export function getTrackDimensionValue(track, dimension) {
  switch (dimension) {
    case "added_year": {
      const ym = parseYearMonth(track?.addedAt);
      if (!ym) return { key: "unknown", label: "Unknown year added", sortKey: "9999" };
      const y = String(ym.year);
      return { key: y, label: `Added ${y}`, sortKey: y };
    }

    case "added_month": {
      const ym = parseYearMonth(track?.addedAt);
      if (!ym) return { key: "unknown", label: "Unknown month added", sortKey: "9999-99" };
      const mPadded = String(ym.month).padStart(2, "0");
      const key = `${ym.year}-${mPadded}`;
      return {
        key,
        label: `${MONTH_NAMES[ym.month - 1]} ${ym.year}`,
        sortKey: key
      };
    }

    case "added_season": {
      const ym = parseYearMonth(track?.addedAt);
      if (!ym) return { key: "unknown", label: "Unknown season added", sortKey: "9999-9" };
      const { year, month } = ym;
      if (month >= 3 && month <= 5) {
        return {
          key: `spring-${year}`,
          label: `Spring ${year}`,
          sortKey: `${year}-1`
        };
      }
      if (month >= 6 && month <= 8) {
        return {
          key: `summer-${year}`,
          label: `Summer ${year}`,
          sortKey: `${year}-2`
        };
      }
      if (month >= 9 && month <= 11) {
        return {
          key: `fall-${year}`,
          label: `Fall ${year}`,
          sortKey: `${year}-3`
        };
      }
      // Dec belongs to Winter spanning Dec (year) - Feb (year + 1)
      const winterStartYear = month === 12 ? year : year - 1;
      const winterEndShort = String(winterStartYear + 1).slice(-2);
      return {
        key: `winter-${winterStartYear}`,
        label: `Winter ${winterStartYear}–${winterEndShort}`,
        sortKey: `${winterStartYear}-4`
      };
    }

    case "release_decade": {
      const ym = parseYearMonth(track?.releaseDate);
      if (!ym) {
        return { key: "unknown", label: "Unknown decade", sortKey: "9999" };
      }
      const decade = Math.floor(ym.year / 10) * 10;
      const label = `${decade}s`;
      return { key: label, label, sortKey: String(decade).padStart(4, "0") };
    }

    case "artist": {
      const name = track?.artists?.[0]?.name?.trim();
      if (!name) {
        return { key: "unknown", label: "Unknown artist", sortKey: "zzzz" };
      }
      return {
        key: name.toLowerCase(),
        label: name,
        sortKey: name.toLowerCase()
      };
    }

    default:
      throw new Error(`Unsupported grouping dimension: ${dimension}`);
  }
}

/**
 * Detects duplicate tracks in a playlist by Spotify track ID and by ISRC.
 * @param {Array<object>} tracks
 * @returns {{
 *   totalDuplicateEntries: number,
 *   exactIdDuplicates: number,
 *   isrcDuplicates: number,
 *   flagsByIndex: Map<number, { isDuplicate: boolean, reasons: string[] }>
 * }}
 */
export function detectDuplicates(tracks) {
  const idCounts = new Map();
  const isrcToIds = new Map();

  for (const track of tracks) {
    if (track?.id) {
      idCounts.set(track.id, (idCounts.get(track.id) || 0) + 1);
    }
    if (track?.isrc) {
      if (!isrcToIds.has(track.isrc)) {
        isrcToIds.set(track.isrc, new Set());
      }
      if (track.id) {
        isrcToIds.get(track.isrc).add(track.id);
      }
    }
  }

  const flagsByIndex = new Map();
  let totalDuplicateEntries = 0;
  let exactIdDuplicates = 0;
  let isrcDuplicates = 0;

  tracks.forEach((track, index) => {
    const reasons = [];
    if (track?.id && (idCounts.get(track.id) || 0) > 1) {
      reasons.push("Same track appears multiple times");
      exactIdDuplicates += 1;
    }
    if (track?.isrc && (isrcToIds.get(track.isrc)?.size || 0) > 1) {
      reasons.push(`Same ISRC (${track.isrc}) under different track IDs`);
      isrcDuplicates += 1;
    }
    if (reasons.length > 0) {
      totalDuplicateEntries += 1;
      flagsByIndex.set(index, { isDuplicate: true, reasons });
    }
  });

  return {
    totalDuplicateEntries,
    exactIdDuplicates,
    isrcDuplicates,
    flagsByIndex
  };
}

/**
 * Groups tracks by one or more dimensions (combined with AND semantics).
 * Returns groups sorted chronologically/alphabetically by dimension sortKey.
 * @param {Array<object>} tracks
 * @param {string[]} dimensions
 * @param {object} [options]
 * @param {boolean} [options.sortNewestFirst]
 * @returns {{
 *   groups: Array<{
 *     id: string,
 *     label: string,
 *     sortKey: string,
 *     count: number,
 *     duplicateCount: number,
 *     tracks: Array<object>
 *   }>,
 *   duplicates: {
 *     totalDuplicateEntries: number,
 *     exactIdDuplicates: number,
 *     isrcDuplicates: number
 *   }
 * }}
 */
export function groupTracks(tracks, dimensions, options = {}) {
  if (!Array.isArray(tracks) || tracks.length === 0) {
    return {
      groups: [],
      duplicates: {
        totalDuplicateEntries: 0,
        exactIdDuplicates: 0,
        isrcDuplicates: 0
      }
    };
  }

  const activeDims = Array.isArray(dimensions) && dimensions.length > 0
    ? dimensions
    : ["added_year"];

  const dupInfo = detectDuplicates(tracks);
  const groupMap = new Map();

  tracks.forEach((track, index) => {
    const parts = activeDims.map((dim) => getTrackDimensionValue(track, dim));
    const groupId = parts.map((p) => p.key).join("__");
    const groupLabel = parts.map((p) => p.label).join(" · ");
    const sortKey = parts.map((p) => p.sortKey).join("|");
    const dupFlag = dupInfo.flagsByIndex.get(index) || {
      isDuplicate: false,
      reasons: []
    };

    if (!groupMap.has(groupId)) {
      groupMap.set(groupId, {
        id: groupId,
        label: groupLabel,
        sortKey,
        count: 0,
        duplicateCount: 0,
        tracks: []
      });
    }

    const group = groupMap.get(groupId);
    group.count += 1;
    if (dupFlag.isDuplicate) {
      group.duplicateCount += 1;
    }
    group.tracks.push({
      ...track,
      playlistIndex: index,
      isDuplicate: dupFlag.isDuplicate,
      duplicateReasons: dupFlag.reasons
    });
  });

  const groups = Array.from(groupMap.values()).sort((a, b) => {
    const cmp = a.sortKey.localeCompare(b.sortKey);
    return options.sortNewestFirst ? -cmp : cmp;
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

/**
 * Checks whether a single track satisfies all AND conditions in a rule.
 * Each condition is `{ dimension: string, key: string }`.
 * @param {object} track
 * @param {Array<{ dimension: string, key: string }>} conditions
 * @returns {boolean}
 */
export function matchesAllConditions(track, conditions) {
  if (!Array.isArray(conditions) || conditions.length === 0) return false;
  return conditions.every(
    (cond) => getTrackDimensionValue(track, cond.dimension).key === cond.key
  );
}

/**
 * Lists all distinct values available in `tracks` for a given dimension,
 * sorted by `sortKey` (useful for populating rule-builder dropdowns).
 * @param {Array<object>} tracks
 * @param {string} dimension
 * @returns {Array<{ key: string, label: string, count: number }>}
 */
export function listDimensionValues(tracks, dimension) {
  const map = new Map();
  for (const track of tracks || []) {
    const val = getTrackDimensionValue(track, dimension);
    if (!map.has(val.key)) {
      map.set(val.key, { ...val, count: 0 });
    }
    map.get(val.key).count += 1;
  }
  return Array.from(map.values()).sort((a, b) =>
    a.sortKey.localeCompare(b.sortKey)
  );
}

/**
 * Evaluates a list of custom AND-rule definitions against `tracks`,
 * returning matched groups (with song counts & duplicate flags) plus an
 * "Unmatched" bucket if any tracks didn't match any rule.
 * @param {Array<object>} tracks
 * @param {Array<{ id?: string, name: string, conditions: Array<{ dimension: string, key: string }> }>} rules
 * @returns {{
 *   groups: Array<object>,
 *   unmatchedCount: number,
 *   duplicates: object
 * }}
 */
export function splitByCustomRules(tracks, rules) {
  const dupInfo = detectDuplicates(tracks || []);
  const groups = (rules || []).map((rule, idx) => ({
    id: rule.id || `rule_${idx + 1}`,
    label: rule.name || `Rule ${idx + 1}`,
    conditions: rule.conditions || [],
    count: 0,
    duplicateCount: 0,
    tracks: []
  }));

  const unmatched = {
    id: "unmatched",
    label: "Unmatched",
    count: 0,
    duplicateCount: 0,
    tracks: []
  };

  (tracks || []).forEach((track, index) => {
    const dupFlag = dupInfo.flagsByIndex.get(index) || {
      isDuplicate: false,
      reasons: []
    };
    const enriched = {
      ...track,
      playlistIndex: index,
      isDuplicate: dupFlag.isDuplicate,
      duplicateReasons: dupFlag.reasons
    };

    let matchedAny = false;
    for (const group of groups) {
      if (matchesAllConditions(track, group.conditions)) {
        group.count += 1;
        if (dupFlag.isDuplicate) group.duplicateCount += 1;
        group.tracks.push(enriched);
        matchedAny = true;
      }
    }

    if (!matchedAny) {
      unmatched.count += 1;
      if (dupFlag.isDuplicate) unmatched.duplicateCount += 1;
      unmatched.tracks.push(enriched);
    }
  });

  return {
    groups,
    unmatched,
    unmatchedCount: unmatched.count,
    duplicates: {
      totalDuplicateEntries: dupInfo.totalDuplicateEntries,
      exactIdDuplicates: dupInfo.exactIdDuplicates,
      isrcDuplicates: dupInfo.isrcDuplicates
    }
  };
}
