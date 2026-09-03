const Settings = require("../../models/Settings");
const auditService = require("../audit/audit.service");

async function get() {
  const settings = await Settings.findOneAndUpdate(
    { key: "app" },
    { $setOnInsert: { key: "app" } },
    { upsert: true, new: true }
  ).lean();
  return {
    name: settings.name,
    supportEmail: settings.supportEmail,
    legalName: settings.legalName || settings.name,
    gstin: settings.gstin || "",
    address: settings.address || "",
    phone: settings.phone || "",
    logoUrl: settings.logoUrl || "",
    commissionRateBps: settings.commissionRateBps ?? 200,
    signupEnabled: settings.signupEnabled,
    maintenanceMode: settings.maintenanceMode,
    upiId: settings.upiId || "",
    upiPayeeName: settings.upiPayeeName || "",
    paymentInstructions: settings.paymentInstructions || "",
    prepWindowHours: settings.prepWindowHours ?? 24,
    bookingHoldHours: settings.bookingHoldHours ?? 48,
    quotationValidityDays: settings.quotationValidityDays ?? 7,
    quotationTerms: settings.quotationTerms || "",
    locationPingSeconds: settings.locationPingSeconds ?? 30,
    whatsappProvider: settings.whatsappProvider || "none",
    whatsappWebhookUrl: settings.whatsappWebhookUrl || "",
    smsProvider: settings.smsProvider || "none",
    smsWebhookUrl: settings.smsWebhookUrl || "",
    updatedAt: settings.updatedAt,
  };
}

async function raw() {
  return Settings.findOneAndUpdate({ key: "app" }, { $setOnInsert: { key: "app" } }, { upsert: true, new: true }).lean();
}

/** Public, non-sensitive subset used by customer-facing pages and the captain app. */
async function publicInfo() {
  const settings = await raw();
  return {
    name: settings.name,
    legalName: settings.legalName || settings.name,
    phone: settings.phone || "",
    supportEmail: settings.supportEmail || "",
    address: settings.address || "",
    logoUrl: settings.logoUrl || "",
    gstin: settings.gstin || "",
    upiId: settings.upiId || "",
    upiPayeeName: settings.upiPayeeName || settings.legalName || settings.name,
    paymentInstructions: settings.paymentInstructions || "",
    locationPingSeconds: settings.locationPingSeconds ?? 30,
  };
}

async function update(payload, actor, req) {
  const settings = await Settings.findOneAndUpdate(
    { key: "app" },
    { $set: payload, $setOnInsert: { key: "app" } },
    { upsert: true, new: true }
  ).lean();
  await auditService.log({
    actor,
    action: "update",
    module: "settings",
    resourceType: "Settings",
    resourceId: settings._id,
    req,
    metadata: payload,
  });
  return get();
}

module.exports = { get, update, raw, publicInfo };
