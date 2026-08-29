const Joi = require("joi");
const { crudRoutes, createController } = require("../../utils/moduleHttp");
const service = require("./vehicle.service");

const createSchema = Joi.object({
  body: Joi.object({
    number: Joi.string().trim().uppercase().required(),
    type: Joi.string().allow(""),
    seatingCapacity: Joi.number().integer().min(0),
    status: Joi.string().valid("active", "maintenance", "retired"),
    insuranceExpiresAt: Joi.date().allow(null),
    fitnessExpiresAt: Joi.date().allow(null),
    notes: Joi.string().allow(""),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: Joi.string().hex().length(24).required() }).required(),
  body: Joi.object({
    number: Joi.string().trim().uppercase(),
    type: Joi.string().allow(""),
    seatingCapacity: Joi.number().integer().min(0),
    status: Joi.string().valid("active", "maintenance", "retired"),
    insuranceExpiresAt: Joi.date().allow(null),
    fitnessExpiresAt: Joi.date().allow(null),
    notes: Joi.string().allow(""),
  }).required(),
});

const controller = createController(service, {
  list: "Vehicles fetched",
  get: "Vehicle fetched",
  create: "Vehicle created",
  update: "Vehicle updated",
  key: "vehicle",
});

module.exports = crudRoutes({
  permissions: { view: "vehicles.view", create: "vehicles.create", update: "vehicles.update" },
  controller,
  createSchema,
  updateSchema,
});
