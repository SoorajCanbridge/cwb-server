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
  }).required(),
});

module.exports = { updateSchema };
