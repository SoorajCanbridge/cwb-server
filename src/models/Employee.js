const mongoose = require("mongoose");

const employeeSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: ["office", "captain", "driver"], default: "office" },
    department: { type: String, default: "" },
    designation: { type: String, default: "" },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
    joinDate: { type: Date, default: Date.now },
    exitDate: { type: Date, default: null },
    baseSalaryPaise: { type: Number, default: 0, min: 0 },
    bankAccount: { type: String, default: "" },
    ifsc: { type: String, default: "" },
    pan: { type: String, default: "" },
    emergencyName: { type: String, default: "" },
    emergencyPhone: { type: String, default: "" },
    licenseNumber: { type: String, default: "" },
    licenseExpiresAt: { type: Date, default: null },
    status: { type: String, enum: ["active", "on_leave", "exited"], default: "active" },
    notes: { type: String, default: "" },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

employeeSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null, userId: { $type: "objectId" } } }
);
employeeSchema.index({ kind: 1, status: 1 });

module.exports = mongoose.model("Employee", employeeSchema);
