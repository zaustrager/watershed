import fs from "node:fs/promises";
import path from "node:path";

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), ".watershed-data");

/**
 * Reads a JSON file from disk, returning null if it does not exist.
 * @param {string} filePath
 * @returns {Promise<object|null>}
 */
async function readJsonOrNull(filePath) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

/**
 * Writes a JSON file atomically (via temp file + rename) inside dataDir.
 * @param {string} dataDir
 * @param {string} fileName
 * @param {object} data
 */
async function writeJsonAtomic(dataDir, fileName, data) {
  await fs.mkdir(dataDir, { recursive: true });
  const targetPath = path.join(dataDir, fileName);
  const tempPath = path.join(dataDir, `${fileName}.${process.pid}.tmp`);
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tempPath, targetPath);
}

export function createLocalStore(dataDir = DEFAULT_DATA_DIR) {
  const authPath = path.join(dataDir, "auth.json");
  const cachePath = path.join(dataDir, "playlist-cache.json");
  const creationLogPath = path.join(dataDir, "creation-log.json");
  const quickSortPath = path.join(dataDir, "quick-sort.json");
  const isrcTagsPath = path.join(dataDir, "isrc-tags-cache.json");

  return {
    async getAuth() {
      return readJsonOrNull(authPath);
    },

    async saveAuth(authData) {
      await writeJsonAtomic(dataDir, "auth.json", authData);
    },

    async clearAuth() {
      try {
        await fs.unlink(authPath);
      } catch (err) {
        if (!err || err.code !== "ENOENT") throw err;
      }
    },

    async getPlaylistCache() {
      return readJsonOrNull(cachePath);
    },

    async savePlaylistCache(cacheData) {
      await writeJsonAtomic(dataDir, "playlist-cache.json", cacheData);
    },

    async getCreationLog() {
      return (await readJsonOrNull(creationLogPath)) || { entries: {} };
    },

    async saveCreationLog(logData) {
      await writeJsonAtomic(dataDir, "creation-log.json", logData);
    },

    async getQuickSort() {
      return readJsonOrNull(quickSortPath);
    },

    async saveQuickSort(quickSortData) {
      await writeJsonAtomic(dataDir, "quick-sort.json", quickSortData);
    },

    async getIsrcTagCache() {
      return (await readJsonOrNull(isrcTagsPath)) || {};
    },

    async saveIsrcTagCache(tagCache) {
      await writeJsonAtomic(dataDir, "isrc-tags-cache.json", tagCache);
    }
  };
}
