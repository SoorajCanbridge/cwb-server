const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./captain.service");

const attendanceSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    bookingId: objectId.required(),
    passengerId: objectId.required(),
    status: Joi.string().valid("present", "absent", "late", "cancelled", "replaced").required(),
    method: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
  }).required(),
});

const checklistSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), itemId: objectId.required() }).required(),
  body: Joi.object({
    lat: Joi.number().required(),
    lng: Joi.number().required(),
    accuracy: Joi.number(),
    imageUrl: Joi.string().allow(""),
    notes: Joi.string().allow(""),
  }).required(),
});

const expenseSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    category: Joi.string().required(),
    amountPaise: Joi.number().integer().min(1).required(),
    description: Joi.string().allow(""),
    paymentMethod: Joi.string(),
    receiptUrl: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
    date: Joi.date(),
  }).required(),
});

const emergencySchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    title: Joi.string().allow(""),
    description: Joi.string().required(),
    category: Joi.string(),
    priority: Joi.string().valid("normal", "high", "critical"),
    passengerName: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
    imageUrl: Joi.string().allow(""),
  }).required(),
});

const syncSchema = Joi.object({
  body: Joi.object({
    items: Joi.array()
      .items(
        Joi.object({
          key: Joi.string().required(),
          type: Joi.string().valid("attendance", "checklist", "expense", "emergency").required(),
          tripId: objectId.required(),
          payload: Joi.object().unknown(true),
        })
      )
      .required(),
  }).required(),
});

async function dashboard(req, res) {
  const data = await service.dashboard(req.user);
  return success(res, { message: "Captain dashboard", data });
}
async function trips(req, res) {
  const items = await service.assignedTrips(req.user, req.query);
  return success(res, { message: "Assigned trips fetched", data: { items } });
}
async function trip(req, res) {
  const data = await service.tripDetail(req.user, req.params.id);
  return success(res, { message: "Trip fetched", data });
}
async function attendance(req, res) {
  const data = await service.markAttendance(req.user, req.params.id, req.body);
  return success(res, { message: "Attendance saved", data });
}
async function checklist(req, res) {
  const data = await service.verifyChecklist(req.user, req.params.id, req.params.itemId, req.body);
  return success(res, { message: "Checklist verified", data: { item: data } });
}
async function expense(req, res) {
  const expenseDoc = await service.addExpense(req.user, req.params.id, req.body, req);
  return success(res, { message: "Expense submitted", data: { expense: expenseDoc }, status: 201 });
}
async function emergency(req, res) {
  const ticket = await service.addEmergency(req.user, req.params.id, req.body, req);
  return success(res, { message: "Emergency reported", data: { ticket }, status: 201 });
}
async function sync(req, res) {
  const data = await service.sync(req.user, req.body.items, req);
  return success(res, { message: "Sync complete", data });
}

const router = express.Router();
router.use(authenticate);
router.use(requirePermission("captain.trips"));
router.get("/dashboard", catchAsync(dashboard));
router.get("/trips", catchAsync(trips));
router.post("/sync", validate(syncSchema), catchAsync(sync));
router.get("/trips/:id", catchAsync(trip));
router.post("/trips/:id/attendance", validate(attendanceSchema), catchAsync(attendance));
router.post("/trips/:id/checklist/:itemId/verify", validate(checklistSchema), catchAsync(checklist));
router.post("/trips/:id/expenses", validate(expenseSchema), catchAsync(expense));
router.post("/trips/:id/emergencies", validate(emergencySchema), catchAsync(emergency));

module.exports = router;
