const { githubRequestSafe } = require("../utils/githubApi");

const MS_PER_HOUR = 1000 * 60 * 60;
const MS_PER_DAY = MS_PER_HOUR * 24;

const computeMedian = (values) => {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
};

exports.getPullRequests = async (owner, repo) => {
  try {
    const [openPRs, closedPRs] = await Promise.all([
      githubRequestSafe(
        `/repos/${owner}/${repo}/pulls?state=open&per_page=100`
      ),
      githubRequestSafe(
        `/repos/${owner}/${repo}/pulls?state=closed&per_page=100`
      )
    ]);

    const open = Array.isArray(openPRs) ? openPRs : [];
    const closed = Array.isArray(closedPRs) ? closedPRs : [];
    const allPRs = [...open, ...closed];
    const now = Date.now();

    const merged = closed.filter((pr) => pr.merged_at !== null);
    const closedWithoutMerge = closed.filter((pr) => pr.merged_at === null);

    // Merge time calculations (in hours and days)
    const mergeHoursList = merged
      .map((pr) => {
        const created = new Date(pr.created_at).getTime();
        const mergedAt = new Date(pr.merged_at).getTime();
        return Math.max(0, (mergedAt - created) / MS_PER_HOUR);
      })
      .filter((h) => !Number.isNaN(h));

    const avgMergeHours =
      mergeHoursList.length > 0
        ? mergeHoursList.reduce((sum, h) => sum + h, 0) / mergeHoursList.length
        : 0;
    const medianMergeHours = computeMedian(mergeHoursList);
    const fastestMergeHours =
      mergeHoursList.length > 0 ? Math.min(...mergeHoursList) : 0;
    const slowestMergeHours =
      mergeHoursList.length > 0 ? Math.max(...mergeHoursList) : 0;

    // Merge speed buckets
    const speedBuckets = {
      under24h: 0,
      oneToThreeDays: 0,
      threeToSevenDays: 0,
      overSevenDays: 0
    };
    mergeHoursList.forEach((h) => {
      if (h < 24) speedBuckets.under24h++;
      else if (h < 72) speedBuckets.oneToThreeDays++;
      else if (h < 168) speedBuckets.threeToSevenDays++;
      else speedBuckets.overSevenDays++;
    });

    // Stale open PR detection (>14 days since updated_at, >30 days critical)
    const stalePRs = open
      .map((pr) => {
        const updatedMs = new Date(pr.updated_at || pr.created_at).getTime();
        const ageDays = Math.floor((now - new Date(pr.created_at).getTime()) / MS_PER_DAY);
        const inactiveDays = Math.floor((now - updatedMs) / MS_PER_DAY);
        return {
          id: pr.number,
          title: pr.title,
          url: pr.html_url,
          author: pr.user?.login || "Unknown",
          draft: Boolean(pr.draft),
          createdAt: pr.created_at,
          updatedAt: pr.updated_at,
          ageDays,
          inactiveDays,
          severity: inactiveDays >= 30 ? "critical" : "warning",
          reviewers: pr.requested_reviewers?.map((r) => r.login) || []
        };
      })
      .filter((pr) => pr.inactiveDays >= 14)
      .sort((a, b) => b.inactiveDays - a.inactiveDays);

    const draftCount = open.filter((pr) => pr.draft).length;
    const unreviewedOpenCount = open.filter(
      (pr) => !pr.draft && (!pr.requested_reviewers || pr.requested_reviewers.length === 0)
    ).length;

    return {
      openPRs: open.slice(0, 30).map((pr) => ({
        id: pr.number,
        title: pr.title,
        url: pr.html_url,
        createdAt: pr.created_at,
        updatedAt: pr.updated_at,
        ageDays: Math.floor((now - new Date(pr.created_at).getTime()) / MS_PER_DAY),
        author: pr.user?.login || "Unknown",
        labels: pr.labels?.map((l) => l.name) || [],
        draft: pr.draft || false,
        reviewers: pr.requested_reviewers?.map((r) => r.login) || []
      })),
      closedPRs: closed.slice(0, 30).map((pr) => ({
        id: pr.number,
        title: pr.title,
        url: pr.html_url,
        createdAt: pr.created_at,
        closedAt: pr.closed_at,
        mergedAt: pr.merged_at,
        author: pr.user?.login || "Unknown",
        merged: pr.merged_at !== null
      })),
      stalePRs,
      totalOpen: open.length,
      totalClosed: closed.length,
      totalMerged: merged.length,
      totalClosedWithoutMerge: closedWithoutMerge.length,
      totalPRs: allPRs.length,
      draftCount,
      unreviewedOpenCount,
      staleCount: stalePRs.length,
      mergeRate:
        allPRs.length > 0
          ? parseFloat(((merged.length / allPRs.length) * 100).toFixed(2))
          : 0,
      avgMergeTimeDays: parseFloat((avgMergeHours / 24).toFixed(2)),
      velocity: {
        avgMergeHours: parseFloat(avgMergeHours.toFixed(1)),
        medianMergeHours: parseFloat(medianMergeHours.toFixed(1)),
        medianMergeDays: parseFloat((medianMergeHours / 24).toFixed(2)),
        fastestMergeHours: parseFloat(fastestMergeHours.toFixed(1)),
        slowestMergeHours: parseFloat(slowestMergeHours.toFixed(1)),
        speedBuckets
      },
      prHealth:
        open.length === 0
          ? "Excellent"
          : open.length < 5
          ? "Good"
          : open.length < 20
          ? "Fair"
          : "Needs Attention"
    };
  } catch (error) {
    throw new Error(`Failed to fetch pull requests: ${error.message}`);
  }
};
