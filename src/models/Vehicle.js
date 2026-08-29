const mongoose = require("mongoose");

const vehicleSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    number: { type: String, required: true, trim: true, uppercase: true },
    type: { type: String, default: "tempo" },
    seatingCapacity: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["active", "maintenance", "retired"], default: "active" },
    insuranceExpiresAt: { type: Date, default: null },
    fitnessExpiresAt: { type: Date, default: null },
    notes: { type: String, default: "" },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

vehicleSchema.index(
  { number: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } }
);

module.exports = mongoose.model("Vehicle", vehicleSchema);
