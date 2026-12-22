const mongoose = require("mongoose");
const RepoSnapshot = require("../models/RepoSnapshot");
const { calculateHealthScore } = require("../utils/healthScore");

// In-memory fallback when MongoDB is disconnected
const memorySnapshots = new Map();

const isDbReady = () => mongoose.connection.readyState === 1;

const getUtcDateString = (date = new Date()) => date.toISOString().slice(0, 10);

const formatSnapshot = (doc) => ({
  repoFullName: doc.repoFullName,
  owner: doc.owner,
  repo: doc.repo,
  snapshotDate: doc.snapshotDate,
  stars: doc.stars || 0,
  forks: doc.forks || 0,
  watchers: doc.watchers || 0,
  openIssues: doc.openIssues || 0,
  healthScore: doc.healthScore || 0,
  language: doc.language || null,
  recordedAt: doc.recordedAt ? new Date(doc.recordedAt).toISOString() : new Date().toISOString()
});

/**
 * Record a daily snapshot for a repository.
 * Throttled to 1 snapshot per UTC day unless force=true.
 */
exports.recordSnapshot = async (repoData, { force = false } = {}) => {
  if (!repoData || !repoData.full_name) return null;

  const fullName = repoData.full_name.toLowerCase();
  const owner = repoData.owner?.login || fullName.split("/")[0];
  const repo = repoData.name || fullName.split("/")[1];
  const snapshotDate = getUtcDateString();
  const { score: healthScore } = calculateHealthScore(repoData);

  const payload = {
    repoFullName: fullName,
    owner,
    repo,
    snapshotDate,
    stars: repoData.stargazers_count ?? repoData.stars ?? 0,
    forks: repoData.forks_count ?? repoData.forks ?? 0,
    watchers: repoData.watchers_count ?? repoData.watchers ?? 0,
    openIssues: repoData.open_issues_count ?? repoData.openIssuesCount ?? 0,
    healthScore,
    language: repoData.language || null,
    recordedAt: new Date()
  };

  if (isDbReady()) {
    if (!force) {
      const existing = await RepoSnapshot.findOne({ repoFullName: fullName, snapshotDate }).lean();
      if (existing) {
        return formatSnapshot(existing);
      }
    }

    const doc = await RepoSnapshot.findOneAndUpdate(
      { repoFullName: fullName, snapshotDate },
      { $set: payload },
      { upsert: true, new: true }
    ).lean();

    return formatSnapshot(doc);
  }

  const list = memorySnapshots.get(fullName) || [];
  const idx = list.findIndex((s) => s.snapshotDate === snapshotDate);
  if (idx >= 0 && !force) {
    return list[idx];
  }
  const formatted = formatSnapshot(payload);
  if (idx >= 0) {
    list[idx] = formatted;
  } else {
    list.push(formatted);
  }
  memorySnapshots.set(fullName, list);
  return formatted;
};

/**
 * Retrieve chronological snapshots and compute deltas / regressions.
 */
exports.getRepoHistory = async (owner, repo, limit = 30) => {
  const fullName = `${owner}/${repo}`.toLowerCase();

  let snapshots = [];
  if (isDbReady()) {
    const docs = await RepoSnapshot.find({ repoFullName: fullName })
      .sort({ snapshotDate: -1 })
      .limit(limit)
      .lean();
    snapshots = docs.reverse().map(formatSnapshot);
  } else {
    snapshots = (memorySnapshots.get(fullName) || [])
      .slice(-limit)
      .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
  }

  const count = snapshots.length;
  const latest = count > 0 ? snapshots[count - 1] : null;
  const previous = count > 1 ? snapshots[count - 2] : null;
  const earliest = count > 1 ? snapshots[0] : null;

  const computeDelta = (curr, base) => {
    if (!curr || !base) {
      return { stars: 0, forks: 0, openIssues: 0, healthScore: 0 };
    }
    return {
      stars: curr.stars - base.stars,
      forks: curr.forks - base.forks,
      openIssues: curr.openIssues - base.openIssues,
      healthScore: curr.healthScore - base.healthScore
    };
  };

  const sincePrevious = computeDelta(latest, previous);
  const sinceEarliest = computeDelta(latest, earliest);

  const regressions = [];
  if (previous && sincePrevious.healthScore <= -5) {
    regressions.push({
      metric: "healthScore",
      severity: "warning",
      message: `Health score dropped by ${Math.abs(sincePrevious.healthScore)} pts since ${previous.snapshotDate}.`
    });
  }
  if (previous && sincePrevious.openIssues >= 15) {
    regressions.push({
      metric: "openIssues",
      severity: "warning",
      message: `Open issues increased by +${sincePrevious.openIssues} since ${previous.snapshotDate}.`
    });
  }

  return {
    repoFullName: `${owner}/${repo}`,
    count,
    snapshots,
    latest,
    deltas: {
      sincePrevious,
      sinceEarliest
    },
    regressions
  };
};
