const mongoose = require("mongoose");

const tripAdvanceSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true },
    captainId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    requestedPaise: { type: Number, required: true, min: 1 },
    approvedPaise: { type: Number, default: 0, min: 0 },
    paidPaise: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["requested", "approved", "paid", "settled", "rejected"],
      default: "requested",
    },
    notes: { type: String, default: "" },
    reviewNotes: { type: String, default: "" },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    paidAt: { type: Date, default: null },
    settledAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

tripAdvanceSchema.index({ tripId: 1, captainId: 1, createdAt: -1 });
tripAdvanceSchema.index({ captainId: 1, status: 1 });

module.exports = mongoose.model("TripAdvance", tripAdvanceSchema);
