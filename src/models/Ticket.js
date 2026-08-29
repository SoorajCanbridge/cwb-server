const mongoose = require("mongoose");

const ticketSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    kind: { type: String, enum: ["support", "emergency"], default: "support" },
    category: {
      type: String,
      enum: [
        "booking",
        "payment",
        "trip",
        "cancellation",
        "passenger",
        "vehicle",
        "accident",
        "medical",
        "delay",
        "office",
        "other",
      ],
      default: "other",
    },
    priority: { type: String, enum: ["normal", "high", "critical"], default: "normal" },
    status: {
      type: String,
      enum: ["open", "assigned", "in_progress", "waiting", "resolved", "closed"],
      default: "open",
    },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    passengerName: { type: String, default: "" },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    imageUrl: { type: String, default: "" },
    resolution: { type: String, default: "" },
    closedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

ticketSchema.index({ tripId: 1, kind: 1, status: 1 });
ticketSchema.index({ status: 1, priority: 1, createdAt: -1 });

module.exports = mongoose.model("Ticket", ticketSchema);
