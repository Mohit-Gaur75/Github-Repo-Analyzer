const mongoose = require("mongoose");

const WebhookSubscriptionSchema = new mongoose.Schema(
  {
    subId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    repo: {
      type: String,
      required: true,
      default: "*",
      trim: true
    },
    channel: {
      type: String,
      enum: ["slack", "discord", "custom"],
      required: true
    },
    destinationUrl: {
      type: String,
      required: true,
      trim: true
    },
    displayUrl: {
      type: String,
      required: true
    },
    events: {
      type: [String],
      default: []
    },
    enabled: {
      type: Boolean,
      default: true
    },
    deliveryCount: {
      type: Number,
      default: 0
    },
    lastDeliveredAt: {
      type: Date,
      default: null
    },
    lastEvaluatedState: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  {
    timestamps: true
  }
);

WebhookSubscriptionSchema.index({ enabled: 1, createdAt: -1 });

module.exports = mongoose.model("WebhookSubscription", WebhookSubscriptionSchema);
