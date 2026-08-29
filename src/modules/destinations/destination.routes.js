const Joi = require("joi");
const { createController, crudRoutes, objectId } = require("../../utils/moduleHttp");
const service = require("./destination.service");

const createSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    slug: Joi.string().allow(""),
    region: Joi.string().allow(""),
    description: Joi.string().allow(""),
    lat: Joi.number().allow(null),
    lng: Joi.number().allow(null),
    radiusMeters: Joi.number().min(10),
    status: Joi.string().valid("draft", "published", "archived"),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    name: Joi.string().trim().min(2),
    slug: Joi.string().allow(""),
    region: Joi.string().allow(""),
    description: Joi.string().allow(""),
    lat: Joi.number().allow(null),
    lng: Joi.number().allow(null),
    radiusMeters: Joi.number().min(10),
    status: Joi.string().valid("draft", "published", "archived"),
  }).required(),
});

module.exports = crudRoutes({
  permissions: {
    view: "destinations.view",
    create: "destinations.create",
    update: "destinations.update",
    delete: "destinations.delete",
  },
  controller: createController(service, {
    list: "Destinations fetched",
    get: "Destination fetched",
    create: "Destination created",
    update: "Destination updated",
    remove: "Destination deleted",
    key: "destination",
  }),
  createSchema,
  updateSchema,
});
