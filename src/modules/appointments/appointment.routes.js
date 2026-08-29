const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./appointment.service");

const objectIdOrEmpty = objectId.allow("", null);

const createSchema = Joi.object({
  body: Joi.object({
    leadId: objectIdOrEmpty,
    customerId: objectIdOrEmpty,
    title: Joi.string().allow(""),
    type: Joi.string().valid("follow_up", "call", "office_visit", "site_visit", "video", "other"),
    startAt: Joi.date().required(),
    endAt: Joi.date().allow(null, ""),
    assignedTo: objectIdOrEmpty,
    location: Joi.string().allow(""),
    notes: Joi.string().allow(""),
    reminderAt: Joi.date().allow(null, ""),
    reminderMinutes: Joi.number().integer().min(0).allow(null, ""),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    title: Joi.string(),
    type: Joi.string().valid("follow_up", "call", "office_visit", "site_visit", "video", "other"),
    startAt: Joi.date(),
    endAt: Joi.date().allow(null, ""),
    assignedTo: objectIdOrEmpty,
    location: Joi.string().allow(""),
    notes: Joi.string().allow(""),
    reminderAt: Joi.date().allow(null, ""),
    reminderMinutes: Joi.number().integer().min(0).allow(null, ""),
    status: Joi.string().valid("scheduled", "completed", "cancelled", "no_show"),
    outcome: Joi.string().allow(""),
  }).required(),
});

const completeSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    outcome: Joi.string().allow(""),
    status: Joi.string().valid("completed", "no_show"),
  }).default({}),
});

const router = express.Router();
router.use(authenticate);

router.get("/", requirePermission("leads.view"), catchAsync(async (req, res) => {
  const data = await service.list(req.query, req.user);
  return success(res, { message: "Appointments fetched", data });
}));

router.get("/due", requirePermission("leads.view"), catchAsync(async (req, res) => {
  const data = await service.due(req.query, req.user);
  return success(res, { message: "Due appointments fetched", data });
}));

router.post("/flush-reminders", requirePermission("leads.view"), catchAsync(async (req, res) => {
  const data = await service.flushReminders();
  return success(res, { message: "Reminders flushed", data });
}));

router.post("/", requirePermission("leads.update"), validate(createSchema), catchAsync(async (req, res) => {
  const appointment = await service.create(req.body, req.user, req);
  return success(res, { message: "Appointment created", data: { appointment }, status: 201 });
}));

router.get("/:id", requirePermission("leads.view"), validate(idParamSchema()), catchAsync(async (req, res) => {
  const appointment = await service.getById(req.params.id);
  return success(res, { message: "Appointment fetched", data: { appointment } });
}));

router.patch("/:id", requirePermission("leads.update"), validate(updateSchema), catchAsync(async (req, res) => {
  const appointment = await service.update(req.params.id, req.body, req.user, req);
  return success(res, { message: "Appointment updated", data: { appointment } });
}));

router.post("/:id/complete", requirePermission("leads.update"), validate(completeSchema), catchAsync(async (req, res) => {
  const appointment = await service.complete(req.params.id, req.body || {}, req.user, req);
  return success(res, { message: "Appointment completed", data: { appointment } });
}));

router.post("/:id/cancel", requirePermission("leads.update"), validate(idParamSchema()), catchAsync(async (req, res) => {
  const appointment = await service.cancel(req.params.id, req.body || {}, req.user, req);
  return success(res, { message: "Appointment cancelled", data: { appointment } });
}));

module.exports = router;
