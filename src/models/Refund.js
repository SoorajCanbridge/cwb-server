const mongoose = require("mongoose");

const refundSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: "Invoice", default: null },
    paymentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    amountPaise: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, trim: true },
    method: { type: String, enum: ["cash", "upi", "bank", "other"], default: "upi" },
    status: {
      type: String,
      enum: ["requested", "approved", "processed", "rejected"],
      default: "requested",
    },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    processedAt: { type: Date, default: null },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

refundSchema.index({ bookingId: 1, status: 1 });

module.exports = mongoose.model("Refund", refundSchema);
