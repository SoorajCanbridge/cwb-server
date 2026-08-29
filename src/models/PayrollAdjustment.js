const mongoose = require("mongoose");

const payrollAdjustmentSchema = new mongoose.Schema(
  {
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: "PayrollPeriod", required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    amountPaise: { type: Number, required: true },
    reason: { type: String, required: true, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

payrollAdjustmentSchema.index({ periodId: 1, employeeId: 1 });

module.exports = mongoose.model("PayrollAdjustment", payrollAdjustmentSchema);
