const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./leadCategory.service");

const createSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    slug: Joi.string().trim().allow(""),
    color: Joi.string().allow(""),
    sortOrder: Joi.number().integer(),
    isActive: Joi.boolean(),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    name: Joi.string().trim().min(2),
    slug: Joi.string().trim(),
    color: Joi.string().allow(""),
    sortOrder: Joi.number().integer(),
    isActive: Joi.boolean(),
  }).required(),
});

const router = express.Router();
router.use(authenticate);

router.get("/", requirePermission("leads.view"), catchAsync(async (req, res) => {
  const data = await service.list(req.query);
  return success(res, { message: "Lead categories fetched", data });
}));

router.post("/", requirePermission("leads.update"), validate(createSchema), catchAsync(async (req, res) => {
  const category = await service.create(req.body, req.user, req);
  return success(res, { message: "Lead category created", data: { category }, status: 201 });
}));

router.patch("/:id", requirePermission("leads.update"), validate(updateSchema), catchAsync(async (req, res) => {
  const category = await service.update(req.params.id, req.body, req.user, req);
  return success(res, { message: "Lead category updated", data: { category } });
}));

module.exports = router;
