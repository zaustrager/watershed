import test from "node:test";
import assert from "node:assert/strict";
import {
  groupTracksByGenre,
  mapTagsToGenre
} from "../src/core/genre-mapper.js";
import {
  DEFAULT_USER_AGENT,
  createMusicBrainzClient
} from "../src/musicbrainz/client.js";

const SAMPLE_MAP = {
  families: {
    Rock: {
      tags: ["rock", "classic rock"],
      subgenres: {
        "Indie & Alt": ["indie rock", "shoegaze"]
      }
    },
    Electronic: {
      tags: ["electronic"],
      subgenres: {
        "Ambient & Chill": ["ambient"]
      }
    }
  }
};

test("mapTagsToGenre prefers subgenre match over family match and sends untagged to Unsorted", () => {
  const m1 = mapTagsToGenre(
    [
      { name: "rock", count: 5 },
      { name: "indie rock", count: 3 }
    ],
    SAMPLE_MAP
  );
  assert.equal(m1.genre, "Rock");
  assert.equal(m1.subgenre, "Indie & Alt");
  assert.equal(m1.label, "Rock · Indie & Alt");

  const m2 = mapTagsToGenre([{ name: "classic rock", count: 2 }], SAMPLE_MAP);
  assert.equal(m2.genre, "Rock");
  assert.equal(m2.subgenre, null);
  assert.equal(m2.label, "Rock");

  const m3 = mapTagsToGenre([], SAMPLE_MAP);
  assert.equal(m3.genre, "Unsorted");
  assert.equal(m3.label, "Unsorted");

  const m4 = mapTagsToGenre([{ name: "unknown-obscure-tag", count: 1 }], SAMPLE_MAP);
  assert.equal(m4.label, "Unsorted");
});

test("groupTracksByGenre groups by subgenre or family and places Unsorted last", () => {
  const tracks = [
    { id: "t1", uri: "spotify:track:t1", title: "A", artists: [{ name: "X" }], isrc: "ISRC1" },
    { id: "t2", uri: "spotify:track:t2", title: "B", artists: [{ name: "Y" }], isrc: "ISRC2" },
    { id: "t3", uri: "spotify:track:t3", title: "C", artists: [{ name: "Z" }], isrc: null }
  ];
  const tagCache = {
    ISRC1: { tags: [{ name: "indie rock", count: 4 }] },
    ISRC2: { tags: [{ name: "rock", count: 2 }] }
  };

  const bySub = groupTracksByGenre(tracks, tagCache, SAMPLE_MAP, { level: "subgenre" });
  assert.deepEqual(
    bySub.groups.map((g) => `${g.label} (${g.count})`),
    ["Rock (1)", "Rock · Indie & Alt (1)", "Unsorted (1)"]
  );

  const byFam = groupTracksByGenre(tracks, tagCache, SAMPLE_MAP, { level: "family" });
  assert.deepEqual(
    byFam.groups.map((g) => `${g.label} (${g.count})`),
    ["Rock (2)", "Unsorted (1)"]
  );
});

test("MusicBrainz client sends descriptive User-Agent, enforces >= 1 req/sec, and handles 404", async () => {
  const headersSeen = [];
  const sleeps = [];
  let fakeNow = 10_000;

  const client = createMusicBrainzClient({
    minIntervalMs: 1100,
    nowImpl: () => fakeNow,
    sleepImpl: async (ms) => {
      sleeps.push(ms);
      fakeNow += ms;
    },
    fetchImpl: async (url, init) => {
      headersSeen.push(init.headers["User-Agent"]);
      if (url.includes("MISSING")) {
        return new Response("", { status: 404 });
      }
      return new Response(
        JSON.stringify({
          recordings: [
            { id: "r1", tags: [{ name: "Ambient", count: 3 }] }
          ]
        }),
        { status: 200 }
      );
    }
  });

  const tags1 = await client.lookupTagsByIsrc("US123");
  assert.deepEqual(tags1, [{ name: "ambient", count: 3 }]);
  assert.equal(headersSeen[0], DEFAULT_USER_AGENT);

  // Second request immediately after should sleep >= 1100ms
  fakeNow += 100;
  const tags2 = await client.lookupTagsByIsrc("MISSING");
  assert.deepEqual(tags2, []);
  assert.deepEqual(sleeps, [1000]);
});
