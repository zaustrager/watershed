import test from "node:test";
import assert from "node:assert/strict";
import {
  detectDuplicates,
  getTrackDimensionValue,
  groupTracks,
  listDimensionValues,
  matchesAllConditions,
  splitByCustomRules
} from "../src/core/grouper.js";

const SAMPLE_TRACKS = [
  {
    id: "t1",
    uri: "spotify:track:t1",
    title: "Pine Ridge",
    artists: [{ id: "a1", name: "River Choir" }],
    album: "Valley",
    releaseDate: "2014-06-01",
    addedAt: "2024-07-10T12:00:00Z",
    durationMs: 200000,
    isrc: "US1111400001"
  },
  {
    id: "t2",
    uri: "spotify:track:t2",
    title: "Cold Brook",
    artists: [{ id: "a2", name: "Alpine Mist" }],
    album: "Frost",
    releaseDate: "1998-11-20",
    addedAt: "2024-07-22T15:30:00Z",
    durationMs: 185000,
    isrc: "US2229800002"
  },
  {
    id: "t3",
    uri: "spotify:track:t3",
    title: "Snowmelt",
    artists: [{ id: "a1", name: "River Choir" }],
    album: "Thaw",
    releaseDate: "2019",
    addedAt: "2024-12-15T09:00:00Z",
    durationMs: 210000,
    isrc: "US1111900003"
  },
  {
    id: "t4",
    uri: "spotify:track:t4",
    title: "Ice Shelf",
    artists: [{ id: "a3", name: "Granite" }],
    album: "Peak",
    releaseDate: "2022-02-01",
    addedAt: "2025-01-20T18:00:00Z",
    durationMs: 195000,
    isrc: "US3332200004"
  }
];

test("extracts year, month, season (including Dec-Feb Winter), decade, and primary artist", () => {
  assert.equal(getTrackDimensionValue(SAMPLE_TRACKS[0], "added_year").label, "Added 2024");
  assert.equal(getTrackDimensionValue(SAMPLE_TRACKS[0], "added_month").label, "Jul 2024");
  assert.equal(getTrackDimensionValue(SAMPLE_TRACKS[0], "added_season").label, "Summer 2024");
  assert.equal(getTrackDimensionValue(SAMPLE_TRACKS[0], "release_decade").label, "2010s");
  assert.equal(getTrackDimensionValue(SAMPLE_TRACKS[0], "artist").label, "River Choir");

  // Dec 2024 and Jan 2025 both land in Winter 2024–25
  assert.equal(getTrackDimensionValue(SAMPLE_TRACKS[2], "added_season").label, "Winter 2024–25");
  assert.equal(getTrackDimensionValue(SAMPLE_TRACKS[3], "added_season").label, "Winter 2024–25");
  assert.equal(getTrackDimensionValue(SAMPLE_TRACKS[1], "release_decade").label, "1990s");
});

test("groupTracks combines dimensions (e.g., season added AND release decade) with accurate counts", () => {
  const result = groupTracks(SAMPLE_TRACKS, ["added_season", "release_decade"]);
  const labels = result.groups.map((g) => `${g.label} (${g.count})`);

  assert.deepEqual(labels, [
    "Summer 2024 · 1990s (1)",
    "Summer 2024 · 2010s (1)",
    "Winter 2024–25 · 2010s (1)",
    "Winter 2024–25 · 2020s (1)"
  ]);
});

test("detectDuplicates flags both exact track ID duplicates and same-ISRC different-ID duplicates", () => {
  const withDupes = [
    SAMPLE_TRACKS[0],
    { ...SAMPLE_TRACKS[0] }, // exact ID duplicate
    {
      ...SAMPLE_TRACKS[1],
      id: "t2_deluxe",
      uri: "spotify:track:t2_deluxe"
      // same ISRC as SAMPLE_TRACKS[1]
    },
    SAMPLE_TRACKS[1]
  ];

  const dupInfo = detectDuplicates(withDupes);
  assert.equal(dupInfo.totalDuplicateEntries, 4);
  assert.equal(dupInfo.exactIdDuplicates, 2);
  assert.equal(dupInfo.isrcDuplicates, 2);

  const grouped = groupTracks(withDupes, ["added_year"]);
  assert.equal(grouped.duplicates.totalDuplicateEntries, 4);
  assert.equal(grouped.groups[0].duplicateCount, 4);
  assert.equal(grouped.groups[0].tracks[0].isDuplicate, true);
});

test("splitByCustomRules evaluates combined AND rules and tracks unmatched songs", () => {
  const rules = [
    {
      name: "Summer 2024 + 2010s",
      conditions: [
        { dimension: "added_season", key: "summer-2024" },
        { dimension: "release_decade", key: "2010s" }
      ]
    }
  ];

  assert.equal(matchesAllConditions(SAMPLE_TRACKS[0], rules[0].conditions), true);
  assert.equal(matchesAllConditions(SAMPLE_TRACKS[1], rules[0].conditions), false);

  const split = splitByCustomRules(SAMPLE_TRACKS, rules);
  assert.equal(split.groups.length, 1);
  assert.equal(split.groups[0].count, 1);
  assert.equal(split.groups[0].tracks[0].id, "t1");
  assert.equal(split.unmatchedCount, 3);
});

test("listDimensionValues returns sorted distinct values with counts", () => {
  const artists = listDimensionValues(SAMPLE_TRACKS, "artist");
  assert.deepEqual(
    artists.map((a) => `${a.label}:${a.count}`),
    ["Alpine Mist:1", "Granite:1", "River Choir:2"]
  );
});
