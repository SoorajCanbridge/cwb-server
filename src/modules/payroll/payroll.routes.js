const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./payroll.service");

const generateSchema = Joi.object({
  body: Joi.object({
    year: Joi.number().integer().min(2020).required(),
    month: Joi.number().integer().min(1).max(12).required(),
    notes: Joi.string().allow(""),
  }).required(),
});

const lineSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), lineId: objectId.required() }).required(),
  body: Joi.object({
    basePaise: Joi.number().integer(),
    incentivePaise: Joi.number().integer(),
    commissionPaise: Joi.number().integer(),
    adjustmentPaise: Joi.number().integer(),
  }).required(),
});

const adjustmentSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    employeeId: objectId.required(),
    amountPaise: Joi.number().integer().required(),
    reason: Joi.string().trim().min(2).required(),
  }).required(),
});

const incentiveSchema = Joi.object({
  body: Joi.object({
    employeeId: objectId.required(),
    amountPaise: Joi.number().integer().min(1).required(),
    date: Joi.date(),
    note: Joi.string().allow(""),
    tripId: objectId,
  }).required(),
});

async function list(req, res) {
  const data = await service.list(req.query);
  return success(res, { message: "Payroll periods fetched", data });
}

async function get(req, res) {
  const period = await service.getById(req.params.id);
  return success(res, { message: "Payroll period fetched", data: { period } });
}

async function generate(req, res) {
  const period = await service.generate(req.body, req.user, req);
  return success(res, { message: "Payroll generated", data: { period }, status: 201 });
}

async function approve(req, res) {
  const period = await service.approve(req.params.id, req.user, req);
  return success(res, { message: "Payroll approved", data: { period } });
}

async function lock(req, res) {
  const period = await service.lock(req.params.id, req.user, req);
  return success(res, { message: "Payroll locked", data: { period } });
}

async function updateLine(req, res) {
  const period = await service.updateLine(req.params.id, req.params.lineId, req.body, req.user, req);
  return success(res, { message: "Payroll line updated", data: { period } });
}

async function addAdjustment(req, res) {
  const period = await service.addAdjustment(req.params.id, req.body, req.user, req);
  return success(res, { message: "Adjustment posted", data: { period } });
}

async function addIncentive(req, res) {
  const incentive = await service.addIncentive(req.body, req.user, req);
  return success(res, { message: "Incentive recorded", data: { incentive }, status: 201 });
}

const router = express.Router();
router.use(authenticate);
router.get("/periods", requirePermission("payroll.view"), catchAsync(list));
router.post("/periods", requirePermission("payroll.create"), validate(generateSchema), catchAsync(generate));
router.post("/incentives", requirePermission("payroll.create"), validate(incentiveSchema), catchAsync(addIncentive));
router.get("/periods/:id", requirePermission("payroll.view"), validate(idParamSchema()), catchAsync(get));
router.post("/periods/:id/approve", requirePermission("payroll.lock"), validate(idParamSchema()), catchAsync(approve));
router.post("/periods/:id/lock", requirePermission("payroll.lock"), validate(idParamSchema()), catchAsync(lock));
router.post("/periods/:id/adjustments", requirePermission("payroll.adjust"), validate(adjustmentSchema), catchAsync(addAdjustment));
router.patch("/periods/:id/lines/:lineId", requirePermission("payroll.adjust"), validate(lineSchema), catchAsync(updateLine));

module.exports = router;
