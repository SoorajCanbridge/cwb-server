const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema, createController } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./booking.service");
const refundService = require("../refunds/refund.service");

const passenger = Joi.object({
  id: objectId,
  name: Joi.string().required(),
  age: Joi.number().allow(null),
  gender: Joi.string().valid("male", "female", "other", "unspecified"),
  phone: Joi.string().allow(""),
  emergencyContact: Joi.string().allow(""),
  pickupLocation: Joi.string().allow(""),
  dropLocation: Joi.string().allow(""),
  pickupStopId: objectId.allow("", null),
  dropStopId: objectId.allow("", null),
  specialRequirements: Joi.string().allow(""),
});

const createSchema = Joi.object({
  body: Joi.object({
    customerId: objectId.required(),
    tripId: objectId.required(),
    packageId: objectId,
    leadId: objectId,
    branchId: objectId,
    salespersonId: objectId,
    passengerCount: Joi.number().integer().min(1).required(),
    passengers: Joi.array().items(passenger),
    pricePaise: Joi.number().integer().min(0).required(),
    discountPaise: Joi.number().integer().min(0),
    taxPaise: Joi.number().integer().min(0),
    status: Joi.string().valid("enquiry", "tentative", "confirmed"),
    notes: Joi.string().allow(""),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    passengers: Joi.array().items(passenger),
    notes: Joi.string().allow(""),
    pricePaise: Joi.number().integer().min(0),
    discountPaise: Joi.number().integer().min(0),
    taxPaise: Joi.number().integer().min(0),
    packageId: objectId.allow(null),
  }).required(),
});

const paymentSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    amountPaise: Joi.number().integer().min(1).required(),
    stage: Joi.string().valid("advance", "second", "final", "other"),
    method: Joi.string().valid("cash", "upi", "card", "bank", "gateway", "other"),
    reference: Joi.string().allow(""),
    notes: Joi.string().allow(""),
    paidAt: Joi.date(),
    override: Joi.boolean(),
  }).required(),
});

const cancelSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({ reason: Joi.string().allow("") }).required(),
});

const paymentDecisionSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), paymentId: objectId.required() }).required(),
  body: Joi.object({
    reference: Joi.string().allow(""),
    notes: Joi.string().allow(""),
    reason: Joi.string().allow(""),
    override: Joi.boolean(),
  }),
});

const chargeSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    label: Joi.string().trim().min(2).required(),
    amountPaise: Joi.number().integer().min(1).required(),
    reason: Joi.string().allow(""),
    imageUrl: Joi.string().allow(""),
  }).required(),
});

const waiveSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), chargeId: objectId.required() }).required(),
  body: Joi.object({ reason: Joi.string().allow("") }),
});

const assignStopsSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    assignments: Joi.array()
      .items(
        Joi.object({
          passengerId: objectId.required(),
          pickupStopId: objectId.allow("", null),
          dropStopId: objectId.allow("", null),
          pickupLocation: Joi.string().allow(""),
          dropLocation: Joi.string().allow(""),
        })
      )
      .min(1)
      .required(),
  }).required(),
});

const refundSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    amountPaise: Joi.number().integer().min(1).required(),
    reason: Joi.string().trim().min(2).required(),
    method: Joi.string().valid("cash", "upi", "bank", "other"),
    invoiceId: objectId,
    paymentId: objectId,
    notes: Joi.string().allow(""),
  }).required(),
});

const ratingSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    stars: Joi.number().integer().min(1).max(5).required(),
    comment: Joi.string().allow(""),
  }).required(),
});

const controller = createController(service, {
  list: "Bookings fetched",
  get: "Booking fetched",
  create: "Booking created",
  update: "Booking updated",
  key: "booking",
});

async function confirm(req, res) {
  const booking = await service.confirm(req.params.id, req.user, req);
  return success(res, { message: "Booking confirmed", data: { booking } });
}

async function addPayment(req, res) {
  if (req.body.override && !req.isSuperAdmin && !req.permissions?.includes("payments.override")) {
    req.body.override = false;
  }
  const booking = await service.addPayment(req.params.id, req.body, req.user, req);
  return success(res, { message: "Payment recorded", data: { booking } });
}

async function cancel(req, res) {
  const booking = await service.cancel(req.params.id, req.body, req.user, req);
  return success(res, { message: "Booking cancelled", data: { booking } });
}

async function listPayments(req, res) {
  const data = await service.listPayments(req.query);
  return success(res, { message: "Payments fetched", data });
}

async function createRefund(req, res) {
  const refund = await refundService.createForBooking(req.params.id, req.body, req.user, req);
  return success(res, { message: "Refund requested", data: { refund }, status: 201 });
}

async function complete(req, res) {
  const booking = await service.complete(req.params.id, req.user, req);
  return success(res, { message: "Booking completed", data: { booking } });
}

async function addRating(req, res) {
  const booking = await service.addRating(req.params.id, req.body, req.user, req);
  return success(res, { message: "Rating recorded", data: { booking } });
}

async function verifyPayment(req, res) {
  if (req.body?.override && !req.isSuperAdmin && !req.permissions?.includes("payments.override")) req.body.override = false;
  const booking = await service.verifyPayment(req.params.id, req.params.paymentId, req.body || {}, req.user, req);
  return success(res, { message: "Payment verified", data: { booking } });
}

async function rejectPayment(req, res) {
  const booking = await service.rejectPayment(req.params.id, req.params.paymentId, req.body || {}, req.user, req);
  return success(res, { message: "Payment rejected", data: { booking } });
}

async function addCharge(req, res) {
  const data = await service.addCharge(req.params.id, req.body, req.user, req);
  return success(res, { message: "Charge added", data, status: 201 });
}

async function waiveCharge(req, res) {
  const booking = await service.waiveCharge(req.params.id, req.params.chargeId, req.body || {}, req.user, req);
  return success(res, { message: "Charge waived", data: { booking } });
}

async function assignStops(req, res) {
  const booking = await service.assignStops(req.params.id, req.body, req.user, req);
  return success(res, { message: "Passenger stops updated", data: { booking } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", requirePermission("bookings.view"), catchAsync(controller.list));
router.get("/payments/list", requirePermission("payments.view"), catchAsync(listPayments));
router.post("/", requirePermission("bookings.create"), validate(createSchema), catchAsync(controller.create));
router.post("/:id/confirm", requirePermission("bookings.update"), validate(idParamSchema()), catchAsync(confirm));
router.post("/:id/payments", requirePermission("payments.create"), validate(paymentSchema), catchAsync(addPayment));
router.post("/:id/cancel", requirePermission("bookings.cancel"), validate(cancelSchema), catchAsync(cancel));
router.post("/:id/refunds", requirePermission("refunds.create"), validate(refundSchema), catchAsync(createRefund));
router.post("/:id/complete", requirePermission("bookings.update"), validate(idParamSchema()), catchAsync(complete));
router.post("/:id/rating", requirePermission("ratings.create"), validate(ratingSchema), catchAsync(addRating));
router.post("/:id/payments/:paymentId/verify", requirePermission("payments.verify"), validate(paymentDecisionSchema), catchAsync(verifyPayment));
router.post("/:id/payments/:paymentId/reject", requirePermission("payments.verify"), validate(paymentDecisionSchema), catchAsync(rejectPayment));
router.post("/:id/charges", requirePermission("bookings.update"), validate(chargeSchema), catchAsync(addCharge));
router.post("/:id/charges/:chargeId/waive", requirePermission("bookings.update"), validate(waiveSchema), catchAsync(waiveCharge));
router.post("/:id/assign-stops", requirePermission("bookings.update"), validate(assignStopsSchema), catchAsync(assignStops));
router.get("/:id", requirePermission("bookings.view"), validate(idParamSchema()), catchAsync(controller.get));
router.patch("/:id", requirePermission("bookings.update"), validate(updateSchema), catchAsync(controller.update));

module.exports = router;
