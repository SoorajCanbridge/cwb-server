const mongoose = require("mongoose");

const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: "app" },
    name: { type: String, default: "Camp with Buddies" },
    supportEmail: { type: String, default: "support@campwithbuddies.com" },
    legalName: { type: String, default: "Camp with Buddies" },
    gstin: { type: String, default: "" },
    address: { type: String, default: "" },
    phone: { type: String, default: "" },
    logoUrl: { type: String, default: "" },
    defaultBranchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null },
    commissionRateBps: { type: Number, default: 200, min: 0 },
    signupEnabled: { type: Boolean, default: true },
    maintenanceMode: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Settings", settingsSchema);
