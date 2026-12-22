const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { parseRepoUrl, formatRepoFullName, isValidRepoName } = require("../src/utils/repoParser");
const { calculateHealthScore } = require("../src/utils/healthScore");
const watchlistService = require("../src/services/watchlist.service");
const snapshotService = require("../src/services/snapshot.service");
const { generateDemoApiKey, isValidDemoKey } = require("../src/services/docs.service");

describe("repoParser utility", () => {
  it("parses full GitHub HTTPS URLs including .git suffix", () => {
    const res = parseRepoUrl("https://github.com/facebook/react.git");
    assert.deepEqual(res, { owner: "facebook", repo: "react" });
  });

  it("parses owner/repo shorthand", () => {
    const res = parseRepoUrl("  vuejs/core  ");
    assert.deepEqual(res, { owner: "vuejs", repo: "core" });
  });

  it("throws on invalid or empty input", () => {
    assert.throws(() => parseRepoUrl(""), /non-empty string/);
    assert.throws(() => parseRepoUrl("invalid-format"), /Invalid GitHub repository format/);
  });

  it("formats full name in lowercase and validates repo names", () => {
    assert.equal(formatRepoFullName("Facebook", "React"), "facebook/react");
    assert.equal(isValidRepoName("react-dom_v19.0"), true);
    assert.equal(isValidRepoName("bad/name"), false);
  });
});

describe("calculateHealthScore utility", () => {
  it("awards high score for well-maintained active repository", () => {
    const { score, breakdown } = calculateHealthScore({
      description: "A declarative UI library",
      license: "MIT",
      topics: ["react", "ui"],
      stargazers_count: 5000,
      forks_count: 1000,
      updated_at: new Date().toISOString(),
      archived: false
    });

    assert.ok(score >= 90, `Expected score >= 90, got ${score}`);
    assert.equal(breakdown.description, 10);
    assert.equal(breakdown.license, 15);
    assert.equal(breakdown.topics, 10);
  });

  it("awards low score for minimal archived repository", () => {
    const { score } = calculateHealthScore({
      description: null,
      license: null,
      topics: [],
      stargazers_count: 0,
      forks_count: 0,
      updated_at: "2020-01-01T00:00:00Z",
      archived: true
    });

    assert.ok(score <= 15, `Expected low score <= 15, got ${score}`);
  });
});

describe("watchlist.service (in-memory fallback)", () => {
  it("adds, checks, removes, and clears watchlisted repos", async () => {
    await watchlistService.clearAllWatchlist();

    const added = await watchlistService.addRepoToWatchlist({
      owner: "facebook",
      repo: "react",
      note: "Core UI",
      metadata: { stars: 220000, language: "JavaScript" }
    });

    assert.equal(added.fullName, "facebook/react");
    assert.equal(added.note, "Core UI");
    assert.equal(await watchlistService.isRepoWatchlisted("facebook", "react"), true);

    const list = await watchlistService.getAllWatchlist();
    assert.equal(list.length, 1);

    const removed = await watchlistService.removeRepoFromWatchlist("facebook", "react");
    assert.equal(removed.removed, true);
    assert.equal(await watchlistService.isRepoWatchlisted("facebook", "react"), false);
  });
});

describe("snapshot.service (in-memory fallback)", () => {
  it("records a snapshot and computes history deltas", async () => {
    const snap1 = await snapshotService.recordSnapshot({
      full_name: "test-org/test-repo",
      name: "test-repo",
      owner: { login: "test-org" },
      stargazers_count: 150,
      forks_count: 20,
      watchers_count: 150,
      open_issues_count: 5,
      language: "TypeScript",
      description: "Test repo",
      license: "MIT",
      topics: ["node"],
      updated_at: new Date().toISOString(),
      archived: false
    });

    assert.equal(snap1.repoFullName, "test-org/test-repo");
    assert.equal(snap1.stars, 150);

    // Force update same-day snapshot with higher stars
    const snap2 = await snapshotService.recordSnapshot(
      {
        full_name: "test-org/test-repo",
        name: "test-repo",
        owner: { login: "test-org" },
        stargazers_count: 200,
        forks_count: 25,
        open_issues_count: 3,
        updated_at: new Date().toISOString()
      },
      { force: true }
    );
    assert.equal(snap2.stars, 200);

    const history = await snapshotService.getRepoHistory("test-org", "test-repo");
    assert.equal(history.count, 1);
    assert.equal(history.latest.stars, 200);
  });
});

describe("docs.service API key generation", () => {
  it("generates and validates sandbox API keys", async () => {
    const { key, expiresAt } = await generateDemoApiKey();
    assert.ok(key.startsWith("gra_demo_"));
    assert.ok(expiresAt > Date.now());
    assert.equal(await isValidDemoKey(key), true);
    assert.equal(await isValidDemoKey("invalid_key"), false);
  });
});
