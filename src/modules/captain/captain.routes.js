const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const { upload, fileUrl } = require("../../utils/uploads");
const ApiError = require("../../utils/ApiError");
const service = require("./captain.service");

const attendanceSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    bookingId: objectId,
    passengerId: objectId,
    status: Joi.string().valid("present", "absent", "late", "cancelled", "replaced").required(),
    method: Joi.string().valid("manual", "qr", "otp", "biometric").allow(""),
    deviceInfo: Joi.string().allow(""),
    otp: Joi.string().allow(""),
    qrToken: Joi.string().allow(""),
    checklistItemId: objectId,
    phase: Joi.string().valid("pickup", "reboard", "dropoff"),
    notes: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
  }).required(),
});

const bulkAttendanceSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    checklistItemId: objectId.required(),
    phase: Joi.string().valid("pickup", "reboard", "dropoff"),
    method: Joi.string().valid("manual", "qr", "otp", "biometric").allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
    passengers: Joi.array()
      .items(
        Joi.object({
          bookingId: objectId.required(),
          passengerId: objectId.required(),
          status: Joi.string().valid("present", "absent", "late", "cancelled", "replaced").required(),
          method: Joi.string().allow(""),
        })
      )
      .min(1)
      .required(),
  }).required(),
});

const otpSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    bookingId: objectId.required(),
    passengerId: objectId.required(),
  }).required(),
});

const qrQuerySchema = Joi.object({
  params: Joi.object({ id: objectId.required(), passengerId: objectId.required() }).required(),
  query: Joi.object({ bookingId: objectId.required() }).required(),
});

const checklistSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), itemId: objectId.required() }).required(),
  body: Joi.object({
    lat: Joi.number().required(),
    lng: Joi.number().required(),
    accuracy: Joi.number(),
    imageUrl: Joi.string().allow(""),
    photos: Joi.array().items(Joi.string()),
    notes: Joi.string().allow(""),
  }).required(),
});

const skipSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), itemId: objectId.required() }).required(),
  body: Joi.object({
    notes: Joi.string().allow(""),
  }),
});

const departSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), itemId: objectId.required() }).required(),
  body: Joi.object({
    departedAt: Joi.date(),
    notes: Joi.string().allow(""),
    force: Joi.boolean(),
    lat: Joi.number(),
    lng: Joi.number(),
  }),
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
    checklistItemId: objectId,
  }).required(),
});

const emergencySchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    title: Joi.string().allow(""),
    description: Joi.string().required(),
    category: Joi.string(),
    kind: Joi.string().valid("support", "emergency"),
    priority: Joi.string().valid("normal", "high", "critical"),
    passengerName: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
    imageUrl: Joi.string().allow(""),
  }).required(),
});

const ticketSchema = Joi.object({
  body: Joi.object({
    tripId: objectId,
    title: Joi.string().allow(""),
    description: Joi.string().required(),
    category: Joi.string(),
    kind: Joi.string().valid("support", "emergency"),
    priority: Joi.string().valid("normal", "high", "critical"),
    passengerName: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
    imageUrl: Joi.string().allow(""),
  }).required(),
});

const statusSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    status: Joi.string().valid("ready", "started", "in_progress", "completed", "emergency").required(),
    overridePrep: Joi.boolean(),
    note: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
  }).required(),
});

const arriveSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), itemId: objectId.required() }).required(),
  body: Joi.object({
    lat: Joi.number().required(),
    lng: Joi.number().required(),
    accuracy: Joi.number(),
    arrivedAt: Joi.date(),
    imageUrl: Joi.string().allow(""),
    photos: Joi.array().items(Joi.string()),
    notes: Joi.string().allow(""),
  }).required(),
});

const activitySchema = Joi.object({
  params: Joi.object({ id: objectId.required(), itemId: objectId.required() }).required(),
  body: Joi.object({
    title: Joi.string().allow(""),
    notes: Joi.string().allow(""),
    vendor: Joi.object({ name: Joi.string().allow(""), phone: Joi.string().allow("") }),
    billAmountPaise: Joi.number().integer().min(0),
    createExpense: Joi.boolean(),
    expenseCategory: Joi.string(),
    paymentMethod: Joi.string(),
    receiptUrl: Joi.string().allow(""),
    headcount: Joi.number().integer().min(0),
    photos: Joi.array().items(Joi.string()),
    imageUrl: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
  }).required(),
});

const prepSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), itemId: objectId.required() }).required(),
  body: Joi.object({
    done: Joi.boolean(),
    notes: Joi.string().allow(""),
    imageUrl: Joi.string().allow(""),
  }),
});

const contactedSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    bookingId: objectId.required(),
    passengerId: objectId.required(),
    channel: Joi.string().valid("call", "whatsapp", "sms").default("call"),
    outcome: Joi.string().allow(""),
  }).required(),
});

const locationSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    points: Joi.array()
      .items(
        Joi.object({
          lat: Joi.number().required(),
          lng: Joi.number().required(),
          accuracy: Joi.number().allow(null),
          speed: Joi.number().allow(null),
          heading: Joi.number().allow(null),
          at: Joi.date(),
        })
      )
      .min(1)
      .max(500)
      .required(),
  }).required(),
});

const collectSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), bookingId: objectId.required() }).required(),
  body: Joi.object({
    amountPaise: Joi.number().integer().min(1).required(),
    method: Joi.string().valid("cash", "upi", "bank", "card", "other").default("cash"),
    stage: Joi.string().valid("advance", "second", "final", "other"),
    reference: Joi.string().allow(""),
    payerName: Joi.string().allow(""),
    screenshotUrl: Joi.string().allow(""),
    notes: Joi.string().allow(""),
    lat: Joi.number(),
    lng: Joi.number(),
  }).required(),
});

const chargeSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), bookingId: objectId.required() }).required(),
  body: Joi.object({
    label: Joi.string().trim().min(2).required(),
    amountPaise: Joi.number().integer().min(1).required(),
    reason: Joi.string().allow(""),
    imageUrl: Joi.string().allow(""),
  }).required(),
});

const qrSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), bookingId: objectId.required() }).required(),
  query: Joi.object({ amountPaise: Joi.number().integer().min(0) }),
});

const advanceSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    requestedPaise: Joi.number().integer().min(1).required(),
    notes: Joi.string().allow(""),
  }).required(),
});

const syncSchema = Joi.object({
  body: Joi.object({
    items: Joi.array()
      .items(
        Joi.object({
          key: Joi.string().required(),
          type: Joi.string()
            .valid(
              "attendance",
              "attendance_bulk",
              "checklist",
              "checklist_arrive",
              "checklist_activity",
              "checklist_depart",
              "expense",
              "emergency",
              "advance_request",
              "location",
              "collect_payment",
              "charge",
              "prep",
              "contacted",
              "status"
            )
            .required(),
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
async function attendanceBulk(req, res) {
  const data = await service.markAttendanceBulk(req.user, req.params.id, req.body);
  return success(res, { message: "Attendance saved", data });
}
async function workflow(req, res) {
  const data = await service.tripWorkflow(req.user, req.params.id);
  return success(res, { message: "Trip workflow", data });
}
async function attendanceOtp(req, res) {
  const data = await service.issueAttendanceOtp(req.user, req.params.id, req.body);
  return success(res, { message: "Attendance OTP issued", data });
}
async function passengerQr(req, res) {
  const data = await service.passengerQr(req.user, req.params.id, req.params.passengerId, req.query.bookingId);
  return success(res, { message: "Passenger QR issued", data });
}
async function checklist(req, res) {
  const data = await service.verifyChecklist(req.user, req.params.id, req.params.itemId, req.body);
  return success(res, { message: "Checklist verified", data: { item: data } });
}
async function skipChecklist(req, res) {
  const data = await service.skipChecklist(req.user, req.params.id, req.params.itemId, req.body);
  return success(res, { message: "Checklist item skipped", data: { item: data } });
}
async function departChecklist(req, res) {
  const data = await service.departChecklist(req.user, req.params.id, req.params.itemId, req.body);
  return success(res, { message: "Departure recorded", data: { item: data } });
}
async function expense(req, res) {
  const expenseDoc = await service.addExpense(req.user, req.params.id, req.body, req);
  return success(res, { message: "Expense submitted", data: { expense: expenseDoc }, status: 201 });
}
async function emergency(req, res) {
  const ticket = await service.addEmergency(req.user, req.params.id, req.body, req);
  return success(res, { message: "Emergency reported", data: { ticket }, status: 201 });
}
async function status(req, res) {
  const canOverride = req.isSuperAdmin || req.permissions?.includes("trips.override_prep");
  const tripDoc = await service.setCaptainStatus(req.user, req.params.id, req.body.status, {
    overridePrep: Boolean(req.body.overridePrep && canOverride),
    note: req.body.note,
    lat: req.body.lat,
    lng: req.body.lng,
  });
  return success(res, { message: "Trip status updated", data: { trip: tripDoc } });
}
async function arrive(req, res) {
  const data = await service.arriveChecklist(req.user, req.params.id, req.params.itemId, req.body);
  return success(res, { message: "Arrival recorded", data: { item: data } });
}
async function activity(req, res) {
  const data = await service.logActivity(req.user, req.params.id, req.params.itemId, req.body, req);
  return success(res, { message: "Activity logged", data, status: 201 });
}
async function prep(req, res) {
  const data = await service.prepItem(req.user, req.params.id, req.params.itemId, req.body || {});
  return success(res, { message: "Preparation updated", data });
}
async function manifest(req, res) {
  const data = await service.passengerManifest(req.user, req.params.id);
  return success(res, { message: "Passenger manifest", data });
}
async function contacted(req, res) {
  const data = await service.markContacted(req.user, req.params.id, req.body);
  return success(res, { message: "Passenger marked as contacted", data });
}
async function location(req, res) {
  const data = await service.pushLocations(req.user, req.params.id, req.body);
  return success(res, { message: "Location received", data });
}
async function collections(req, res) {
  const data = await service.collections(req.user, req.params.id);
  return success(res, { message: "Collections", data });
}
async function collect(req, res) {
  const data = await service.collectPayment(req.user, req.params.id, req.params.bookingId, req.body, req);
  return success(res, { message: req.body.method === "cash" ? "Cash collected" : "Payment reported for verification", data, status: 201 });
}
async function charge(req, res) {
  const data = await service.addBookingCharge(req.user, req.params.id, req.params.bookingId, req.body, req);
  return success(res, { message: "Charge added", data, status: 201 });
}
async function paymentQr(req, res) {
  const data = await service.paymentQr(req.user, req.params.id, req.params.bookingId, req.query.amountPaise);
  return success(res, { message: "UPI payment request", data });
}
async function timeline(req, res) {
  const data = await service.tripTimeline(req.user, req.params.id, req.query);
  return success(res, { message: "Trip timeline", data });
}
async function tickets(req, res) {
  const items = await service.listTickets(req.user, req.query);
  return success(res, { message: "Tickets fetched", data: { items } });
}
async function createTicket(req, res) {
  const ticket = await service.createTicket(req.user, req.body, req);
  return success(res, { message: "Ticket created", data: { ticket }, status: 201 });
}
async function getAdvance(req, res) {
  const data = await service.tripAdvance(req.user, req.params.id);
  return success(res, { message: "Advance fetched", data });
}
async function requestAdvance(req, res) {
  const advance = await service.requestAdvance(req.user, req.params.id, req.body);
  return success(res, { message: "Advance requested", data: { advance }, status: 201 });
}
async function cash(req, res) {
  const data = await service.cashSummary(req.user);
  return success(res, { message: "Cash summary", data });
}
async function documents(req, res) {
  const data = await service.listDocuments(req.user, req.params.id);
  return success(res, { message: "Documents fetched", data });
}
async function kpi(req, res) {
  const data = await service.kpi(req.user);
  return success(res, { message: "Captain KPI", data });
}
async function sync(req, res) {
  const data = await service.sync(req.user, req.body.items, req);
  return success(res, { message: "Sync complete", data });
}
async function uploadFile(req, res) {
  if (!req.file) throw ApiError.validation({ file: "File is required" });
  return success(res, { message: "File uploaded", data: { url: fileUrl(req, req.file), name: req.file.originalname }, status: 201 });
}

const router = express.Router();
router.use(authenticate);
router.use(requirePermission("captain.trips"));
router.get("/dashboard", catchAsync(dashboard));
router.get("/kpi", catchAsync(kpi));
router.get("/cash", catchAsync(cash));
router.get("/tickets", catchAsync(tickets));
router.post("/tickets", validate(ticketSchema), catchAsync(createTicket));
router.get("/trips", catchAsync(trips));
router.post("/sync", validate(syncSchema), catchAsync(sync));
router.post("/uploads", upload.single("file"), catchAsync(uploadFile));
router.get("/trips/:id", catchAsync(trip));
router.get("/trips/:id/workflow", catchAsync(workflow));
router.post("/trips/:id/status", validate(statusSchema), catchAsync(status));
router.post("/trips/:id/attendance", validate(attendanceSchema), catchAsync(attendance));
router.post("/trips/:id/attendance/bulk", validate(bulkAttendanceSchema), catchAsync(attendanceBulk));
router.post("/trips/:id/attendance/otp", validate(otpSchema), catchAsync(attendanceOtp));
router.get("/trips/:id/passengers/:passengerId/qr", validate(qrQuerySchema), catchAsync(passengerQr));
router.get("/trips/:id/timeline", catchAsync(timeline));
router.get("/trips/:id/passengers", catchAsync(manifest));
router.post("/trips/:id/passengers/contacted", validate(contactedSchema), catchAsync(contacted));
router.post("/trips/:id/prep/:itemId", validate(prepSchema), catchAsync(prep));
router.post("/trips/:id/location", validate(locationSchema), catchAsync(location));
router.get("/trips/:id/collections", catchAsync(collections));
router.get("/trips/:id/bookings/:bookingId/upi-qr", validate(qrSchema), catchAsync(paymentQr));
router.post("/trips/:id/bookings/:bookingId/payments", validate(collectSchema), catchAsync(collect));
router.post("/trips/:id/bookings/:bookingId/charges", validate(chargeSchema), catchAsync(charge));
router.post("/trips/:id/checklist/:itemId/arrive", validate(arriveSchema), catchAsync(arrive));
router.post("/trips/:id/checklist/:itemId/activity", validate(activitySchema), catchAsync(activity));
router.post("/trips/:id/checklist/:itemId/verify", validate(checklistSchema), catchAsync(checklist));
router.post("/trips/:id/checklist/:itemId/skip", validate(skipSchema), catchAsync(skipChecklist));
router.post("/trips/:id/checklist/:itemId/depart", validate(departSchema), catchAsync(departChecklist));
router.post("/trips/:id/expenses", validate(expenseSchema), catchAsync(expense));
router.post("/trips/:id/emergencies", validate(emergencySchema), catchAsync(emergency));
router.get("/trips/:id/advance", catchAsync(getAdvance));
router.post("/trips/:id/advance/request", validate(advanceSchema), catchAsync(requestAdvance));
router.get("/trips/:id/documents", catchAsync(documents));

module.exports = router;
