/**
 * Watchlist Service
 * Persists watchlisted repositories in MongoDB (WatchlistItem) with an
 * in-memory fallback when the database is unavailable.
 */

const mongoose = require("mongoose");
const WatchlistItem = require("../models/WatchlistItem");

const memoryWatchlist = new Map();

const isDbReady = () => mongoose.connection.readyState === 1;

const formatItem = (doc) => ({
  owner: doc.owner,
  repo: doc.repo,
  fullName: doc.fullName,
  note: doc.note || "",
  stars: doc.stars || 0,
  forks: doc.forks || 0,
  language: doc.language || null,
  description: doc.description || null,
  addedAt: doc.addedAt ? new Date(doc.addedAt).toISOString() : new Date().toISOString(),
  updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString()
});

/**
 * Get all watchlisted repositories
 */
exports.getAllWatchlist = async () => {
  if (isDbReady()) {
    const docs = await WatchlistItem.find({}).sort({ addedAt: -1 }).lean();
    return docs.map(formatItem);
  }

  return Array.from(memoryWatchlist.values()).sort(
    (a, b) => new Date(b.addedAt) - new Date(a.addedAt)
  );
};

/**
 * Add or update a repository in watchlist
 */
exports.addRepoToWatchlist = async ({ owner, repo, note = "", metadata = {} }) => {
  if (!owner || !repo) {
    throw new Error("Owner and repo are required");
  }

  const fullName = `${owner}/${repo}`;
  const key = fullName.toLowerCase();

  if (isDbReady()) {
    const existing = await WatchlistItem.findOne({ key }).lean();
    const update = {
      key,
      owner,
      repo,
      fullName,
      note: typeof note === "string" ? note.trim() : existing?.note || "",
      stars: metadata.stars ?? existing?.stars ?? 0,
      forks: metadata.forks ?? existing?.forks ?? 0,
      language: metadata.language ?? existing?.language ?? null,
      description: metadata.description ?? existing?.description ?? null
    };

    const doc = await WatchlistItem.findOneAndUpdate(
      { key },
      { $set: update },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();

    return formatItem(doc);
  }

  const existingMem = memoryWatchlist.get(key);
  const item = {
    owner,
    repo,
    fullName,
    note: typeof note === "string" ? note.trim() : existingMem?.note || "",
    stars: metadata.stars ?? existingMem?.stars ?? 0,
    forks: metadata.forks ?? existingMem?.forks ?? 0,
    language: metadata.language ?? existingMem?.language ?? null,
    description: metadata.description ?? existingMem?.description ?? null,
    addedAt: existingMem?.addedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  memoryWatchlist.set(key, item);
  return item;
};

/**
 * Remove repository from watchlist
 */
exports.removeRepoFromWatchlist = async (owner, repo) => {
  const key = `${owner}/${repo}`.toLowerCase();

  if (isDbReady()) {
    const res = await WatchlistItem.deleteOne({ key });
    return { removed: res.deletedCount > 0, fullName: `${owner}/${repo}` };
  }

  const existed = memoryWatchlist.delete(key);
  return { removed: existed, fullName: `${owner}/${repo}` };
};

/**
 * Check if a repository is in the watchlist
 */
exports.isRepoWatchlisted = async (owner, repo) => {
  const key = `${owner}/${repo}`.toLowerCase();

  if (isDbReady()) {
    const count = await WatchlistItem.countDocuments({ key });
    return count > 0;
  }

  return memoryWatchlist.has(key);
};

/**
 * Clear entire watchlist
 */
exports.clearAllWatchlist = async () => {
  if (isDbReady()) {
    const res = await WatchlistItem.deleteMany({});
    return { clearedCount: res.deletedCount || 0 };
  }

  const count = memoryWatchlist.size;
  memoryWatchlist.clear();
  return { clearedCount: count };
};
