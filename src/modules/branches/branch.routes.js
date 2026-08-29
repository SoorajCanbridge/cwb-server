const { createController, crudRoutes } = require("../../utils/moduleHttp");
const Joi = require("joi");
const { objectId } = require("../../utils/moduleHttp");
const service = require("./branch.service");

const createSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(120).required(),
    code: Joi.string().allow(""),
    city: Joi.string().allow(""),
    address: Joi.string().allow(""),
    phone: Joi.string().allow(""),
    status: Joi.string().valid("active", "inactive"),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    name: Joi.string().trim().min(2).max(120),
    code: Joi.string().allow(""),
    city: Joi.string().allow(""),
    address: Joi.string().allow(""),
    phone: Joi.string().allow(""),
    status: Joi.string().valid("active", "inactive"),
  }).required(),
});

const controller = createController(service, {
  list: "Branches fetched",
  get: "Branch fetched",
  create: "Branch created",
  update: "Branch updated",
  remove: "Branch deleted",
  key: "branch",
});

module.exports = crudRoutes({
  permissions: { view: "branches.view", create: "branches.create", update: "branches.update", delete: "branches.delete" },
  controller,
  createSchema,
  updateSchema,
});
