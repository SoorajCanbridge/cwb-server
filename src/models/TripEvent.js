const mongoose = require("mongoose");

const TRIP_EVENT_TYPES = [
  "trip.ready",
  "trip.started",
  "trip.in_progress",
  "trip.completed",
  "trip.cancelled",
  "trip.emergency",
  "trip.emergency_cleared",
  "prep.item",
  "prep.complete",
  "stop.arrived",
  "stop.activity",
  "stop.expense",
  "stop.verified",
  "stop.skipped",
  "stop.departed",
  "rollcall.marked",
  "rollcall.complete",
  "payment.collected",
  "payment.claimed",
  "payment.verified",
  "charge.added",
  "passenger.contacted",
  "emergency",
  "ticket",
  "advance.requested",
  "settlement",
  "location",
  "note",
];

const attachmentSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    kind: { type: String, enum: ["photo", "receipt", "document", "other"], default: "photo" },
    caption: { type: String, default: "" },
  },
  { _id: false }
);

const tripEventSchema = new mongoose.Schema(
  {
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true, index: true },
    type: { type: String, enum: TRIP_EVENT_TYPES, required: true },
    title: { type: String, default: "" },
    body: { type: String, default: "" },
    checklistItemId: { type: mongoose.Schema.Types.ObjectId, default: null },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    passengerId: { type: mongoose.Schema.Types.ObjectId, default: null },
    expenseId: { type: mongoose.Schema.Types.ObjectId, ref: "Expense", default: null },
    ticketId: { type: mongoose.Schema.Types.ObjectId, ref: "Ticket", default: null },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    at: { type: Date, default: Date.now },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    accuracy: { type: Number, default: null },
    severity: { type: String, enum: ["info", "warning", "critical"], default: "info" },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    attachments: [attachmentSchema],
  },
  { timestamps: true }
);

tripEventSchema.index({ tripId: 1, at: -1 });
tripEventSchema.index({ type: 1, at: -1 });

module.exports = mongoose.model("TripEvent", tripEventSchema);
module.exports.TRIP_EVENT_TYPES = TRIP_EVENT_TYPES;
