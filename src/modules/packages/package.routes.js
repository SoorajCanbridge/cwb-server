const Joi = require("joi");
const { createController, crudRoutes, objectId } = require("../../utils/moduleHttp");
const service = require("./package.service");

const createSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    destinationId: objectId,
    description: Joi.string().allow(""),
    durationDays: Joi.number().integer().min(1),
    basePricePaise: Joi.number().integer().min(0),
    inclusions: Joi.array().items(Joi.string()),
    exclusions: Joi.array().items(Joi.string()),
    status: Joi.string().valid("draft", "published", "archived"),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    name: Joi.string().trim().min(2),
    destinationId: objectId.allow(null),
    description: Joi.string().allow(""),
    durationDays: Joi.number().integer().min(1),
    basePricePaise: Joi.number().integer().min(0),
    inclusions: Joi.array().items(Joi.string()),
    exclusions: Joi.array().items(Joi.string()),
    status: Joi.string().valid("draft", "published", "archived"),
  }).required(),
});

module.exports = crudRoutes({
  permissions: { view: "packages.view", create: "packages.create", update: "packages.update", delete: "packages.delete" },
  controller: createController(service, {
    list: "Packages fetched",
    get: "Package fetched",
    create: "Package created",
    update: "Package updated",
    remove: "Package deleted",
    key: "package",
  }),
  createSchema,
  updateSchema,
});
