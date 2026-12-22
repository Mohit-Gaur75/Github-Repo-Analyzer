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

const analyzeReviewsAndTeam = async (owner, repo, open, closed) => {
  const allPRs = [...open, ...closed];
  const authorMap = new Map();

  allPRs.forEach((pr) => {
    const login = pr.user?.login;
    if (!login) return;
    if (!authorMap.has(login)) {
      authorMap.set(login, {
        login,
        avatarUrl: pr.user?.avatar_url || null,
        opened: 0,
        merged: 0,
        open: 0
      });
    }
    const entry = authorMap.get(login);
    entry.opened++;
    if (pr.merged_at) entry.merged++;
    else if (pr.state === "open") entry.open++;
  });

  const topAuthors = Array.from(authorMap.values())
    .map((a) => ({
      ...a,
      mergeRate: a.opened > 0 ? parseFloat(((a.merged / a.opened) * 100).toFixed(1)) : 0
    }))
    .sort((a, b) => b.opened - a.opened)
    .slice(0, 10);

  // Sample up to 12 recent non-draft PRs for review latency & reviewer leaderboard
  const samplePool = [
    ...closed.filter((pr) => pr.merged_at).slice(0, 8),
    ...open.filter((pr) => !pr.draft).slice(0, 4)
  ].slice(0, 12);

  const reviewResponses = await Promise.all(
    samplePool.map((pr) =>
      githubRequestSafe(`/repos/${owner}/${repo}/pulls/${pr.number}/reviews`).then(
        (reviews) => ({ pr, reviews: Array.isArray(reviews) ? reviews : [] })
      )
    )
  );

  const firstReviewHoursList = [];
  const reviewerMap = new Map();

  reviewResponses.forEach(({ pr, reviews }) => {
    const prAuthor = pr.user?.login;
    const prCreatedMs = new Date(pr.created_at).getTime();

    const validReviews = reviews.filter(
      (r) => r.user?.login && r.user.login !== prAuthor && r.submitted_at
    );

    if (validReviews.length > 0) {
      const sortedReviews = [...validReviews].sort(
        (a, b) => new Date(a.submitted_at) - new Date(b.submitted_at)
      );
      const firstMs = new Date(sortedReviews[0].submitted_at).getTime();
      if (firstMs >= prCreatedMs) {
        firstReviewHoursList.push((firstMs - prCreatedMs) / MS_PER_HOUR);
      }
    }

    // Track per-reviewer stats (deduplicate multiple comments per PR for response time, count all reviews)
    const seenPrForReviewer = new Set();
    validReviews.forEach((rev) => {
      const login = rev.user.login;
      if (!reviewerMap.has(login)) {
        reviewerMap.set(login, {
          login,
          avatarUrl: rev.user.avatar_url || null,
          totalReviews: 0,
          approvals: 0,
          changesRequested: 0,
          comments: 0,
          responseHoursSum: 0,
          prsReviewed: 0
        });
      }
      const rEntry = reviewerMap.get(login);
      rEntry.totalReviews++;
      if (rev.state === "APPROVED") rEntry.approvals++;
      else if (rev.state === "CHANGES_REQUESTED") rEntry.changesRequested++;
      else rEntry.comments++;

      if (!seenPrForReviewer.has(login)) {
        seenPrForReviewer.add(login);
        rEntry.prsReviewed++;
        const revMs = new Date(rev.submitted_at).getTime();
        if (revMs >= prCreatedMs) {
          rEntry.responseHoursSum += (revMs - prCreatedMs) / MS_PER_HOUR;
        }
      }
    });
  });

  const avgFirstReviewHours =
    firstReviewHoursList.length > 0
      ? firstReviewHoursList.reduce((s, h) => s + h, 0) / firstReviewHoursList.length
      : 0;
  const medianFirstReviewHours = computeMedian(firstReviewHoursList);

  const reviewerLeaderboard = Array.from(reviewerMap.values())
    .map((r) => ({
      login: r.login,
      avatarUrl: r.avatarUrl,
      totalReviews: r.totalReviews,
      prsReviewed: r.prsReviewed,
      approvals: r.approvals,
      changesRequested: r.changesRequested,
      comments: r.comments,
      avgResponseHours:
        r.prsReviewed > 0 ? parseFloat((r.responseHoursSum / r.prsReviewed).toFixed(1)) : 0
    }))
    .sort((a, b) => b.totalReviews - a.totalReviews)
    .slice(0, 10);

  return {
    reviewLatency: {
      sampledPRs: samplePool.length,
      reviewedPRs: firstReviewHoursList.length,
      avgFirstReviewHours: parseFloat(avgFirstReviewHours.toFixed(1)),
      medianFirstReviewHours: parseFloat(medianFirstReviewHours.toFixed(1))
    },
    team: {
      reviewerLeaderboard,
      topAuthors
    }
  };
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

    const { reviewLatency, team } = await analyzeReviewsAndTeam(
      owner,
      repo,
      open,
      closed
    );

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
      reviewLatency,
      team,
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
