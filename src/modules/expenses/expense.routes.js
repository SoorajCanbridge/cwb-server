const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { createController, objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./expense.service");

const createSchema = Joi.object({
  body: Joi.object({
    kind: Joi.string().valid("trip", "operational"),
    tripId: objectId,
    category: Joi.string(),
    amountPaise: Joi.number().integer().min(1).required(),
    date: Joi.date(),
    description: Joi.string().allow(""),
    paymentMethod: Joi.string(),
    vendor: Joi.string().allow(""),
    receiptUrl: Joi.string().allow(""),
    lat: Joi.number().allow(null),
    lng: Joi.number().allow(null),
    department: Joi.string().allow(""),
    checklistItemId: objectId,
    status: Joi.string(),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    category: Joi.string(),
    amountPaise: Joi.number().integer().min(1),
    date: Joi.date(),
    description: Joi.string().allow(""),
    paymentMethod: Joi.string(),
    vendor: Joi.string().allow(""),
    receiptUrl: Joi.string().allow(""),
    department: Joi.string().allow(""),
  }).required(),
});

const reviewSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    status: Joi.string().valid("reviewed", "approved", "rejected").required(),
    reviewNotes: Joi.string().allow(""),
  }).required(),
});

const controller = createController(service, {
  list: "Expenses fetched",
  get: "Expense fetched",
  create: "Expense created",
  update: "Expense updated",
  remove: "Expense deleted",
  key: "expense",
});

async function review(req, res) {
  const expense = await service.review(req.params.id, req.body, req.user, req);
  return success(res, { message: "Expense reviewed", data: { expense } });
}

async function pay(req, res) {
  const expense = await service.pay(req.params.id, req.user, req);
  return success(res, { message: "Expense marked paid", data: { expense } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", requirePermission("expenses.view"), catchAsync(controller.list));
router.post("/", requirePermission("expenses.create"), validate(createSchema), catchAsync(controller.create));
router.post("/:id/review", requirePermission("expenses.approve"), validate(reviewSchema), catchAsync(review));
router.post("/:id/pay", requirePermission("expenses.approve"), validate(idParamSchema()), catchAsync(pay));
router.get("/:id", requirePermission("expenses.view"), validate(idParamSchema()), catchAsync(controller.get));
router.patch("/:id", requirePermission("expenses.update"), validate(updateSchema), catchAsync(controller.update));
router.delete("/:id", requirePermission("expenses.update"), validate(idParamSchema()), catchAsync(controller.remove));

module.exports = router;
