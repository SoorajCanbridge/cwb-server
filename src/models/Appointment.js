const mongoose = require("mongoose");

const appointmentSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
    title: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ["follow_up", "call", "office_visit", "site_visit", "video", "other"],
      default: "follow_up",
    },
    startAt: { type: Date, required: true },
    endAt: { type: Date, default: null },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    location: { type: String, default: "" },
    notes: { type: String, default: "" },
    status: {
      type: String,
      enum: ["scheduled", "completed", "cancelled", "no_show"],
      default: "scheduled",
    },
    reminderAt: { type: Date, default: null },
    remindedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    outcome: { type: String, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

appointmentSchema.index({ assignedTo: 1, startAt: 1, status: 1 });
appointmentSchema.index({ leadId: 1, startAt: 1 });
appointmentSchema.index({ customerId: 1, startAt: 1 });
appointmentSchema.index({ reminderAt: 1, remindedAt: 1, status: 1 });

module.exports = mongoose.model("Appointment", appointmentSchema);
