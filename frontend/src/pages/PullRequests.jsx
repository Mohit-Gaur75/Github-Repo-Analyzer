import { useEffect, useState, useMemo } from "react";
import { useParams, Link } from "react-router-dom";
import { getPullRequests } from "../api/apiService";
import LoadingSpinner from "../components/LoadingSpinner";
import ErrorMessage from "../components/ErrorMessage";
import RepoNav from "../components/RepoNav";
import { timeAgo } from "../utils/helpers";

const formatHours = (hours) => {
  if (!hours || hours <= 0) return "0h";
  if (hours < 24) return `${hours.toFixed(1)}h`;
  return `${(hours / 24).toFixed(1)}d`;
};

function PullRequests() {
  const { owner, repo } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("open"); // "open" | "stale" | "closed"
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    getPullRequests(owner, repo)
      .then((res) => setData(res.data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [owner, repo]);

  const filteredList = useMemo(() => {
    if (!data) return [];
    const source =
      tab === "stale"
        ? data.stalePRs || []
        : tab === "closed"
        ? data.closedPRs || []
        : data.openPRs || [];

    if (!searchQuery.trim()) return source;
    const q = searchQuery.toLowerCase();
    return source.filter(
      (pr) =>
        pr.title?.toLowerCase().includes(q) ||
        pr.author?.toLowerCase().includes(q) ||
        String(pr.id).includes(q)
    );
  }, [data, tab, searchQuery]);

  if (loading) return <LoadingSpinner message="Analyzing pull requests, review latency & bottlenecks..." />;
  if (error) return <ErrorMessage message={error} />;
  if (!data) return null;

  const velocity = data.velocity || {};
  const buckets = velocity.speedBuckets || {};
  const reviewLatency = data.reviewLatency || {};
  const reviewers = data.team?.reviewerLeaderboard || [];
  const topAuthors = data.team?.topAuthors || [];

  const totalBucketed =
    (buckets.under24h || 0) +
    (buckets.oneToThreeDays || 0) +
    (buckets.threeToSevenDays || 0) +
    (buckets.overSevenDays || 0);

  const speedRows = [
    { label: "⚡ Under 24 hours", count: buckets.under24h || 0, color: "#059669" },
    { label: "🟢 1 – 3 days", count: buckets.oneToThreeDays || 0, color: "#2563eb" },
    { label: "🟡 3 – 7 days", count: buckets.threeToSevenDays || 0, color: "#d97706" },
    { label: "🔴 Over 7 days", count: buckets.overSevenDays || 0, color: "#dc2626" }
  ];

  return (
    <div>
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 className="page-title">🔀 Pull Requests &amp; Review Velocity</h1>
          <p className="page-subtitle">
            <Link to={`/dashboard/${owner}/${repo}`} style={{ color: "inherit", textDecoration: "underline" }}>
              {owner}/{repo}
            </Link>{" "}
            — Merge speed distribution, review bottlenecks &amp; reviewer leaderboard
          </p>
        </div>
        <span
          className={`badge ${
            data.prHealth === "Excellent" || data.prHealth === "Good"
              ? "badge-success"
              : data.prHealth === "Fair"
              ? "badge-warning"
              : "badge-danger"
          }`}
          style={{ fontSize: "13px", padding: "6px 12px" }}
        >
          PR Queue Health: {data.prHealth}
        </span>
      </div>

      <RepoNav />

      {/* Top KPI Cards */}
      <div className="grid-4" style={{ marginBottom: "24px" }}>
        <div className="stat-card">
          <div className="stat-icon">⏱️</div>
          <div className="stat-value">
            {formatHours(velocity.medianMergeHours ?? (data.avgMergeTimeDays || 0) * 24)}
          </div>
          <div className="stat-label">Median Time to Merge</div>
        </div>

        <div className="stat-card">
          <div className="stat-icon">👀</div>
          <div className="stat-value" style={{ color: "#2563eb" }}>
            {reviewLatency.reviewedPRs > 0
              ? formatHours(reviewLatency.medianFirstReviewHours)
              : "N/A"}
          </div>
          <div className="stat-label">
            Median First Review ({reviewLatency.reviewedPRs || 0} sampled)
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon">🕸️</div>
          <div className="stat-value" style={{ color: (data.staleCount || 0) > 0 ? "#dc2626" : "#059669" }}>
            {data.staleCount || 0}
          </div>
          <div className="stat-label">Stale PRs (&gt;14d inactive)</div>
        </div>

        <div className="stat-card">
          <div className="stat-icon">📊</div>
          <div className="stat-value" style={{ color: "#6f42c1" }}>{data.mergeRate}%</div>
          <div className="stat-label">
            Merge Rate ({data.totalMerged}/{data.totalPRs || 0})
          </div>
        </div>
      </div>

      {/* Velocity Distribution & Bottleneck Summary */}
      <div className="grid-2" style={{ marginBottom: "24px" }}>
        <div className="card">
          <h3 className="card-title">🚀 Merge Speed Distribution</h3>
          <p style={{ fontSize: "13px", color: "var(--text-secondary, #586069)", marginBottom: "16px" }}>
            Breakdown of {totalBucketed} recently merged pull requests by turnaround time
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {speedRows.map((row) => {
              const pct = totalBucketed > 0 ? ((row.count / totalBucketed) * 100).toFixed(1) : 0;
              return (
                <div key={row.label}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", marginBottom: "4px" }}>
                    <span>{row.label}</span>
                    <span>
                      <strong>{row.count}</strong> ({pct}%)
                    </span>
                  </div>
                  <div style={{ height: "8px", borderRadius: "4px", backgroundColor: "var(--bg-secondary, #f6f8fa)", overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${pct}%`,
                        height: "100%",
                        backgroundColor: row.color,
                        transition: "width 0.3s"
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div
            style={{
              marginTop: "16px",
              paddingTop: "12px",
              borderTop: "1px solid var(--border-color, #e1e4e8)",
              display: "flex",
              justifyContent: "space-between",
              fontSize: "12px",
              color: "var(--text-secondary, #586069)"
            }}
          >
            <span>Fastest merge: <strong>{formatHours(velocity.fastestMergeHours)}</strong></span>
            <span>Average: <strong>{formatHours(velocity.avgMergeHours)}</strong></span>
            <span>Slowest: <strong>{formatHours(velocity.slowestMergeHours)}</strong></span>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">🩺 Bottleneck Diagnostics</h3>
          <p style={{ fontSize: "13px", color: "var(--text-secondary, #586069)", marginBottom: "16px" }}>
            Key queue health indicators across {data.totalOpen} open and {data.totalClosed} closed PRs
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <div style={{ padding: "12px", borderRadius: "6px", backgroundColor: "var(--bg-secondary, #f6f8fa)", border: "1px solid var(--border-color, #e1e4e8)" }}>
              <div style={{ fontSize: "12px", color: "var(--text-secondary, #586069)" }}>🔴 Open PRs</div>
              <div style={{ fontSize: "22px", fontWeight: "700", marginTop: "4px" }}>{data.totalOpen}</div>
              <div style={{ fontSize: "11px", color: "var(--text-secondary, #586069)" }}>{data.draftCount || 0} drafts</div>
            </div>

            <div style={{ padding: "12px", borderRadius: "6px", backgroundColor: "var(--bg-secondary, #f6f8fa)", border: "1px solid var(--border-color, #e1e4e8)" }}>
              <div style={{ fontSize: "12px", color: "var(--text-secondary, #586069)" }}>🙋 No Reviewer Assigned</div>
              <div style={{ fontSize: "22px", fontWeight: "700", marginTop: "4px", color: (data.unreviewedOpenCount || 0) > 5 ? "#d97706" : "inherit" }}>
                {data.unreviewedOpenCount || 0}
              </div>
              <div style={{ fontSize: "11px", color: "var(--text-secondary, #586069)" }}>Non-draft open PRs</div>
            </div>

            <div style={{ padding: "12px", borderRadius: "6px", backgroundColor: "var(--bg-secondary, #f6f8fa)", border: "1px solid var(--border-color, #e1e4e8)" }}>
              <div style={{ fontSize: "12px", color: "var(--text-secondary, #586069)" }}>🕸️ Stale (&gt;14 Days)</div>
              <div style={{ fontSize: "22px", fontWeight: "700", marginTop: "4px", color: (data.staleCount || 0) > 0 ? "#dc2626" : "#059669" }}>
                {data.staleCount || 0}
              </div>
              <div style={{ fontSize: "11px", color: "var(--text-secondary, #586069)" }}>Needs triage or close</div>
            </div>

            <div style={{ padding: "12px", borderRadius: "6px", backgroundColor: "var(--bg-secondary, #f6f8fa)", border: "1px solid var(--border-color, #e1e4e8)" }}>
              <div style={{ fontSize: "12px", color: "var(--text-secondary, #586069)" }}>🚫 Closed Unmerged</div>
              <div style={{ fontSize: "22px", fontWeight: "700", marginTop: "4px" }}>
                {data.totalClosedWithoutMerge ?? Math.max(0, (data.totalClosed || 0) - (data.totalMerged || 0))}
              </div>
              <div style={{ fontSize: "11px", color: "var(--text-secondary, #586069)" }}>Rejected or superseded</div>
            </div>
          </div>
        </div>
      </div>

      {/* Reviewer Leaderboard & Top Authors */}
      <div className="grid-2" style={{ marginBottom: "24px" }}>
        <div className="card">
          <h3 className="card-title">🏆 Top Code Reviewers</h3>
          <p style={{ fontSize: "13px", color: "var(--text-secondary, #586069)", marginBottom: "14px" }}>
            Sampled from {reviewLatency.sampledPRs || 0} recent PRs — approvals, change requests &amp; turnaround
          </p>

          {reviewers.length > 0 ? (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Reviewer</th>
                    <th>Reviews</th>
                    <th>Approved</th>
                    <th>Changes Req</th>
                    <th style={{ textAlign: "right" }}>Avg Turnaround</th>
                  </tr>
                </thead>
                <tbody>
                  {reviewers.map((rev) => (
                    <tr key={rev.login}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          {rev.avatarUrl && (
                            <img
                              src={rev.avatarUrl}
                              alt={rev.login}
                              style={{ width: "22px", height: "22px", borderRadius: "50%" }}
                            />
                          )}
                          <Link to={`/user/${rev.login}`} style={{ color: "var(--primary-color, #0969da)", fontWeight: "600", fontSize: "13px", textDecoration: "none" }}>
                            {rev.login}
                          </Link>
                        </div>
                      </td>
                      <td><strong>{rev.totalReviews}</strong></td>
                      <td style={{ color: "#059669" }}>{rev.approvals}</td>
                      <td style={{ color: "#d97706" }}>{rev.changesRequested}</td>
                      <td style={{ textAlign: "right", fontSize: "12px", color: "var(--text-secondary, #586069)" }}>
                        {formatHours(rev.avgResponseHours)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ fontSize: "13px", color: "var(--text-secondary, #586069)" }}>
              No peer review submissions detected in the sampled PRs.
            </p>
          )}
        </div>

        <div className="card">
          <h3 className="card-title">✍️ Most Active PR Authors</h3>
          <p style={{ fontSize: "13px", color: "var(--text-secondary, #586069)", marginBottom: "14px" }}>
            Contributors opening and merging pull requests in recent history
          </p>

          {topAuthors.length > 0 ? (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Author</th>
                    <th>Opened</th>
                    <th>Merged</th>
                    <th style={{ textAlign: "right" }}>Merge Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {topAuthors.map((author) => (
                    <tr key={author.login}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          {author.avatarUrl && (
                            <img
                              src={author.avatarUrl}
                              alt={author.login}
                              style={{ width: "22px", height: "22px", borderRadius: "50%" }}
                            />
                          )}
                          <Link to={`/user/${author.login}`} style={{ color: "var(--primary-color, #0969da)", fontWeight: "600", fontSize: "13px", textDecoration: "none" }}>
                            {author.login}
                          </Link>
                        </div>
                      </td>
                      <td><strong>{author.opened}</strong></td>
                      <td style={{ color: "#6f42c1" }}>{author.merged}</td>
                      <td style={{ textAlign: "right", fontSize: "12px" }}>
                        <span className="badge badge-info">{author.mergeRate}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ fontSize: "13px", color: "var(--text-secondary, #586069)" }}>
              No PR authors found.
            </p>
          )}
        </div>
      </div>

      {/* PR List Table */}
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              className={`btn ${tab === "open" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setTab("open")}
            >
              🔴 Open ({data.totalOpen})
            </button>
            <button
              className={`btn ${tab === "stale" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setTab("stale")}
            >
              🕸️ Stale ({data.staleCount || 0})
            </button>
            <button
              className={`btn ${tab === "closed" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setTab("closed")}
            >
              ✅ Closed ({data.totalClosed})
            </button>
          </div>

          <input
            type="text"
            placeholder="Search PR #, title, or author..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input"
            style={{ width: "240px", padding: "6px 12px", fontSize: "13px" }}
          />
        </div>

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Title</th>
                <th>Author</th>
                <th>Status</th>
                <th>{tab === "stale" ? "Inactive For" : "Date"}</th>
              </tr>
            </thead>
            <tbody>
              {filteredList.length > 0 ? (
                filteredList.map((pr) => (
                  <tr key={pr.id}>
                    <td style={{ color: "var(--text-secondary, #586069)", fontSize: "13px" }}>#{pr.id}</td>
                    <td>
                      <a href={pr.url} target="_blank" rel="noreferrer" style={{ color: "var(--primary-color, #0366d6)", textDecoration: "none", fontSize: "14px" }}>
                        {pr.title?.substring(0, 75)}{pr.title?.length > 75 ? "..." : ""}
                      </a>
                      {pr.draft && (
                        <span className="badge badge-secondary" style={{ marginLeft: "6px", fontSize: "11px" }}>
                          Draft
                        </span>
                      )}
                    </td>
                    <td style={{ fontSize: "13px", color: "var(--text-secondary, #586069)" }}>{pr.author}</td>
                    <td>
                      {tab === "closed" ? (
                        pr.merged ? (
                          <span className="badge badge-success">Merged</span>
                        ) : (
                          <span className="badge badge-danger">Closed</span>
                        )
                      ) : tab === "stale" ? (
                        <span className={`badge ${pr.severity === "critical" ? "badge-danger" : "badge-warning"}`}>
                          {pr.severity === "critical" ? "Critical Stale" : "Stale"}
                        </span>
                      ) : (
                        <span className="badge badge-info">Open</span>
                      )}
                    </td>
                    <td style={{ fontSize: "13px", color: "var(--text-secondary, #586069)", whiteSpace: "nowrap" }}>
                      {tab === "closed"
                        ? timeAgo(pr.closedAt)
                        : tab === "stale"
                        ? `${pr.inactiveDays}d inactive`
                        : timeAgo(pr.createdAt)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="5" style={{ textAlign: "center", padding: "24px", color: "var(--text-secondary, #586069)" }}>
                    No pull requests match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default PullRequests;
