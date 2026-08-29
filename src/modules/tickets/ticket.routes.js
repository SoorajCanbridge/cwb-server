const Joi = require("joi");
const { createController, crudRoutes, objectId } = require("../../utils/moduleHttp");
const service = require("./ticket.service");

const createSchema = Joi.object({
  body: Joi.object({
    kind: Joi.string().valid("support", "emergency"),
    category: Joi.string(),
    priority: Joi.string().valid("normal", "high", "critical"),
    title: Joi.string().trim().min(3).required(),
    description: Joi.string().allow(""),
    customerId: objectId,
    bookingId: objectId,
    tripId: objectId,
    passengerName: Joi.string().allow(""),
    assignedTo: objectId,
    lat: Joi.number().allow(null),
    lng: Joi.number().allow(null),
    imageUrl: Joi.string().allow(""),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    kind: Joi.string().valid("support", "emergency"),
    category: Joi.string(),
    priority: Joi.string().valid("normal", "high", "critical"),
    status: Joi.string(),
    title: Joi.string().trim().min(3),
    description: Joi.string().allow(""),
    assignedTo: objectId.allow(null),
    resolution: Joi.string().allow(""),
  }).required(),
});

module.exports = crudRoutes({
  permissions: { view: "tickets.view", create: "tickets.create", update: "tickets.update", delete: "tickets.update" },
  controller: createController(service, {
    list: "Tickets fetched",
    get: "Ticket fetched",
    create: "Ticket created",
    update: "Ticket updated",
    remove: "Ticket deleted",
    key: "ticket",
  }),
  createSchema,
  updateSchema,
});
