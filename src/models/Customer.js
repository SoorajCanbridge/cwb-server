const mongoose = require("mongoose");

const customerSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    phoneNormalized: { type: String, default: "" },
    altPhone: { type: String, trim: true, default: "" },
    whatsappPhone: { type: String, trim: true, default: "" },
    email: { type: String, trim: true, lowercase: true, default: "" },
    location: { type: String, trim: true, default: "" },
    address: { type: String, default: "" },
    city: { type: String, trim: true, default: "" },
    state: { type: String, trim: true, default: "" },
    pincode: { type: String, trim: true, default: "" },
    gstin: { type: String, trim: true, default: "" },
    dateOfBirth: { type: Date, default: null },
    gender: { type: String, enum: ["male", "female", "other", "unspecified"], default: "unspecified" },
    tags: [{ type: String, trim: true }],
    preferences: { type: String, default: "" },
    emergencyName: { type: String, default: "" },
    emergencyPhone: { type: String, default: "" },
    notes: { type: String, default: "" },
    source: { type: String, default: "manual" },
    status: { type: String, enum: ["active", "inactive", "blocked"], default: "active" },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

customerSchema.index(
  { phoneNormalized: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null, phoneNormalized: { $gt: "" } } }
);
customerSchema.index({ email: 1 });
customerSchema.index({ name: 1 });
customerSchema.index({ ownerId: 1, status: 1 });

module.exports = mongoose.model("Customer", customerSchema);
