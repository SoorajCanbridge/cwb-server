const mongoose = require("mongoose");

const officeAttendanceSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    date: { type: Date, required: true },
    status: {
      type: String,
      enum: ["present", "absent", "half_day", "leave", "holiday"],
      default: "present",
    },
    checkInAt: { type: Date, default: null },
    checkOutAt: { type: Date, default: null },
    notes: { type: String, default: "" },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

officeAttendanceSchema.index({ employeeId: 1, date: 1 }, { unique: true });

module.exports = mongoose.model("OfficeAttendance", officeAttendanceSchema);
