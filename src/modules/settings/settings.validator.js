const Joi = require("joi");

const updateSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(80),
    supportEmail: Joi.string().trim().email(),
    legalName: Joi.string().trim().allow(""),
    gstin: Joi.string().trim().allow(""),
    address: Joi.string().allow(""),
    phone: Joi.string().allow(""),
    logoUrl: Joi.string().allow(""),
    commissionRateBps: Joi.number().integer().min(0).max(10000),
    signupEnabled: Joi.boolean(),
    maintenanceMode: Joi.boolean(),
    upiId: Joi.string().trim().allow(""),
    upiPayeeName: Joi.string().trim().allow(""),
    paymentInstructions: Joi.string().allow(""),
    prepWindowHours: Joi.number().integer().min(0).max(240),
    bookingHoldHours: Joi.number().integer().min(0).max(720),
    quotationValidityDays: Joi.number().integer().min(1).max(90),
    quotationTerms: Joi.string().allow(""),
    locationPingSeconds: Joi.number().integer().min(5).max(600),
    whatsappProvider: Joi.string().valid("none", "webhook"),
    whatsappWebhookUrl: Joi.string().allow(""),
    smsProvider: Joi.string().valid("none", "webhook"),
    smsWebhookUrl: Joi.string().allow(""),
  }).required(),
});

module.exports = { updateSchema };
