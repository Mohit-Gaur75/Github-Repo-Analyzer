const mongoose = require("mongoose");

const AlertDeliveryLogSchema = new mongoose.Schema(
  {
    deliveryId: {
      type: String,
      required: true,
      unique: true
    },
    subscriptionId: {
      type: String,
      default: null
    },
    channel: {
      type: String,
      required: true
    },
    destinationUrl: {
      type: String,
      required: true
    },
    eventType: {
      type: String,
      required: true
    },
    repo: {
      type: String,
      required: true
    },
    statusCode: {
      type: Number,
      required: true
    },
    status: {
      type: String,
      enum: ["Delivered", "Failed"],
      required: true
    },
    error: {
      type: String,
      default: null
    },
    message: {
      type: String,
      default: null
    },
    durationMs: {
      type: Number,
      default: 0
    },
    timestamp: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: false
  }
);

// Automatically expire delivery logs after 30 days
AlertDeliveryLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.model("AlertDeliveryLog", AlertDeliveryLogSchema);
