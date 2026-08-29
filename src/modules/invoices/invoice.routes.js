const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./invoice.service");

const createSchema = Joi.object({
  body: Joi.object({
    type: Joi.string().valid("quotation", "proforma", "tax_invoice", "receipt", "credit_note"),
    customerId: objectId,
    bookingId: objectId,
    tripId: objectId,
    items: Joi.array().items(Joi.object({ description: Joi.string().required(), quantity: Joi.number(), amountPaise: Joi.number().required() })),
    discountPaise: Joi.number().integer().min(0),
    taxPaise: Joi.number().integer().min(0),
    paidPaise: Joi.number().integer().min(0),
    notes: Joi.string().allow(""),
    terms: Joi.string().allow(""),
  }).xor("customerId", "bookingId").required(),
});

const cancelSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    reason: Joi.string().min(3).required(),
    refundPaise: Joi.number().integer().min(0),
  }).required(),
});

async function list(req, res) {
  const data = await service.list(req.query);
  return success(res, { message: "Invoices fetched", data });
}
async function get(req, res) {
  const invoice = await service.getById(req.params.id);
  return success(res, { message: "Invoice fetched", data: { invoice } });
}
async function create(req, res) {
  const invoice = await service.create(req.body, req.user, req);
  return success(res, { message: "Invoice created", data: { invoice }, status: 201 });
}
async function cancel(req, res) {
  const invoice = await service.cancel(req.params.id, req.body, req.user, req);
  return success(res, { message: "Invoice cancelled", data: { invoice } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", requirePermission("invoices.view"), catchAsync(list));
router.post("/", requirePermission("invoices.create"), validate(createSchema), catchAsync(create));
router.post("/:id/cancel", requirePermission("invoices.cancel"), validate(cancelSchema), catchAsync(cancel));
router.get("/:id", requirePermission("invoices.view"), validate(idParamSchema()), catchAsync(get));

module.exports = router;
