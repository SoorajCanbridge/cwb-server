const mongoose = require("mongoose");

const payrollPeriodSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    year: { type: Number, required: true },
    month: { type: Number, required: true, min: 1, max: 12 },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    status: { type: String, enum: ["draft", "approved", "locked"], default: "draft" },
    lockedAt: { type: Date, default: null },
    lockedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

payrollPeriodSchema.index({ year: 1, month: 1 }, { unique: true });

module.exports = mongoose.model("PayrollPeriod", payrollPeriodSchema);
