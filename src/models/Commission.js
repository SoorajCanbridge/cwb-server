const mongoose = require("mongoose");

const commissionSchema = new mongoose.Schema(
  {
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, unique: true },
    salespersonId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    amountPaise: { type: Number, required: true, min: 0 },
    rateBps: { type: Number, required: true, min: 0 },
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: "PayrollPeriod", default: null },
  },
  { timestamps: true }
);

commissionSchema.index({ salespersonId: 1, periodId: 1 });

module.exports = mongoose.model("Commission", commissionSchema);
