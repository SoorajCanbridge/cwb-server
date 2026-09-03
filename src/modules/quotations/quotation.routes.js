const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./quotation.service");

const item = Joi.object({
  id: objectId,
  label: Joi.string().trim().min(1).required(),
  description: Joi.string().allow(""),
  quantity: Joi.number().min(0),
  unitPaise: Joi.number().integer().min(0),
  amountPaise: Joi.number().integer().min(0),
});

const scheduleItem = Joi.object({
  id: objectId,
  stage: Joi.string().valid("advance", "second", "final", "other"),
  label: Joi.string().allow(""),
  amountPaise: Joi.number().integer().min(0).required(),
  dueAt: Joi.date().allow(null, ""),
});

const recipient = Joi.object({
  name: Joi.string().allow(""),
  phone: Joi.string().allow(""),
  email: Joi.string().allow(""),
});

const bodyFields = {
  leadId: objectId.allow("", null),
  customerId: objectId.allow("", null),
  packageId: objectId.allow("", null),
  tripId: objectId.allow("", null),
  branchId: objectId.allow("", null),
  salespersonId: objectId.allow("", null),
  title: Joi.string().allow(""),
  recipient,
  travelDate: Joi.date().allow(null, ""),
  peopleCount: Joi.number().integer().min(1),
  items: Joi.array().items(item),
  discountPaise: Joi.number().integer().min(0),
  taxPaise: Joi.number().integer().min(0),
  paymentSchedule: Joi.array().items(scheduleItem),
  inclusions: Joi.array().items(Joi.string()),
  exclusions: Joi.array().items(Joi.string()),
  terms: Joi.string().allow(""),
  notes: Joi.string().allow(""),
  validUntil: Joi.date().allow(null, ""),
};

const createSchema = Joi.object({ body: Joi.object(bodyFields).required() });
const updateSchema = Joi.object({ params: Joi.object({ id: objectId.required() }).required(), body: Joi.object(bodyFields).required() });
const sendSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({ channels: Joi.array().items(Joi.string().valid("whatsapp", "email", "sms")) }),
});
const acceptSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({ name: Joi.string().allow(""), phone: Joi.string().allow("") }),
});
const rejectSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({ reason: Joi.string().allow("") }),
});
const convertSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    tripId: objectId,
    status: Joi.string().valid("tentative", "confirmed"),
    passengerCount: Joi.number().integer().min(1),
    passengers: Joi.array().items(
      Joi.object({
        name: Joi.string().required(),
        age: Joi.number().allow(null),
        gender: Joi.string().valid("male", "female", "other", "unspecified"),
        phone: Joi.string().allow(""),
        emergencyContact: Joi.string().allow(""),
        pickupLocation: Joi.string().allow(""),
        dropLocation: Joi.string().allow(""),
        specialRequirements: Joi.string().allow(""),
      })
    ),
    notes: Joi.string().allow(""),
  }),
});
const draftSchema = Joi.object({ params: Joi.object({ leadId: objectId.required() }).required() });

async function list(req, res) {
  return success(res, { message: "Quotations fetched", data: await service.list(req.query) });
}
async function stats(req, res) {
  return success(res, { message: "Quotation stats", data: await service.stats() });
}
async function get(req, res) {
  return success(res, { message: "Quotation fetched", data: { quotation: await service.getById(req.params.id) } });
}
async function create(req, res) {
  return success(res, { message: "Quotation created", data: { quotation: await service.create(req.body, req.user, req) }, status: 201 });
}
async function update(req, res) {
  return success(res, { message: "Quotation updated", data: { quotation: await service.update(req.params.id, req.body, req.user, req) } });
}
async function remove(req, res) {
  return success(res, { message: "Quotation deleted", data: await service.remove(req.params.id, req.user, req) });
}
async function send(req, res) {
  return success(res, { message: "Quotation sent", data: await service.send(req.params.id, req.body || {}, req.user, req) });
}
async function revise(req, res) {
  return success(res, { message: "Quotation revised", data: { quotation: await service.revise(req.params.id, req.body || {}, req.user, req) }, status: 201 });
}
async function accept(req, res) {
  return success(res, { message: "Quotation accepted", data: { quotation: await service.accept(req.params.id, req.body || {}, req.user, req) } });
}
async function reject(req, res) {
  return success(res, { message: "Quotation rejected", data: { quotation: await service.reject(req.params.id, req.body || {}, req.user, req) } });
}
async function convert(req, res) {
  return success(res, { message: "Quotation converted to booking", data: await service.convert(req.params.id, req.body || {}, req.user, req), status: 201 });
}
async function draftFromLead(req, res) {
  return success(res, { message: "Quotation draft", data: { draft: await service.draftFromLead(req.params.leadId) } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", requirePermission("quotations.view"), catchAsync(list));
router.get("/stats", requirePermission("quotations.view"), catchAsync(stats));
router.get("/draft-from-lead/:leadId", requirePermission("quotations.create"), validate(draftSchema), catchAsync(draftFromLead));
router.post("/", requirePermission("quotations.create"), validate(createSchema), catchAsync(create));
router.get("/:id", requirePermission("quotations.view"), validate(idParamSchema()), catchAsync(get));
router.patch("/:id", requirePermission("quotations.create"), validate(updateSchema), catchAsync(update));
router.delete("/:id", requirePermission("quotations.delete"), validate(idParamSchema()), catchAsync(remove));
router.post("/:id/send", requirePermission("quotations.update"), validate(sendSchema), catchAsync(send));
router.post("/:id/revise", requirePermission("quotations.create"), validate(updateSchema), catchAsync(revise));
router.post("/:id/accept", requirePermission("quotations.update"), validate(acceptSchema), catchAsync(accept));
router.post("/:id/reject", requirePermission("quotations.update"), validate(rejectSchema), catchAsync(reject));
router.post("/:id/convert", requirePermission("quotations.update"), validate(convertSchema), catchAsync(convert));

module.exports = router;
