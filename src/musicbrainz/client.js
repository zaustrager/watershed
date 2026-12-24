/**
 * MusicBrainz Web Service v2 ISRC tag lookup client.
 * Enforces MusicBrainz rules: at most 1 request per second and a descriptive User-Agent.
 */

const MUSICBRAINZ_BASE = "https://musicbrainz.org/ws/2";
export const DEFAULT_USER_AGENT =
  "Watershed/0.1.0 (https://github.com/local/watershed-personal)";
export const MIN_REQUEST_INTERVAL_MS = 1100;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Aggregates and deduplicates tags from MusicBrainz recordings for an ISRC.
 * @param {object} data
 * @returns {Array<{ name: string, count: number }>}
 */
export function extractTagsFromMusicBrainzResponse(data) {
  const recordings = Array.isArray(data?.recordings) ? data.recordings : [];
  const counts = new Map();

  for (const rec of recordings) {
    const tags = Array.isArray(rec?.tags) ? rec.tags : [];
    for (const tag of tags) {
      if (!tag || typeof tag.name !== "string") continue;
      const name = tag.name.trim().toLowerCase();
      if (!name) continue;
      const vote = typeof tag.count === "number" ? tag.count : 1;
      counts.set(name, (counts.get(name) || 0) + vote);
    }
  }

  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Creates a rate-limited MusicBrainz client (<= 1 request/sec).
 * @param {object} [options]
 */
export function createMusicBrainzClient(options = {}) {
  const {
    userAgent = DEFAULT_USER_AGENT,
    minIntervalMs = MIN_REQUEST_INTERVAL_MS,
    fetchImpl = fetch,
    sleepImpl = sleep,
    nowImpl = () => Date.now()
  } = options;

  let lastRequestAt = 0;

  async function waitForRateSlot() {
    const elapsed = nowImpl() - lastRequestAt;
    if (lastRequestAt > 0 && elapsed < minIntervalMs) {
      await sleepImpl(minIntervalMs - elapsed);
    }
    lastRequestAt = nowImpl();
  }

  return {
    async lookupTagsByIsrc(isrc) {
      const cleanIsrc = String(isrc || "").trim();
      if (!cleanIsrc) return [];

      const url = `${MUSICBRAINZ_BASE}/isrc/${encodeURIComponent(cleanIsrc)}?fmt=json&inc=tags`;

      for (let attempt = 0; attempt < 3; attempt++) {
        await waitForRateSlot();
        const response = await fetchImpl(url, {
          headers: {
            "User-Agent": userAgent,
            Accept: "application/json"
          }
        });

        if (response.status === 404) {
          return [];
        }

        if (response.status === 503 || response.status === 429) {
          const retryAfter = Number.parseInt(
            response.headers.get("Retry-After") || "2",
            10
          );
          await sleepImpl((Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 2) * 1000);
          continue;
        }

        if (!response.ok) {
          throw new Error(`MusicBrainz HTTP ${response.status}`);
        }

        const data = await response.json();
        return extractTagsFromMusicBrainzResponse(data);
      }

      throw new Error("MusicBrainz rate limit exceeded after retries");
    }
  };
}
