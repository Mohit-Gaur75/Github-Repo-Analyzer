const mongoose = require("mongoose");

const WatchlistItemSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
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
    fullName: {
      type: String,
      required: true,
      trim: true
    },
    note: {
      type: String,
      default: ""
    },
    stars: {
      type: Number,
      default: 0
    },
    forks: {
      type: Number,
      default: 0
    },
    language: {
      type: String,
      default: null
    },
    description: {
      type: String,
      default: null
    },
    lastReleaseTag: {
      type: String,
      default: null
    },
    lastCiConclusion: {
      type: String,
      default: null
    },
    lastCheckedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: { createdAt: "addedAt", updatedAt: "updatedAt" }
  }
);

WatchlistItemSchema.index({ addedAt: -1 });

module.exports = mongoose.model("WatchlistItem", WatchlistItemSchema);
