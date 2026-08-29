const mongoose = require("mongoose");

const communicationSchema = new mongoose.Schema(
  {
    channel: { type: String, enum: ["whatsapp", "email", "sms", "phone", "in_app", "note"], default: "note" },
    type: {
      type: String,
      enum: [
        "note",
        "call",
        "whatsapp",
        "email",
        "visit",
        "status_change",
        "assignment",
        "system",
        "appointment",
        "reminder",
      ],
      default: "note",
    },
    direction: { type: String, enum: ["inbound", "outbound", "internal"], default: "internal" },
    subject: { type: String, default: "" },
    body: { type: String, required: true },
    outcome: { type: String, enum: ["", "connected", "no_answer", "callback"], default: "" },
    nextFollowUpAt: { type: Date, default: null },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    ticketId: { type: mongoose.Schema.Types.ObjectId, ref: "Ticket", default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

communicationSchema.index({ leadId: 1, createdAt: -1 });
communicationSchema.index({ customerId: 1, createdAt: -1 });
communicationSchema.index({ bookingId: 1, createdAt: -1 });
communicationSchema.index({ tripId: 1, createdAt: -1 });

module.exports = mongoose.model("Communication", communicationSchema);
