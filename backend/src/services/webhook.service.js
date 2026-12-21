const axios = require("axios");
const mongoose = require("mongoose");
const WebhookSubscription = require("../models/WebhookSubscription");
const AlertDeliveryLog = require("../models/AlertDeliveryLog");
const { getAllWatchlist } = require("./watchlist.service");
const { githubRequestSafe } = require("../utils/githubApi");
const { scanDependencies } = require("./cve.service");

// In-memory fallback stores when MongoDB is disconnected
const memorySubscriptions = new Map();
const memoryDeliveryHistory = [];

const isDbReady = () => mongoose.connection.readyState === 1;

const EVENT_CONFIG = {
  release: {
    label: "New Release Published",
    color: 0x2eb886,
    icon: "🏷️",
    severity: "Info"
  },
  vulnerability: {
    label: "Security CVE Detected",
    color: 0xe01e5a,
    icon: "🚨",
    severity: "Critical"
  },
  quality_alert: {
    label: "Quality Score Alert",
    color: 0xecb22e,
    icon: "⚠️",
    severity: "Warning"
  },
  bus_factor: {
    label: "Bus Factor Risk Alert",
    color: 0xe01e5a,
    icon: "👥",
    severity: "High"
  },
  star_milestone: {
    label: "Star Milestone Reached",
    color: 0x36a64f,
    icon: "⭐",
    severity: "Info"
  },
  ci_failure: {
    label: "CI/CD Build Failure",
    color: 0xdc2626,
    icon: "❌",
    severity: "High"
  }
};

const formatSlackPayload = (eventKey, repo, details = {}) => {
  const cfg = EVENT_CONFIG[eventKey] || { label: "Repository Alert", icon: "🔔", severity: "Info" };
  const title = `${cfg.icon} [${repo}] ${cfg.label}`;
  const message = details.message || `An automated alert was triggered for repository ${repo}.`;

  return {
    text: title,
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: title.substring(0, 150),
          emoji: true
        }
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*Repository:* <https://github.com/${repo}|${repo}>\n*Event:* ${cfg.label}\n*Details:* ${message}`
        }
      },
      {
        type: "section",
        fields: [
          {
            type: "mrkdwn",
            text: `*Severity:*\n${cfg.severity}`
          },
          {
            type: "mrkdwn",
            text: `*Timestamp:*\n${new Date().toISOString()}`
          }
        ]
      },
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: "Sent by *GitHub Repo Analyzer Alert Center*"
          }
        ]
      }
    ]
  };
};

const formatDiscordPayload = (eventKey, repo, details = {}) => {
  const cfg = EVENT_CONFIG[eventKey] || { label: "Repository Alert", color: 0x5865f2, icon: "🔔", severity: "Info" };
  const message = details.message || `An automated alert was triggered for repository ${repo}.`;

  return {
    username: "GitHub Repo Analyzer",
    avatar_url: "https://github.githubassets.com/favicons/favicon.png",
    embeds: [
      {
        title: `${cfg.icon} [${repo}] ${cfg.label}`,
        description: message,
        color: cfg.color,
        fields: [
          { name: "Repository", value: `[${repo}](https://github.com/${repo})`, inline: true },
          { name: "Event", value: cfg.label, inline: true },
          { name: "Severity", value: cfg.severity, inline: true }
        ],
        footer: {
          text: "GitHub Repo Analyzer — Notification Center"
        },
        timestamp: new Date().toISOString()
      }
    ]
  };
};

const formatCustomPayload = (eventKey, repo, details = {}) => ({
  source: "GitHub-Repo-Analyzer",
  event: eventKey,
  repository: repo,
  timestamp: new Date().toISOString(),
  details
});

const maskUrl = (url) => {
  if (!url || typeof url !== "string") return "";
  if (url.length <= 25) return url;
  const start = url.substring(0, 20);
  const end = url.substring(url.length - 6);
  return `${start}...${end}`;
};

const formatSub = (doc) => ({
  id: doc.subId || doc.id,
  repo: doc.repo || "*",
  channel: doc.channel,
  destinationUrl: doc.destinationUrl,
  displayUrl: doc.displayUrl,
  events: doc.events || [],
  enabled: Boolean(doc.enabled),
  deliveryCount: doc.deliveryCount || 0,
  createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  lastDeliveredAt: doc.lastDeliveredAt ? new Date(doc.lastDeliveredAt).toISOString() : null,
  lastEvaluatedState: doc.lastEvaluatedState || {}
});

const recordDeliveryLog = async (entry) => {
  if (isDbReady()) {
    try {
      await AlertDeliveryLog.create({
        deliveryId: entry.id,
        subscriptionId: entry.subscriptionId || null,
        channel: entry.channel,
        destinationUrl: entry.destinationUrl,
        eventType: entry.eventType,
        repo: entry.repo,
        statusCode: entry.statusCode,
        status: entry.status,
        error: entry.error || null,
        message: entry.message || null,
        durationMs: entry.durationMs || 0,
        timestamp: entry.timestamp ? new Date(entry.timestamp) : new Date()
      });
      return;
    } catch (err) {
      console.warn("Failed to persist delivery log:", err.message);
    }
  }

  memoryDeliveryHistory.unshift(entry);
  if (memoryDeliveryHistory.length > 50) memoryDeliveryHistory.pop();
};

const dispatchPayload = async ({ subscriptionId = null, channel, destinationUrl, eventType, repo, details }) => {
  const startTime = Date.now();
  let payload;
  const headers = { "Content-Type": "application/json" };

  if (channel === "slack") {
    payload = formatSlackPayload(eventType, repo, details);
  } else if (channel === "discord") {
    payload = formatDiscordPayload(eventType, repo, details);
  } else {
    payload = formatCustomPayload(eventType, repo, details);
    headers["X-GRA-Event"] = eventType;
    headers["X-GRA-Delivery"] = `del_${Date.now()}`;
  }

  const deliveryId = `del_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

  try {
    const res = await axios.post(destinationUrl, payload, { headers, timeout: 10000 });
    const durationMs = Date.now() - startTime;

    await recordDeliveryLog({
      id: deliveryId,
      subscriptionId,
      channel,
      destinationUrl: maskUrl(destinationUrl),
      eventType,
      repo,
      statusCode: res.status,
      status: "Delivered",
      message: details?.message || null,
      durationMs,
      timestamp: new Date().toISOString()
    });

    if (subscriptionId) {
      if (isDbReady()) {
        await WebhookSubscription.updateOne(
          { subId: subscriptionId },
          { $inc: { deliveryCount: 1 }, $set: { lastDeliveredAt: new Date() } }
        );
      } else if (memorySubscriptions.has(subscriptionId)) {
        const sub = memorySubscriptions.get(subscriptionId);
        sub.deliveryCount = (sub.deliveryCount || 0) + 1;
        sub.lastDeliveredAt = new Date().toISOString();
      }
    }

    return {
      success: true,
      statusCode: res.status,
      durationMs
    };
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const statusCode = error.response?.status || 500;

    await recordDeliveryLog({
      id: deliveryId,
      subscriptionId,
      channel,
      destinationUrl: maskUrl(destinationUrl),
      eventType,
      repo,
      statusCode,
      status: "Failed",
      error: error.message,
      message: details?.message || null,
      durationMs,
      timestamp: new Date().toISOString()
    });

    throw new Error(`Webhook dispatch failed (${statusCode}): ${error.message}`);
  }
};

exports.getAllSubscriptions = async () => {
  if (isDbReady()) {
    const docs = await WebhookSubscription.find({}).sort({ createdAt: -1 }).lean();
    return docs.map(formatSub);
  }

  return Array.from(memorySubscriptions.values()).sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );
};

exports.createSubscription = async ({ repo, channel, destinationUrl, events = [] }) => {
  if (!destinationUrl || !channel) {
    throw new Error("Channel and destinationUrl are required");
  }

  const subId = `sub_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const validEvents = events.length > 0 ? events : Object.keys(EVENT_CONFIG);

  if (isDbReady()) {
    const doc = await WebhookSubscription.create({
      subId,
      repo: repo || "*",
      channel,
      destinationUrl,
      displayUrl: maskUrl(destinationUrl),
      events: validEvents,
      enabled: true,
      deliveryCount: 0,
      lastDeliveredAt: null,
      lastEvaluatedState: {}
    });
    return formatSub(doc.toObject());
  }

  const sub = {
    id: subId,
    repo: repo || "*",
    channel,
    destinationUrl,
    displayUrl: maskUrl(destinationUrl),
    events: validEvents,
    enabled: true,
    deliveryCount: 0,
    createdAt: new Date().toISOString(),
    lastDeliveredAt: null,
    lastEvaluatedState: {}
  };

  memorySubscriptions.set(subId, sub);
  return sub;
};

exports.updateSubscription = async (id, updateData) => {
  const safeFields = {};
  if (typeof updateData.enabled === "boolean") safeFields.enabled = updateData.enabled;
  if (typeof updateData.repo === "string") safeFields.repo = updateData.repo;
  if (Array.isArray(updateData.events)) safeFields.events = updateData.events;
  if (typeof updateData.channel === "string") safeFields.channel = updateData.channel;
  if (typeof updateData.destinationUrl === "string") {
    safeFields.destinationUrl = updateData.destinationUrl;
    safeFields.displayUrl = maskUrl(updateData.destinationUrl);
  }

  if (isDbReady()) {
    const doc = await WebhookSubscription.findOneAndUpdate(
      { subId: id },
      { $set: safeFields },
      { new: true }
    ).lean();
    if (!doc) throw new Error("Subscription not found");
    return formatSub(doc);
  }

  const sub = memorySubscriptions.get(id);
  if (!sub) throw new Error("Subscription not found");

  const updated = { ...sub, ...safeFields };
  memorySubscriptions.set(id, updated);
  return updated;
};

exports.deleteSubscription = async (id) => {
  if (isDbReady()) {
    const res = await WebhookSubscription.deleteOne({ subId: id });
    return { deleted: res.deletedCount > 0, id };
  }

  const existed = memorySubscriptions.delete(id);
  return { deleted: existed, id };
};

exports.testWebhook = async ({ channel, destinationUrl, eventType = "release", repo = "facebook/react" }) => {
  if (!destinationUrl) {
    throw new Error("Destination webhook URL is required");
  }

  const sampleDetails = {
    release: { message: "Production release v19.0.0 shipped with React Compiler and Asset Loading" },
    vulnerability: { message: "Critical advisory CVE-2026-4821 found in nested dependencies" },
    quality_alert: { message: "Overall repo quality grade slipped to C+ due to missing issue templates" },
    bus_factor: { message: "Bus Factor risk elevated: 1 maintainer owns 78% of all code contributions" },
    star_milestone: { message: "Milestone crossed! Repository just reached 225,000 GitHub stars 🌟" },
    ci_failure: { message: "CI workflow 'Lint & Tests' failed on branch main (commit 4b8d2a1)" }
  }[eventType] || { message: "Simulated test notification from GitHub Repo Analyzer" };

  const result = await dispatchPayload({
    channel,
    destinationUrl,
    eventType,
    repo,
    details: sampleDetails
  });

  return {
    ...result,
    message: `Test alert delivered successfully to ${channel}!`
  };
};

exports.getDeliveryHistory = async () => {
  if (isDbReady()) {
    const docs = await AlertDeliveryLog.find({})
      .sort({ timestamp: -1 })
      .limit(50)
      .lean();
    return docs.map((d) => ({
      id: d.deliveryId,
      subscriptionId: d.subscriptionId,
      channel: d.channel,
      destinationUrl: d.destinationUrl,
      eventType: d.eventType,
      repo: d.repo,
      statusCode: d.statusCode,
      status: d.status,
      error: d.error,
      message: d.message,
      durationMs: d.durationMs,
      timestamp: d.timestamp ? new Date(d.timestamp).toISOString() : new Date().toISOString()
    }));
  }

  return memoryDeliveryHistory.slice(0, 50);
};

exports.getEventCatalog = () =>
  Object.entries(EVENT_CONFIG).map(([key, cfg]) => ({
    key,
    label: cfg.label,
    icon: cfg.icon,
    severity: cfg.severity
  }));

const fetchRepoSignals = async (fullName) => {
  const [owner, repo] = fullName.split("/");
  if (!owner || !repo) return null;

  const [repoInfo, latestRelease, runsRes, cveScan] = await Promise.all([
    githubRequestSafe(`/repos/${owner}/${repo}`),
    githubRequestSafe(`/repos/${owner}/${repo}/releases/latest`),
    githubRequestSafe(`/repos/${owner}/${repo}/actions/runs?per_page=1&page=1`),
    scanDependencies(owner, repo).catch(() => null)
  ]);

  if (!repoInfo) return null;

  const latestRun = Array.isArray(runsRes?.workflow_runs) ? runsRes.workflow_runs[0] : null;
  const criticalOrHighCves =
    (cveScan?.summary?.critical || 0) + (cveScan?.summary?.high || 0);

  return {
    fullName: repoInfo.full_name || fullName,
    stars: repoInfo.stargazers_count || 0,
    latestReleaseTag: latestRelease?.tag_name || null,
    latestReleaseName: latestRelease?.name || latestRelease?.tag_name || null,
    latestCiRunId: latestRun?.id || null,
    latestCiConclusion: latestRun?.conclusion || null,
    latestCiName: latestRun?.name || "CI Workflow",
    latestCiBranch: latestRun?.head_branch || repoInfo.default_branch || "main",
    criticalOrHighCves,
    totalCves: cveScan?.summary?.total || 0
  };
};

const getStarMilestone = (stars) => {
  const milestones = [100000, 50000, 25000, 10000, 5000, 1000];
  return milestones.find((m) => stars >= m) || 0;
};

/**
 * Evaluates all active subscriptions against live GitHub repository signals
 * and dispatches real Slack/Discord/Webhook alerts when conditions trigger.
 */
exports.evaluateSubscriptions = async ({ targetRepo = null } = {}) => {
  const allSubs = await exports.getAllSubscriptions();
  const activeSubs = allSubs.filter((s) => s.enabled);

  if (activeSubs.length === 0) {
    return {
      subscriptionsChecked: 0,
      reposEvaluated: 0,
      alertsDispatched: 0,
      alertsFailed: 0,
      findings: []
    };
  }

  const watchlist = await getAllWatchlist();
  const watchlistRepos = watchlist.map((w) => w.fullName);

  // Cache GitHub signals per repo during this evaluation pass
  const signalCache = new Map();
  const getSignals = async (repoFullName) => {
    const key = repoFullName.toLowerCase();
    if (signalCache.has(key)) return signalCache.get(key);
    const sig = await fetchRepoSignals(repoFullName);
    signalCache.set(key, sig);
    return sig;
  };

  let alertsDispatched = 0;
  let alertsFailed = 0;
  const findings = [];

  for (const sub of activeSubs) {
    let reposForSub = [];
    if (sub.repo && sub.repo !== "*") {
      if (!targetRepo || sub.repo.toLowerCase() === targetRepo.toLowerCase()) {
        reposForSub = [sub.repo];
      }
    } else if (targetRepo) {
      reposForSub = [targetRepo];
    } else {
      reposForSub = watchlistRepos;
    }

    const updatedState = { ...(sub.lastEvaluatedState || {}) };

    for (const repoName of reposForSub) {
      const signals = await getSignals(repoName);
      if (!signals) continue;

      const repoKey = signals.fullName.toLowerCase().replace(/\./g, "_");
      const prev = updatedState[repoKey] || {};
      const triggered = [];

      // 1. New Release check
      if (sub.events.includes("release") && signals.latestReleaseTag) {
        if (prev.releaseTag && prev.releaseTag !== signals.latestReleaseTag) {
          triggered.push({
            eventType: "release",
            message: `New release ${signals.latestReleaseTag} (${signals.latestReleaseName}) published!`
          });
        }
      }

      // 2. CI Failure check
      if (
        sub.events.includes("ci_failure") &&
        (signals.latestCiConclusion === "failure" || signals.latestCiConclusion === "timed_out") &&
        prev.ciRunId !== signals.latestCiRunId
      ) {
        triggered.push({
          eventType: "ci_failure",
          message: `Workflow '${signals.latestCiName}' failed on branch ${signals.latestCiBranch}.`
        });
      }

      // 3. Vulnerability CVE check
      if (
        sub.events.includes("vulnerability") &&
        signals.criticalOrHighCves > 0 &&
        prev.criticalOrHighCves !== signals.criticalOrHighCves
      ) {
        triggered.push({
          eventType: "vulnerability",
          message: `Detected ${signals.criticalOrHighCves} critical/high severity CVEs (${signals.totalCves} total) via OSV.dev.`
        });
      }

      // 4. Star Milestone check
      const milestone = getStarMilestone(signals.stars);
      if (
        sub.events.includes("star_milestone") &&
        milestone > 0 &&
        prev.starMilestone !== undefined &&
        milestone > prev.starMilestone
      ) {
        triggered.push({
          eventType: "star_milestone",
          message: `Repository crossed ${milestone.toLocaleString()} GitHub stars (currently ${signals.stars.toLocaleString()})!`
        });
      }

      // Update tracked baseline state
      updatedState[repoKey] = {
        releaseTag: signals.latestReleaseTag,
        ciRunId: signals.latestCiRunId,
        criticalOrHighCves: signals.criticalOrHighCves,
        starMilestone: milestone,
        checkedAt: new Date().toISOString()
      };

      for (const alert of triggered) {
        try {
          await dispatchPayload({
            subscriptionId: sub.id,
            channel: sub.channel,
            destinationUrl: sub.destinationUrl,
            eventType: alert.eventType,
            repo: signals.fullName,
            details: { message: alert.message }
          });
          alertsDispatched++;
          findings.push({
            repo: signals.fullName,
            channel: sub.channel,
            eventType: alert.eventType,
            status: "Delivered",
            message: alert.message
          });
        } catch (err) {
          alertsFailed++;
          findings.push({
            repo: signals.fullName,
            channel: sub.channel,
            eventType: alert.eventType,
            status: "Failed",
            message: err.message
          });
        }
      }
    }

    // Persist updated baseline state so alerts don't re-fire for the same event
    if (isDbReady()) {
      await WebhookSubscription.updateOne(
        { subId: sub.id },
        { $set: { lastEvaluatedState: updatedState } }
      );
    } else if (memorySubscriptions.has(sub.id)) {
      memorySubscriptions.get(sub.id).lastEvaluatedState = updatedState;
    }
  }

  return {
    subscriptionsChecked: activeSubs.length,
    reposEvaluated: signalCache.size,
    alertsDispatched,
    alertsFailed,
    findings
  };
};

let schedulerHandle = null;

exports.startAlertScheduler = () => {
  if (schedulerHandle || process.env.NODE_ENV === "test") return;
  const intervalMs = Number(process.env.ALERT_POLL_INTERVAL_MS) || 30 * 60 * 1000;

  schedulerHandle = setInterval(() => {
    exports.evaluateSubscriptions().catch((err) => {
      console.warn("Background alert evaluation error:", err.message);
    });
  }, intervalMs);

  // Allow Node process to exit cleanly if only this timer remains
  if (typeof schedulerHandle.unref === "function") {
    schedulerHandle.unref();
  }
};
