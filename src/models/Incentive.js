const mongoose = require("mongoose");

const incentiveSchema = new mongoose.Schema(
  {
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    amountPaise: { type: Number, required: true, min: 1 },
    date: { type: Date, default: Date.now },
    note: { type: String, default: "" },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: "PayrollPeriod", default: null },
  },
  { timestamps: true }
);

incentiveSchema.index({ employeeId: 1, date: -1 });
incentiveSchema.index({ periodId: 1 });

module.exports = mongoose.model("Incentive", incentiveSchema);
