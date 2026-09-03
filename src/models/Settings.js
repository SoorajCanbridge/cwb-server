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
    // Payments (manual UPI / cash, no gateway)
    upiId: { type: String, default: "" },
    upiPayeeName: { type: String, default: "" },
    paymentInstructions: { type: String, default: "" },
    // Workflow timings
    prepWindowHours: { type: Number, default: 24, min: 0 },
    bookingHoldHours: { type: Number, default: 48, min: 0 },
    quotationValidityDays: { type: Number, default: 7, min: 1 },
    quotationTerms: { type: String, default: "" },
    // Live tracking
    locationPingSeconds: { type: Number, default: 30, min: 5 },
    // Outbound messaging (provider adapters; stubbed unless configured)
    whatsappProvider: { type: String, enum: ["none", "webhook"], default: "none" },
    whatsappWebhookUrl: { type: String, default: "" },
    smsProvider: { type: String, enum: ["none", "webhook"], default: "none" },
    smsWebhookUrl: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Settings", settingsSchema);
