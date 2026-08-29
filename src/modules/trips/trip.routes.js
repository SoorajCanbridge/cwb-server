const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema, createController } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./trip.service");

const itinerary = Joi.array().items(
  Joi.object({
    day: Joi.number().integer().min(1).required(),
    title: Joi.string().allow(""),
    description: Joi.string().allow(""),
    activities: Joi.array().items(Joi.object({ name: Joi.string().required(), time: Joi.string().allow(""), location: Joi.string().allow(""), notes: Joi.string().allow("") })),
  })
);

const checklist = Joi.array().items(
  Joi.object({
    label: Joi.string().required(),
    sortOrder: Joi.number(),
    expectedLat: Joi.number().allow(null),
    expectedLng: Joi.number().allow(null),
    radiusMeters: Joi.number(),
  })
);

const createSchema = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    packageId: objectId,
    destinationId: objectId,
    branchId: objectId,
    startAt: Joi.date().required(),
    endAt: Joi.date().required(),
    reportingTime: Joi.string().allow(""),
    startLocation: Joi.string().allow(""),
    endLocation: Joi.string().allow(""),
    pickupPoint: Joi.string().allow(""),
    dropoffPoint: Joi.string().allow(""),
    route: Joi.string().allow(""),
    specialInstructions: Joi.string().allow(""),
    emergencyContacts: Joi.string().allow(""),
    officeContact: Joi.string().allow(""),
    capacity: Joi.number().integer().min(1).required(),
    blockedSlots: Joi.number().integer().min(0),
    status: Joi.string(),
    captainId: objectId,
    driverId: objectId,
    vehicleId: objectId,
    vehicle: Joi.object({ number: Joi.string().allow(""), type: Joi.string().allow(""), seatingCapacity: Joi.number() }),
    itinerary,
    checklist,
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    name: Joi.string().trim().min(2),
    packageId: objectId.allow(null),
    destinationId: objectId.allow(null),
    branchId: objectId.allow(null),
    startAt: Joi.date(),
    endAt: Joi.date(),
    reportingTime: Joi.string().allow(""),
    startLocation: Joi.string().allow(""),
    endLocation: Joi.string().allow(""),
    pickupPoint: Joi.string().allow(""),
    dropoffPoint: Joi.string().allow(""),
    route: Joi.string().allow(""),
    specialInstructions: Joi.string().allow(""),
    emergencyContacts: Joi.string().allow(""),
    officeContact: Joi.string().allow(""),
    capacity: Joi.number().integer().min(1),
    blockedSlots: Joi.number().integer().min(0),
    status: Joi.string(),
    captainId: objectId.allow(null),
    driverId: objectId.allow(null),
    vehicleId: objectId.allow(null),
    vehicle: Joi.object({ number: Joi.string().allow(""), type: Joi.string().allow(""), seatingCapacity: Joi.number() }),
    itinerary,
    checklist,
  }).required(),
});

const statusSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    status: Joi.string().valid("scheduled", "assigned", "ready", "started", "in_progress", "completed", "cancelled", "emergency").required(),
  }).required(),
});

const controller = createController(service, {
  list: "Trips fetched",
  get: "Trip fetched",
  create: "Trip created",
  update: "Trip updated",
  remove: "Trip deleted",
  key: "trip",
});

async function setStatus(req, res) {
  const trip = await service.setStatus(req.params.id, req.body.status, req.user, req);
  return success(res, { message: "Trip status updated", data: { trip } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", requirePermission("trips.view"), catchAsync(controller.list));
router.post("/", requirePermission("trips.create"), validate(createSchema), catchAsync(controller.create));
router.post("/:id/status", requirePermission("trips.update"), validate(statusSchema), catchAsync(setStatus));
router.get("/:id", requirePermission("trips.view"), validate(idParamSchema()), catchAsync(controller.get));
router.patch("/:id", requirePermission("trips.update"), validate(updateSchema), catchAsync(controller.update));
router.delete("/:id", requirePermission("trips.delete"), validate(idParamSchema()), catchAsync(controller.remove));

module.exports = router;
