const mongoose = require("mongoose");

const payrollLineSchema = new mongoose.Schema(
  {
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: "PayrollPeriod", required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    name: { type: String, required: true },
    kind: { type: String, default: "office" },
    basePaise: { type: Number, default: 0 },
    incentivePaise: { type: Number, default: 0 },
    commissionPaise: { type: Number, default: 0 },
    adjustmentPaise: { type: Number, default: 0 },
    netPaise: { type: Number, default: 0 },
  },
  { timestamps: true }
);

payrollLineSchema.index({ periodId: 1, employeeId: 1 }, { unique: true });

module.exports = mongoose.model("PayrollLine", payrollLineSchema);
