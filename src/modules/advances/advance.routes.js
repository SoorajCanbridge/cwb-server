const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./advance.service");

const approveSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    status: Joi.string().valid("approved", "rejected").required(),
    approvedPaise: Joi.number().integer().min(0),
    reviewNotes: Joi.string().allow(""),
  }).required(),
});

async function list(req, res) {
  const data = await service.list(req.query);
  return success(res, { message: "Advances fetched", data });
}
async function get(req, res) {
  const advance = await service.getById(req.params.id);
  return success(res, { message: "Advance fetched", data: { advance } });
}
async function approve(req, res) {
  const advance = await service.approve(req.params.id, req.body, req.user, req);
  return success(res, { message: "Advance reviewed", data: { advance } });
}
async function pay(req, res) {
  const advance = await service.pay(req.params.id, req.user, req);
  return success(res, { message: "Advance marked paid", data: { advance } });
}
async function settle(req, res) {
  const advance = await service.settle(req.params.id, req.user, req);
  return success(res, { message: "Advance settled", data: { advance } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", requirePermission("expenses.view"), catchAsync(list));
router.post("/:id/approve", requirePermission("expenses.approve"), validate(approveSchema), catchAsync(approve));
router.post("/:id/pay", requirePermission("expenses.approve"), validate(idParamSchema()), catchAsync(pay));
router.post("/:id/settle", requirePermission("expenses.approve"), validate(idParamSchema()), catchAsync(settle));
router.get("/:id", requirePermission("expenses.view"), validate(idParamSchema()), catchAsync(get));

module.exports = router;
