const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./refund.service");

const approveSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    status: Joi.string().valid("approved", "rejected"),
    reject: Joi.boolean(),
    notes: Joi.string().allow(""),
  }),
});

const processSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({ notes: Joi.string().allow("") }),
});

async function list(req, res) {
  const data = await service.list(req.query);
  return success(res, { message: "Refunds fetched", data });
}

async function get(req, res) {
  const refund = await service.getById(req.params.id);
  return success(res, { message: "Refund fetched", data: { refund } });
}

async function approve(req, res) {
  const refund = await service.approve(req.params.id, req.body, req.user, req);
  return success(res, { message: refund.status === "rejected" ? "Refund rejected" : "Refund approved", data: { refund } });
}

async function processRefund(req, res) {
  const refund = await service.process(req.params.id, req.body, req.user, req);
  return success(res, { message: "Refund processed", data: { refund } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", requirePermission("refunds.view"), catchAsync(list));
router.get("/:id", requirePermission("refunds.view"), validate(idParamSchema()), catchAsync(get));
router.post("/:id/approve", requirePermission("refunds.approve"), validate(approveSchema), catchAsync(approve));
router.post("/:id/process", requirePermission("refunds.process"), validate(processSchema), catchAsync(processRefund));

module.exports = router;
