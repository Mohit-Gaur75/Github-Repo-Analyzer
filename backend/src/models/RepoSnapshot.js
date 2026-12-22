const mongoose = require("mongoose");

const RepoSnapshotSchema = new mongoose.Schema(
  {
    repoFullName: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    owner: {
      type: String,
      required: true,
      trim: true
    },
    repo: {
      type: String,
      required: true,
      trim: true
    },
    snapshotDate: {
      type: String, // YYYY-MM-DD (UTC)
      required: true
    },
    stars: {
      type: Number,
      default: 0
    },
    forks: {
      type: Number,
      default: 0
    },
    watchers: {
      type: Number,
      default: 0
    },
    openIssues: {
      type: Number,
      default: 0
    },
    healthScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    language: {
      type: String,
      default: null
    },
    recordedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: false
  }
);

RepoSnapshotSchema.index({ repoFullName: 1, snapshotDate: 1 }, { unique: true });
RepoSnapshotSchema.index({ repoFullName: 1, recordedAt: -1 });

module.exports = mongoose.model("RepoSnapshot", RepoSnapshotSchema);
