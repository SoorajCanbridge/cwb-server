const mongoose = require("mongoose");

const customerContactSchema = new mongoose.Schema(
  {
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true, default: "" },
    email: { type: String, trim: true, lowercase: true, default: "" },
    relation: { type: String, trim: true, default: "" },
    isPrimary: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

customerContactSchema.index({ customerId: 1, deletedAt: 1 });

module.exports = mongoose.model("CustomerContact", customerContactSchema);
