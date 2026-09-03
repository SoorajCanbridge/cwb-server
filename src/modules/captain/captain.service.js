const crypto = require("crypto");
const mongoose = require("mongoose");
const Booking = require("../../models/Booking");
const Trip = require("../../models/Trip");
const Expense = require("../../models/Expense");
const SyncEvent = require("../../models/SyncEvent");
const Ticket = require("../../models/Ticket");
const Invoice = require("../../models/Invoice");
const Rating = require("../../models/Rating");
const Notification = require("../../models/Notification");
const TripAdvance = require("../../models/TripAdvance");
const TripDocument = require("../../models/TripDocument");
const ApiError = require("../../utils/ApiError");
const env = require("../../config/env");
const { hashToken } = require("../../utils/hash");
const { haversineMeters, verificationStatus } = require("../../utils/geo");
const { serializeTrip, serializeExpense, serializeTicket, serializeAdvance, serializeTripDocument } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const { nextCode } = require("../../utils/codes");
const expenseService = require("../expenses/expense.service");
const ticketService = require("../tickets/ticket.service");
const bookingService = require("../bookings/booking.service");
const settingsService = require("../settings/settings.service");
const tripEvents = require("../tripEvents/tripEvent.service");
const realtime = require("../../realtime");
const { notify } = require("../notifications/dispatcher");
const { whatsappDeepLink } = require("../notifications/providers");
const TripLocation = require("../../models/TripLocation");
const Employee = require("../../models/Employee");
const workflow = require("./captain.workflow");

const CAPTAIN_TRANSITIONS = {
  scheduled: ["ready", "emergency"],
  assigned: ["ready", "emergency"],
  ready: ["started", "emergency"],
  started: ["in_progress", "emergency"],
  in_progress: ["completed", "emergency"],
  emergency: ["ready", "started", "in_progress", "completed"],
};

const FIELD_EXPENSE_CATEGORIES = [
  "fuel",
  "food",
  "parking",
  "toll",
  "accommodation",
  "entry_fee",
  "activity",
  "maintenance",
  "emergency",
  "miscellaneous",
];

function isAssigned(trip, userId) {
  const id = String(userId);
  return String(trip.captainId?._id || trip.captainId || "") === id || String(trip.driverId?._id || trip.driverId || "") === id;
}

function todayWindow(now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return { start, end, now };
}

async function assignedTrips(user, query = {}) {
  const filter = notDeleted({
    $or: [{ captainId: user._id }, { driverId: user._id }],
  });
  if (query.status) filter.status = query.status;
  const trips = await Trip.find(filter)
    .populate(["destinationId", "packageId", "captainId", "driverId", "vehicleId"])
    .sort({ startAt: 1 })
    .lean();
  const counts = await passengerCounts(trips.map((trip) => trip._id));
  return trips.map((trip) => ({ ...serializeTrip(trip), passengerCount: counts.get(String(trip._id)) || 0 }));
}

async function passengerCounts(tripIds) {
  const counts = new Map();
  if (!tripIds.length) return counts;
  const rows = await Booking.aggregate([
    { $match: { tripId: { $in: tripIds }, deletedAt: null, status: { $nin: ["cancelled", "enquiry"] } } },
    { $project: { tripId: 1, count: { $size: { $ifNull: ["$passengers", []] } } } },
    { $group: { _id: "$tripId", count: { $sum: "$count" } } },
  ]);
  rows.forEach((row) => counts.set(String(row._id), row.count));
  return counts;
}

async function requireAssignedTrip(user, tripId) {
  const trip = await Trip.findOne(notDeleted({ _id: tripId })).populate([
    "destinationId",
    "packageId",
    "captainId",
    "driverId",
    "vehicleId",
  ]);
  if (!trip) throw ApiError.notFound("Trip not found");
  if (!isAssigned(trip, user._id)) throw ApiError.forbidden("You are not assigned to this trip");
  return trip;
}

async function tripBookings(tripId) {
  return Booking.find(notDeleted({ tripId, status: { $nin: ["cancelled", "enquiry"] } }))
    .populate("customerId")
    .lean();
}

function mapPassenger(booking, passenger) {
  return {
    id: String(passenger._id || passenger.id),
    bookingId: String(booking._id),
    bookingCode: booking.code,
    name: passenger.name,
    age: passenger.age,
    gender: passenger.gender,
    phone: passenger.phone,
    emergencyContact: passenger.emergencyContact,
    pickupLocation: passenger.pickupLocation || "",
    dropLocation: passenger.dropLocation || "",
    pickupStopId: passenger.pickupStopId ? String(passenger.pickupStopId) : "",
    dropStopId: passenger.dropStopId ? String(passenger.dropStopId) : "",
    contactedAt: passenger.contactedAt || null,
    specialRequirements: passenger.specialRequirements,
    attendanceStatus: passenger.attendanceStatus,
    attendanceAt: passenger.attendanceAt,
    attendanceMethod: passenger.attendanceMethod || "",
    attendanceDeviceInfo: passenger.attendanceDeviceInfo || "",
    boardingChecks: (passenger.boardingChecks || []).map(workflow.serializeBoarding),
    paymentStatus: booking.status,
    customerName: booking.customerId?.name || "",
    balancePaise: booking.balancePaise || 0,
  };
}

function bookingMoney(booking) {
  const pending = (booking.payments || []).filter((payment) => payment.status === "pending").reduce((sum, payment) => sum + payment.amountPaise, 0);
  return {
    bookingId: String(booking._id),
    code: booking.code,
    status: booking.status,
    customer: booking.customerId ? { id: String(booking.customerId._id || booking.customerId), name: booking.customerId.name || "", phone: booking.customerId.phone || "" } : null,
    passengerCount: booking.passengerCount,
    passengers: (booking.passengers || []).map((passenger) => ({ id: String(passenger._id), name: passenger.name })),
    totalPaise: booking.totalPaise || 0,
    paidPaise: booking.paidPaise || 0,
    balancePaise: booking.balancePaise || 0,
    pendingPaise: pending,
    chargesPaise: booking.chargesPaise || 0,
    charges: (booking.charges || []).map((charge) => ({ id: String(charge._id), label: charge.label, amountPaise: charge.amountPaise, reason: charge.reason || "", status: charge.status || "active", addedAt: charge.addedAt })),
    payments: (booking.payments || []).map((payment) => ({
      id: String(payment._id),
      code: payment.code,
      amountPaise: payment.amountPaise,
      method: payment.method,
      status: payment.status,
      source: payment.source || "office",
      reference: payment.reference || "",
      paidAt: payment.paidAt,
    })),
  };
}

function flattenPassengers(bookings) {
  const passengers = [];
  bookings.forEach((booking) => {
    (booking.passengers || []).forEach((passenger) => {
      passengers.push(mapPassenger(booking, passenger));
    });
  });
  return passengers;
}

function prepState(trip, settings) {
  const now = Date.now();
  const opensAt = trip.prepOpensAt ? new Date(trip.prepOpensAt).getTime() : new Date(trip.startAt).getTime() - (settings?.prepWindowHours ?? 24) * 3600000;
  const items = trip.prepChecklist || [];
  const required = items.filter((item) => item.required !== false);
  const done = required.filter((item) => item.done);
  return {
    opensAt: new Date(opensAt),
    open: now >= opensAt,
    minutesUntilOpen: Math.max(0, Math.round((opensAt - now) / 60000)),
    total: required.length,
    done: done.length,
    complete: required.length === 0 || done.length === required.length,
    completedAt: trip.prepCompletedAt || null,
  };
}

async function tripDetail(user, tripId) {
  const trip = await requireAssignedTrip(user, tripId);
  const bookings = await tripBookings(trip._id);
  const passengers = flattenPassengers(bookings);
  const [expenses, settings] = await Promise.all([Expense.find(notDeleted({ tripId })).sort({ createdAt: -1 }).lean(), settingsService.publicInfo()]);
  const cash = await tripAdvance(user, tripId).catch(() => ({ summary: { paidPaise: 0, spentPaise: 0, remainingPaise: 0 } }));
  const collected = await collectedByCaptain(trip._id, user._id);
  const plain = trip.toObject();
  const collections = bookings.map(bookingMoney);
  return {
    trip: serializeTrip(plain),
    passengers,
    expenses: expenses.map(serializeExpense),
    workflow: workflow.buildWorkflow(plain, passengers),
    pickupPlan: workflow.pickupPlan(plain, passengers),
    prep: prepState(plain, settings),
    cash: { ...cash.summary, ...collected },
    collections: {
      items: collections,
      totalPaise: collections.reduce((sum, row) => sum + row.totalPaise, 0),
      paidPaise: collections.reduce((sum, row) => sum + row.paidPaise, 0),
      balancePaise: collections.reduce((sum, row) => sum + row.balancePaise, 0),
      pendingPaise: collections.reduce((sum, row) => sum + row.pendingPaise, 0),
    },
    company: { upiId: settings.upiId, upiPayeeName: settings.upiPayeeName, phone: settings.phone, name: settings.name, locationPingSeconds: settings.locationPingSeconds },
  };
}

async function collectedByCaptain(tripId, captainId) {
  const bookings = await Booking.find(notDeleted({ tripId })).select("payments").lean();
  let cashCollectedPaise = 0;
  let upiCollectedPaise = 0;
  let pendingClaimsPaise = 0;
  bookings.forEach((booking) => {
    (booking.payments || []).forEach((payment) => {
      if (String(payment.collectedBy || "") !== String(captainId)) return;
      if (payment.status === "succeeded" && payment.method === "cash") cashCollectedPaise += payment.amountPaise;
      else if (payment.status === "succeeded") upiCollectedPaise += payment.amountPaise;
      else if (payment.status === "pending") pendingClaimsPaise += payment.amountPaise;
    });
  });
  return { cashCollectedPaise, upiCollectedPaise, pendingClaimsPaise };
}

async function tripWorkflow(user, tripId) {
  const data = await tripDetail(user, tripId);
  return data.workflow;
}

async function findPassengerOnTrip(tripId, bookingId, passengerId) {
  const booking = await Booking.findOne(notDeleted({ _id: bookingId, tripId }));
  if (!booking) throw ApiError.notFound("Booking not found on this trip");
  const passenger = booking.passengers.id(passengerId);
  if (!passenger) throw ApiError.notFound("Passenger not found");
  return { booking, passenger };
}

function signQrToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", env.COOKIE_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function readQrToken(token) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) throw ApiError.badRequest("Invalid QR token");
  const expected = crypto.createHmac("sha256", env.COOKIE_SECRET).update(body).digest("base64url");
  if (expected !== sig) throw ApiError.badRequest("Invalid QR token");
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw ApiError.badRequest("Invalid QR token");
  }
}

async function passengerQr(user, tripId, passengerId, bookingId) {
  await requireAssignedTrip(user, tripId);
  await findPassengerOnTrip(tripId, bookingId, passengerId);
  const exp = Date.now() + 72 * 60 * 60 * 1000;
  return {
    token: signQrToken({ tripId: String(tripId), bookingId: String(bookingId), passengerId: String(passengerId), exp }),
    expiresAt: new Date(exp),
  };
}

async function issueAttendanceOtp(user, tripId, payload) {
  await requireAssignedTrip(user, tripId);
  const { booking, passenger } = await findPassengerOnTrip(tripId, payload.bookingId, payload.passengerId);
  const otp = String(crypto.randomInt(100000, 1000000));
  passenger.attendanceOtpHash = hashToken(otp);
  passenger.attendanceOtpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await booking.save();
  return { otp, expiresAt: passenger.attendanceOtpExpiresAt, passengerId: String(passenger._id) };
}

async function markAttendance(user, tripId, payload) {
  const trip = await requireAssignedTrip(user, tripId);
  let bookingId = payload.bookingId;
  let passengerId = payload.passengerId;
  const method = payload.method || "manual";
  if (method !== "qr" && (!payload.bookingId || !payload.passengerId)) {
    throw ApiError.badRequest("bookingId and passengerId are required");
  }

  if (method === "qr") {
    const decoded = readQrToken(payload.qrToken);
    if (decoded.exp && decoded.exp < Date.now()) throw ApiError.badRequest("QR token expired");
    if (String(decoded.tripId) !== String(trip._id)) throw ApiError.badRequest("QR token is for another trip");
    bookingId = decoded.bookingId;
    passengerId = decoded.passengerId;
  }

  const { booking, passenger } = await findPassengerOnTrip(trip._id, bookingId, passengerId);

  if (method === "otp") {
    if (!payload.otp || hashToken(String(payload.otp)) !== passenger.attendanceOtpHash) {
      throw ApiError.badRequest("Invalid attendance OTP");
    }
    if (!passenger.attendanceOtpExpiresAt || passenger.attendanceOtpExpiresAt.getTime() < Date.now()) {
      throw ApiError.badRequest("Attendance OTP expired");
    }
    passenger.attendanceOtpHash = "";
    passenger.attendanceOtpExpiresAt = null;
  }

  const checklistItemId = payload.checklistItemId;
  const phase = payload.phase || (checklistItemId ? workflow.boardingPhase(trip.checklist.id(checklistItemId) || { kind: "destination" }) : "pickup");
  if (phase === "pickup" || !checklistItemId) {
    passenger.attendanceStatus = payload.status;
    passenger.attendanceAt = new Date();
    passenger.attendanceMethod = method;
    passenger.attendanceBy = user._id;
    passenger.attendanceDeviceInfo = payload.deviceInfo || "";
    if (payload.lat != null) passenger.attendanceLat = payload.lat;
    if (payload.lng != null) passenger.attendanceLng = payload.lng;
  }
  if (checklistItemId) {
    const item = trip.checklist.id(checklistItemId);
    if (!item) throw ApiError.notFound("Checklist item not found");
    const existing = (passenger.boardingChecks || []).find(
      (check) => String(check.checklistItemId) === String(checklistItemId) && check.phase === phase
    );
    const entry = {
      checklistItemId,
      phase,
      status: payload.status === "cancelled" ? "absent" : payload.status,
      at: new Date(),
      method,
      lat: payload.lat ?? null,
      lng: payload.lng ?? null,
      by: user._id,
      notes: payload.notes || "",
    };
    if (existing) Object.assign(existing, entry);
    else passenger.boardingChecks.push(entry);
  }

  await booking.save();
  if (!payload.silent) {
    const stop = checklistItemId ? trip.checklist.id(checklistItemId) : null;
    await tripEvents.record(
      trip._id,
      {
        type: "rollcall.marked",
        title: `${passenger.name}: ${payload.status}`,
        body: `${phase} roll call${stop ? ` at ${stop.label}` : ""} via ${method}`,
        checklistItemId: checklistItemId || null,
        bookingId: booking._id,
        passengerId: passenger._id,
        lat: payload.lat ?? null,
        lng: payload.lng ?? null,
        severity: payload.status === "absent" ? "warning" : "info",
        payload: { status: payload.status, phase, method },
      },
      user
    );
    await rollcallCompleteEvent(user, trip, checklistItemId, phase);
  }
  return {
    passengerId: String(passenger._id),
    attendanceStatus: passenger.attendanceStatus,
    method,
    phase,
    checklistItemId: checklistItemId ? String(checklistItemId) : "",
  };
}

async function rollcallCompleteEvent(user, trip, checklistItemId, phase) {
  if (!checklistItemId) return;
  const passengers = flattenPassengers(await tripBookings(trip._id));
  const items = workflow.sortedChecklist(trip.toObject ? trip.toObject() : trip).map(workflow.enrichItem);
  const item = items.find((entry) => String(entry.id) === String(checklistItemId));
  if (!item) return;
  const summary = workflow.boardingSummary(passengers, item, phase, items);
  if (summary.complete) {
    await tripEvents.record(
      trip._id,
      {
        type: "rollcall.complete",
        title: `${phase === "pickup" ? "Pickup" : phase === "dropoff" ? "Drop-off" : "Pre-departure"} roll call complete`,
        body: `${item.label}: ${summary.present}/${summary.expected} on board${summary.expected - summary.present ? `, ${summary.expected - summary.present} absent` : ""}`,
        checklistItemId,
        payload: { phase, present: summary.present, expected: summary.expected },
      },
      user
    );
  }
}

async function markAttendanceBulk(user, tripId, payload) {
  const results = [];
  for (const row of payload.passengers || []) {
    results.push(
      await markAttendance(user, tripId, {
        ...row,
        checklistItemId: payload.checklistItemId,
        phase: payload.phase,
        method: row.method || payload.method || "manual",
        lat: payload.lat,
        lng: payload.lng,
        silent: true,
      })
    );
  }
  const trip = await requireAssignedTrip(user, tripId);
  const stop = payload.checklistItemId ? trip.checklist.id(payload.checklistItemId) : null;
  const counts = results.reduce((acc, row) => ({ ...acc, [row.attendanceStatus || "marked"]: (acc[row.attendanceStatus || "marked"] || 0) + 1 }), {});
  await tripEvents.record(
    trip._id,
    {
      type: "rollcall.marked",
      title: `Roll call: ${results.length} passenger(s) marked`,
      body: `${stop ? `${stop.label} · ` : ""}${Object.entries(counts).map(([status, count]) => `${count} ${status}`).join(", ")}`,
      checklistItemId: payload.checklistItemId || null,
      lat: payload.lat ?? null,
      lng: payload.lng ?? null,
      payload: { phase: payload.phase, counts },
    },
    user
  );
  await rollcallCompleteEvent(user, trip, payload.checklistItemId, payload.phase || (stop ? workflow.boardingPhase(stop) : "pickup"));
  return { items: results };
}

function stopSnapshot(trip, item) {
  return serializeTrip(trip.toObject()).checklist.find((entry) => entry.id === String(item._id));
}

function attachmentsFrom(payload) {
  const urls = [...(payload.photos || []), payload.imageUrl].filter(Boolean);
  return [...new Set(urls)].map((url) => ({ url, kind: "photo" }));
}

/** Captain has reached the stop: GPS check + timestamp, without completing the stop yet. */
async function arriveChecklist(user, tripId, itemId, payload) {
  const trip = await requireAssignedTrip(user, tripId);
  const item = trip.checklist.id(itemId);
  if (!item) throw ApiError.notFound("Checklist item not found");
  const distance = haversineMeters({ lat: item.expectedLat, lng: item.expectedLng }, { lat: payload.lat, lng: payload.lng });
  item.arrivedAt = payload.arrivedAt ? new Date(payload.arrivedAt) : new Date();
  item.lat = payload.lat;
  item.lng = payload.lng;
  item.gpsAccuracy = payload.accuracy ?? null;
  item.distanceMeters = distance;
  item.verificationStatus = verificationStatus(distance, item.radiusMeters || 250, payload.accuracy);
  if (payload.imageUrl) item.imageUrl = payload.imageUrl;
  if (payload.notes) item.notes = payload.notes;
  if (trip.status === "started") trip.status = "in_progress";
  await trip.save();
  await tripEvents.record(
    trip._id,
    {
      type: "stop.arrived",
      title: `Reached ${item.label}`,
      body: item.verificationStatus === "outside_radius" ? `Verified ${Math.round(distance || 0)} m from the expected location` : `${Math.round(distance || 0)} m from expected point`,
      checklistItemId: item._id,
      lat: payload.lat,
      lng: payload.lng,
      accuracy: payload.accuracy ?? null,
      severity: item.verificationStatus === "outside_radius" ? "warning" : "info",
      attachments: attachmentsFrom(payload),
      payload: { verificationStatus: item.verificationStatus, distanceMeters: distance },
    },
    user
  );
  if (item.verificationStatus === "outside_radius") {
    await notify("trip.alert", { trip, kind: "outside_radius", message: `${item.label} reached ${Math.round(distance || 0)} m away from the expected location.` });
  }
  return stopSnapshot(trip, item);
}

/**
 * Structured activity log at a stop: what happened (meal/activity/stay), vendor, bill, photos, headcount.
 * Optionally creates the linked expense in one go.
 */
async function logActivity(user, tripId, itemId, payload, req) {
  const trip = await requireAssignedTrip(user, tripId);
  const item = trip.checklist.id(itemId);
  if (!item) throw ApiError.notFound("Checklist item not found");
  if (!item.arrivedAt) item.arrivedAt = new Date();
  if (payload.notes) item.notes = item.notes ? `${item.notes}\n${payload.notes}` : payload.notes;
  if (payload.imageUrl && !item.imageUrl) item.imageUrl = payload.imageUrl;
  if (payload.photos?.length && !item.imageUrl) item.imageUrl = payload.photos[0];
  let expense = null;
  if (payload.createExpense && payload.billAmountPaise > 0) {
    expense = await expenseService.create(
      {
        tripId,
        kind: "trip",
        status: "submitted",
        submittedBy: user._id,
        checklistItemId: item._id,
        category: payload.expenseCategory || (workflow.checklistKind(item) === "food" ? "food" : workflow.checklistKind(item) === "stay" ? "accommodation" : "activity"),
        amountPaise: payload.billAmountPaise,
        description: payload.title || `${item.label}${payload.vendor?.name ? ` · ${payload.vendor.name}` : ""}`,
        paymentMethod: payload.paymentMethod || "cash",
        vendor: payload.vendor?.name || "",
        receiptUrl: payload.receiptUrl || payload.photos?.[0] || payload.imageUrl || "",
        lat: payload.lat,
        lng: payload.lng,
        date: new Date(),
      },
      user,
      req
    );
  }
  await trip.save();
  const kind = workflow.checklistKind(item);
  const event = await tripEvents.record(
    trip._id,
    {
      type: "stop.activity",
      title: payload.title || `${kind === "food" ? "Meal" : kind === "stay" ? "Stay" : "Activity"} at ${item.label}`,
      body: [
        payload.vendor?.name ? `Vendor: ${payload.vendor.name}${payload.vendor.phone ? ` (${payload.vendor.phone})` : ""}` : "",
        payload.billAmountPaise ? `Bill: ₹${(payload.billAmountPaise / 100).toLocaleString("en-IN")}` : "",
        payload.headcount != null ? `Headcount: ${payload.headcount}` : "",
        payload.notes || "",
      ]
        .filter(Boolean)
        .join(" · "),
      checklistItemId: item._id,
      expenseId: expense?.id || null,
      lat: payload.lat ?? null,
      lng: payload.lng ?? null,
      attachments: [...attachmentsFrom(payload), ...(payload.receiptUrl ? [{ url: payload.receiptUrl, kind: "receipt" }] : [])],
      payload: { vendor: payload.vendor || null, billAmountPaise: payload.billAmountPaise || 0, headcount: payload.headcount ?? null, kind },
    },
    user
  );
  return { item: stopSnapshot(trip, item), expense, event };
}

async function verifyChecklist(user, tripId, itemId, payload) {
  const trip = await requireAssignedTrip(user, tripId);
  const item = trip.checklist.id(itemId);
  if (!item) throw ApiError.notFound("Checklist item not found");
  const enriched = workflow.enrichItem(item);
  if (enriched.requiresBoarding && (enriched.boardingPhase === "pickup" || enriched.boardingPhase === "dropoff")) {
    const passengers = flattenPassengers(await tripBookings(trip._id));
    const items = workflow.sortedChecklist(trip.toObject()).map(workflow.enrichItem);
    const boarding = workflow.boardingSummary(passengers, item, enriched.boardingPhase, items);
    if (!boarding.complete) {
      throw ApiError.conflict(enriched.boardingPhase === "pickup" ? "Pickup roll call is incomplete" : "Drop-off roll call is incomplete");
    }
  }
  const expected = { lat: item.expectedLat, lng: item.expectedLng };
  const actual = { lat: payload.lat, lng: payload.lng };
  const distance = haversineMeters(expected, actual);
  item.status = "completed";
  item.lat = payload.lat;
  item.lng = payload.lng;
  item.gpsAccuracy = payload.accuracy ?? null;
  item.distanceMeters = distance;
  item.imageUrl = payload.imageUrl || payload.photos?.[0] || item.imageUrl;
  item.notes = payload.notes || item.notes || "";
  item.verifiedAt = new Date();
  item.verifiedBy = user._id;
  item.verificationStatus = verificationStatus(distance, item.radiusMeters || 250, payload.accuracy);
  if (!item.arrivedAt) item.arrivedAt = new Date();
  if (trip.status === "started") trip.status = "in_progress";
  await trip.save();
  await tripEvents.record(
    trip._id,
    {
      type: "stop.verified",
      title: `${enriched.kind === "pickup" ? "Pickup done" : enriched.kind === "dropoff" ? "Drop-off done" : "Completed"}: ${item.label}`,
      body: item.verificationStatus === "outside_radius" ? `Verified ${Math.round(distance || 0)} m from expected location` : payload.notes || "",
      checklistItemId: item._id,
      lat: payload.lat,
      lng: payload.lng,
      accuracy: payload.accuracy ?? null,
      severity: item.verificationStatus === "outside_radius" ? "warning" : "info",
      attachments: attachmentsFrom(payload),
      payload: { verificationStatus: item.verificationStatus, distanceMeters: distance, kind: enriched.kind },
    },
    user
  );
  if (item.verificationStatus === "outside_radius") {
    await notify("trip.alert", { trip, kind: "outside_radius", message: `${item.label} verified ${Math.round(distance || 0)} m away from the expected location.` });
  }
  return stopSnapshot(trip, item);
}

async function skipChecklist(user, tripId, itemId, payload = {}) {
  const trip = await requireAssignedTrip(user, tripId);
  const item = trip.checklist.id(itemId);
  if (!item) throw ApiError.notFound("Checklist item not found");
  const kind = workflow.checklistKind(item);
  if (kind === "pickup" || kind === "dropoff") throw ApiError.conflict("Pickup and drop-off stops cannot be skipped");
  item.status = "skipped";
  item.notes = payload.notes || item.notes || "";
  item.verifiedAt = new Date();
  item.verifiedBy = user._id;
  await trip.save();
  await tripEvents.record(trip._id, { type: "stop.skipped", title: `Skipped ${item.label}`, body: payload.notes || "", checklistItemId: item._id, severity: "warning" }, user);
  return stopSnapshot(trip, item);
}

async function departChecklist(user, tripId, itemId, payload = {}) {
  const trip = await requireAssignedTrip(user, tripId);
  const item = trip.checklist.id(itemId);
  if (!item) throw ApiError.notFound("Checklist item not found");
  const enriched = workflow.enrichItem(item);
  if (enriched.requiresBoarding && !payload.force) {
    const passengers = flattenPassengers(await tripBookings(trip._id));
    const items = workflow.sortedChecklist(trip.toObject()).map(workflow.enrichItem);
    const boarding = workflow.boardingSummary(passengers, item, enriched.boardingPhase, items);
    if (!boarding.complete) {
      throw ApiError.conflict(`Pre-departure roll call incomplete: ${boarding.missing.length} passenger(s) not accounted for`, { missing: boarding.missing });
    }
  }
  const departedAt = payload.departedAt ? new Date(payload.departedAt) : new Date();
  item.departedAt = departedAt;
  if (!item.arrivedAt) item.arrivedAt = item.verifiedAt || departedAt;
  item.timeSpentMinutes = Math.max(0, Math.round((item.departedAt - item.arrivedAt) / 60000));
  if (payload.notes) item.notes = payload.notes;
  await trip.save();
  await tripEvents.record(
    trip._id,
    {
      type: "stop.departed",
      title: `Departed ${item.label}`,
      body: `Time at stop: ${item.timeSpentMinutes} min${payload.notes ? ` · ${payload.notes}` : ""}`,
      checklistItemId: item._id,
      lat: payload.lat ?? null,
      lng: payload.lng ?? null,
      payload: { timeSpentMinutes: item.timeSpentMinutes, forced: Boolean(payload.force) },
    },
    user
  );
  return stopSnapshot(trip, item);
}

async function addExpense(user, tripId, payload, req) {
  const trip = await requireAssignedTrip(user, tripId);
  if (payload.category && !FIELD_EXPENSE_CATEGORIES.includes(payload.category)) {
    throw ApiError.validation({ category: "Invalid field expense category" });
  }
  const expense = await expenseService.create(
    { ...payload, tripId, kind: "trip", status: "submitted", submittedBy: user._id, checklistItemId: payload.checklistItemId || null },
    user,
    req
  );
  const stop = payload.checklistItemId ? trip.checklist.id(payload.checklistItemId) : null;
  await tripEvents.record(
    trip._id,
    {
      type: "stop.expense",
      title: `Expense ₹${(payload.amountPaise / 100).toLocaleString("en-IN")} · ${payload.category}`,
      body: `${payload.description || ""}${stop ? ` @ ${stop.label}` : ""}`,
      checklistItemId: payload.checklistItemId || null,
      expenseId: expense.id,
      lat: payload.lat ?? null,
      lng: payload.lng ?? null,
      attachments: payload.receiptUrl ? [{ url: payload.receiptUrl, kind: "receipt" }] : [],
      payload: { category: payload.category, amountPaise: payload.amountPaise, paymentMethod: payload.paymentMethod },
    },
    user
  );
  return expense;
}

async function setCaptainStatus(user, tripId, status, options = {}) {
  const trip = await requireAssignedTrip(user, tripId);
  const allowed = CAPTAIN_TRANSITIONS[trip.status] || [];
  if (!allowed.includes(status)) {
    throw ApiError.conflict(`Cannot change trip from ${trip.status} to ${status}`);
  }
  if (trip.status === "emergency" && status !== "completed") {
    // Leaving emergency returns to the stage the trip was in before, unless explicitly completing.
    const previous = trip.statusBeforeEmergency || "in_progress";
    if (status !== previous && !["ready", "started", "in_progress"].includes(status)) {
      throw ApiError.conflict(`Trip can only resume to ${previous}`);
    }
  }
  if (status === "ready") {
    const settings = await settingsService.raw();
    const prep = prepState(trip.toObject(), settings);
    if (!prep.open && !options.overridePrep) {
      throw ApiError.conflict(`Preparation opens ${prep.opensAt.toLocaleString("en-IN")} (${Math.ceil(prep.minutesUntilOpen / 60)} h from now)`);
    }
    if (!prep.complete && !options.overridePrep) {
      throw ApiError.conflict(`Complete the preparation checklist first (${prep.done}/${prep.total} done)`);
    }
  }
  if (status === "started") {
    const passengers = flattenPassengers(await tripBookings(trip._id));
    if (!passengers.length) throw ApiError.conflict("No confirmed passengers on this trip");
  }
  if (status === "in_progress" || status === "completed") {
    const passengers = flattenPassengers(await tripBookings(trip._id));
    if (status === "in_progress") workflow.assertPickupComplete(trip.toObject(), passengers);
    if (status === "completed") workflow.assertDropoffComplete(trip.toObject(), passengers);
  }
  const previous = trip.status;
  trip.status = status;
  if (status === "emergency") trip.statusBeforeEmergency = previous;
  else trip.statusBeforeEmergency = "";
  if (status === "started" && !trip.startedAt) trip.startedAt = new Date();
  if (status === "completed") trip.completedAt = new Date();
  await trip.save();
  const eventType = { ready: "trip.ready", started: "trip.started", in_progress: "trip.in_progress", completed: "trip.completed", emergency: "trip.emergency" }[status] || "note";
  await tripEvents.record(
    trip._id,
    {
      type: previous === "emergency" && status !== "completed" ? "trip.emergency_cleared" : eventType,
      title: previous === "emergency" && status !== "completed" ? `Emergency cleared, resuming (${status.replace("_", " ")})` : `Trip ${status.replace("_", " ")}`,
      body: options.note || "",
      lat: options.lat ?? null,
      lng: options.lng ?? null,
      severity: status === "emergency" ? "critical" : "info",
      payload: { previous, status },
    },
    user
  );
  if (status === "completed") {
    await computeSettlement(trip, user);
    await notify("trip.completed", { trip });
  } else {
    await notify("trip.status", { trip, status, actor: user });
  }
  return serializeTrip(trip.toObject());
}

async function computeSettlement(trip, user) {
  const [advances, expenses, collected] = await Promise.all([
    TripAdvance.find(notDeleted({ tripId: trip._id, status: { $ne: "rejected" } })).lean(),
    Expense.aggregate([{ $match: { tripId: trip._id, deletedAt: null, status: { $in: ["submitted", "reviewed", "approved"] } } }, { $group: { _id: null, total: { $sum: "$amountPaise" } } }]),
    collectedByCaptain(trip._id, trip.captainId?._id || trip.captainId || user._id),
  ]);
  const advancePaidPaise = advances.reduce((sum, item) => sum + (item.paidPaise || 0), 0);
  const expensePaise = expenses[0]?.total || 0;
  trip.settlement = {
    ...(trip.settlement?.toObject ? trip.settlement.toObject() : trip.settlement || {}),
    status: trip.settlement?.status || "pending",
    advancePaidPaise,
    expensePaise,
    cashCollectedPaise: collected.cashCollectedPaise,
    upiCollectedPaise: collected.upiCollectedPaise,
    pendingClaimsPaise: collected.pendingClaimsPaise,
    // Cash the captain must hand over: advance received + cash collected - expenses paid from pocket
    netCashPaise: advancePaidPaise + collected.cashCollectedPaise - expensePaise,
  };
  await trip.save();
  return trip.settlement;
}

async function addEmergency(user, tripId, payload, req) {
  const trip = await requireAssignedTrip(user, tripId);
  const ticket = await ticketService.create(
    {
      ...payload,
      tripId,
      kind: payload.kind || "emergency",
      title: payload.title || "Emergency",
      priority: payload.priority || "critical",
    },
    user,
    req
  );
  const priority = payload.priority || (payload.kind === "support" ? "normal" : "critical");
  const isEmergency = (payload.kind || "emergency") === "emergency";
  if (isEmergency && priority === "critical" && trip.status !== "completed" && trip.status !== "cancelled") {
    if (trip.status !== "emergency") trip.statusBeforeEmergency = trip.status;
    trip.status = "emergency";
    await trip.save();
  }
  await tripEvents.record(
    trip._id,
    {
      type: isEmergency ? "emergency" : "ticket",
      title: isEmergency ? `EMERGENCY: ${payload.title || payload.category || "reported"}` : `Support: ${payload.title || payload.category || "ticket"}`,
      body: payload.description || "",
      ticketId: ticket.id,
      lat: payload.lat ?? null,
      lng: payload.lng ?? null,
      severity: isEmergency ? "critical" : "info",
      attachments: payload.imageUrl ? [{ url: payload.imageUrl, kind: "photo" }] : [],
      payload: { category: payload.category, priority, passengerName: payload.passengerName || "" },
    },
    user
  );
  if (isEmergency) await notify("trip.emergency", { trip, ticket: { _id: ticket.id, title: ticket.title, description: ticket.description }, actor: user });
  return ticket;
}

// ---------- Preparation ----------

async function prepItem(user, tripId, itemId, payload = {}) {
  const trip = await requireAssignedTrip(user, tripId);
  const item = trip.prepChecklist.id(itemId);
  if (!item) throw ApiError.notFound("Preparation item not found");
  item.done = payload.done !== false;
  item.doneAt = item.done ? new Date() : null;
  item.doneBy = item.done ? user._id : null;
  if (payload.notes !== undefined) item.notes = payload.notes;
  if (payload.imageUrl !== undefined) item.imageUrl = payload.imageUrl;
  const settings = await settingsService.raw();
  const state = prepState(trip.toObject(), settings);
  const nowComplete = trip.prepChecklist.filter((entry) => entry.required !== false).every((entry) => entry.done);
  if (nowComplete && !trip.prepCompletedAt) trip.prepCompletedAt = new Date();
  if (!nowComplete) trip.prepCompletedAt = null;
  await trip.save();
  await tripEvents.record(
    trip._id,
    { type: nowComplete && item.done ? "prep.complete" : "prep.item", title: nowComplete && item.done ? "Preparation checklist complete" : `${item.done ? "Done" : "Reopened"}: ${item.label}`, body: payload.notes || "", attachments: payload.imageUrl ? [{ url: payload.imageUrl, kind: "photo" }] : [] },
    user
  );
  return { prep: { ...state, ...prepState(trip.toObject(), settings) }, items: serializeTrip(trip.toObject()).prepChecklist };
}

// ---------- Passenger contact ----------

async function captainProfile(user) {
  const employee = await Employee.findOne(notDeleted({ userId: user._id })).select("phone").lean();
  return { name: user.name, phone: employee?.phone || "" };
}

async function passengerManifest(user, tripId) {
  const trip = await requireAssignedTrip(user, tripId);
  const bookings = await tripBookings(trip._id);
  const passengers = flattenPassengers(bookings);
  const plain = trip.toObject();
  const plan = workflow.pickupPlan(plain, passengers);
  const captain = await captainProfile(user);
  const company = await settingsService.publicInfo();
  const startAt = new Date(trip.startAt);
  const groups = plan
    .filter((stop) => stop.kind === "pickup")
    .map((stop) => ({
      ...stop,
      passengers: stop.passengers.map((row) => {
        const passenger = passengers.find((entry) => entry.id === row.id) || row;
        const message = `Hi ${passenger.name}, this is ${captain.name}, your captain for ${trip.name} (${company.name}). Pickup: ${stop.label}${stop.address ? `, ${stop.address}` : ""} at ${stop.plannedArrivalTime || trip.reportingTime || startAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} on ${startAt.toLocaleDateString("en-IN")}. Please be ready 10 min early. Call me at ${captain.phone || company.phone} for anything.`;
        return {
          ...passenger,
          whatsappLink: passenger.phone ? whatsappDeepLink(passenger.phone, message) : "",
          telLink: passenger.phone ? `tel:${passenger.phone}` : "",
          message,
        };
      }),
    }));
  const unassigned = passengers.filter((passenger) => !groups.some((group) => group.passengers.some((row) => row.id === passenger.id)));
  return {
    tripId: String(trip._id),
    pickupMode: trip.pickupMode || "single",
    groups,
    unassigned,
    contacted: passengers.filter((passenger) => passenger.contactedAt).length,
    total: passengers.length,
    captain,
  };
}

async function markContacted(user, tripId, payload) {
  const trip = await requireAssignedTrip(user, tripId);
  const { booking, passenger } = await findPassengerOnTrip(trip._id, payload.bookingId, payload.passengerId);
  passenger.contactedAt = new Date();
  passenger.contactedBy = user._id;
  await booking.save();
  await tripEvents.record(
    trip._id,
    { type: "passenger.contacted", title: `Contacted ${passenger.name}`, body: `${payload.channel || "call"}${payload.outcome ? ` · ${payload.outcome}` : ""}`, bookingId: booking._id, passengerId: passenger._id, payload: { channel: payload.channel || "call", outcome: payload.outcome || "" } },
    user
  );
  const prepEntry = trip.prepChecklist.find((item) => item.key === "passengers");
  if (prepEntry && !prepEntry.done) {
    const passengers = flattenPassengers(await tripBookings(trip._id));
    if (passengers.every((entry) => entry.contactedAt)) {
      prepEntry.done = true;
      prepEntry.doneAt = new Date();
      prepEntry.doneBy = user._id;
      await trip.save();
    }
  }
  return { passengerId: String(passenger._id), contactedAt: passenger.contactedAt };
}

// ---------- Live location ----------

async function pushLocations(user, tripId, payload) {
  const trip = await requireAssignedTrip(user, tripId);
  if (!["ready", "started", "in_progress", "emergency"].includes(trip.status)) {
    return { accepted: 0, tracking: false, status: trip.status };
  }
  const points = (payload.points || [])
    .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng))
    .map((point) => ({ tripId: trip._id, userId: user._id, lat: point.lat, lng: point.lng, accuracy: point.accuracy ?? null, speed: point.speed ?? null, heading: point.heading ?? null, at: point.at ? new Date(point.at) : new Date() }))
    .sort((a, b) => a.at - b.at);
  if (!points.length) return { accepted: 0, tracking: true };
  await TripLocation.insertMany(points, { ordered: false });
  const latest = points[points.length - 1];
  if (!trip.lastLocation?.at || latest.at >= new Date(trip.lastLocation.at)) {
    trip.lastLocation = { lat: latest.lat, lng: latest.lng, accuracy: latest.accuracy, speed: latest.speed, heading: latest.heading, at: latest.at };
    trip.trackingStaleNotifiedAt = null;
    await trip.save();
    realtime.emitTripLocation(trip._id, { ...trip.lastLocation.toObject(), status: trip.status });
  }
  return { accepted: points.length, tracking: true, lastLocation: trip.lastLocation };
}

// ---------- Collections (balance + extra charges) ----------

async function collections(user, tripId) {
  const trip = await requireAssignedTrip(user, tripId);
  const bookings = await tripBookings(trip._id);
  const rows = bookings.map(bookingMoney);
  const company = await settingsService.publicInfo();
  return {
    items: rows,
    totalPaise: rows.reduce((sum, row) => sum + row.totalPaise, 0),
    paidPaise: rows.reduce((sum, row) => sum + row.paidPaise, 0),
    balancePaise: rows.reduce((sum, row) => sum + row.balancePaise, 0),
    pendingPaise: rows.reduce((sum, row) => sum + row.pendingPaise, 0),
    collectedByMe: await collectedByCaptain(trip._id, user._id),
    upi: { upiId: company.upiId, payeeName: company.upiPayeeName },
  };
}

function upiIntent(company, amountPaise, note) {
  if (!company.upiId) return "";
  const params = new URLSearchParams({ pa: company.upiId, pn: company.upiPayeeName || company.name || "", am: (amountPaise / 100).toFixed(2), cu: "INR", tn: note || "" });
  return `upi://pay?${params.toString()}`;
}

async function collectPayment(user, tripId, bookingId, payload, req) {
  const trip = await requireAssignedTrip(user, tripId);
  const booking = await Booking.findOne(notDeleted({ _id: bookingId, tripId: trip._id }));
  if (!booking) throw ApiError.notFound("Booking not found on this trip");
  const method = payload.method || "cash";
  const isCash = method === "cash";
  const updated = await bookingService.addPayment(
    booking._id,
    {
      amountPaise: payload.amountPaise,
      stage: payload.stage || "final",
      method,
      reference: payload.reference || "",
      payerName: payload.payerName || "",
      screenshotUrl: payload.screenshotUrl || "",
      notes: payload.notes || `Collected by captain on ${trip.name}`,
      source: "captain",
      tripId: trip._id,
      // Cash is in hand; UPI/bank claims are verified by the office against the statement.
      status: isCash ? "succeeded" : "pending",
      override: Boolean(payload.override),
    },
    user,
    req
  );
  const payment = updated.payments[updated.payments.length - 1];
  await tripEvents.record(
    trip._id,
    {
      type: isCash ? "payment.collected" : "payment.claimed",
      title: `${isCash ? "Cash" : method.toUpperCase()} ₹${(payload.amountPaise / 100).toLocaleString("en-IN")} · ${booking.code}`,
      body: `${isCash ? "Collected" : "Reported, pending office verification"}${payload.reference ? ` · ref ${payload.reference}` : ""}. Balance now ₹${(updated.balancePaise / 100).toLocaleString("en-IN")}`,
      bookingId: booking._id,
      lat: payload.lat ?? null,
      lng: payload.lng ?? null,
      attachments: payload.screenshotUrl ? [{ url: payload.screenshotUrl, kind: "receipt" }] : [],
      payload: { amountPaise: payload.amountPaise, method, status: payment?.status },
    },
    user
  );
  return { booking: bookingMoney(await Booking.findById(booking._id).populate("customerId").lean()), payment };
}

async function addBookingCharge(user, tripId, bookingId, payload, req) {
  const trip = await requireAssignedTrip(user, tripId);
  const booking = await Booking.findOne(notDeleted({ _id: bookingId, tripId: trip._id }));
  if (!booking) throw ApiError.notFound("Booking not found on this trip");
  const { charge } = await bookingService.addCharge(booking._id, payload, user, req);
  await tripEvents.record(
    trip._id,
    {
      type: "charge.added",
      title: `Extra charge ₹${(payload.amountPaise / 100).toLocaleString("en-IN")} · ${booking.code}`,
      body: `${payload.label}${payload.reason ? ` — ${payload.reason}` : ""}`,
      bookingId: booking._id,
      attachments: payload.imageUrl ? [{ url: payload.imageUrl, kind: "photo" }] : [],
      payload: { label: payload.label, amountPaise: payload.amountPaise },
    },
    user
  );
  return { booking: bookingMoney(await Booking.findById(booking._id).populate("customerId").lean()), charge };
}

async function paymentQr(user, tripId, bookingId, amountPaise) {
  const trip = await requireAssignedTrip(user, tripId);
  const booking = await Booking.findOne(notDeleted({ _id: bookingId, tripId: trip._id })).lean();
  if (!booking) throw ApiError.notFound("Booking not found on this trip");
  const company = await settingsService.publicInfo();
  const amount = amountPaise || booking.balancePaise || 0;
  return { upiId: company.upiId, payeeName: company.upiPayeeName, amountPaise: amount, intent: upiIntent(company, amount, `${booking.code} ${trip.code}`), bookingCode: booking.code };
}

async function tripTimeline(user, tripId, query) {
  const trip = await requireAssignedTrip(user, tripId);
  return tripEvents.list(trip._id, query);
}

async function listTickets(user, query = {}) {
  const filter = notDeleted({ createdBy: user._id });
  if (query.tripId) filter.tripId = query.tripId;
  if (query.kind) filter.kind = query.kind;
  const items = await Ticket.find(filter).populate("tripId").sort({ createdAt: -1 }).limit(100).lean();
  return items.map(serializeTicket);
}

async function createTicket(user, payload, req) {
  if (payload.tripId) await requireAssignedTrip(user, payload.tripId);
  if (payload.kind === "emergency" && payload.tripId) {
    return addEmergency(user, payload.tripId, payload, req);
  }
  return ticketService.create({ ...payload, createdBy: user._id, kind: payload.kind || "support" }, user, req);
}

async function spentForTrip(tripId, captainId) {
  const rows = await Expense.aggregate([
    {
      $match: {
        tripId,
        submittedBy: captainId,
        deletedAt: null,
        status: { $in: ["submitted", "reviewed", "approved"] },
      },
    },
    { $group: { _id: null, total: { $sum: "$amountPaise" } } },
  ]);
  return rows[0]?.total || 0;
}

async function serializeAdvanceWithSpend(doc, captainId) {
  const spentPaise = await spentForTrip(doc.tripId?._id || doc.tripId, captainId || doc.captainId?._id || doc.captainId);
  return serializeAdvance(doc, { spentPaise });
}

async function requestAdvance(user, tripId, payload) {
  const trip = await requireAssignedTrip(user, tripId);
  const advance = await TripAdvance.create({
    code: await nextCode("CWB-ADV"),
    tripId: trip._id,
    captainId: user._id,
    requestedPaise: payload.requestedPaise,
    notes: payload.notes || "",
    requestedBy: user._id,
    status: "requested",
  });
  const populated = await TripAdvance.findById(advance._id).populate(["tripId", "captainId", "requestedBy"]).lean();
  await tripEvents.record(trip._id, { type: "advance.requested", title: `Advance requested ₹${(payload.requestedPaise / 100).toLocaleString("en-IN")}`, body: payload.notes || "" }, user);
  await notify("advance.requested", { advance, trip, captain: user });
  return serializeAdvanceWithSpend(populated, user._id);
}

async function tripAdvance(user, tripId) {
  await requireAssignedTrip(user, tripId);
  const items = await TripAdvance.find(notDeleted({ tripId, captainId: user._id }))
    .populate(["tripId", "captainId", "requestedBy", "approvedBy"])
    .sort({ createdAt: -1 })
    .lean();
  const spentPaise = await spentForTrip(tripId, user._id);
  const serialized = items.map((item) => serializeAdvance(item, { spentPaise }));
  const paidPaise = serialized.reduce((sum, item) => sum + (item.status === "rejected" ? 0 : item.paidPaise), 0);
  const remainingPaise = paidPaise - spentPaise;
  return {
    items: serialized,
    summary: {
      paidPaise,
      spentPaise,
      remainingPaise,
      toReturnPaise: Math.max(0, remainingPaise),
      reimbursementPaise: Math.max(0, -remainingPaise),
    },
  };
}

async function cashSummary(user) {
  const items = await TripAdvance.find(notDeleted({ captainId: user._id }))
    .populate(["tripId", "captainId"])
    .sort({ createdAt: -1 })
    .lean();
  const byTrip = new Map();
  for (const item of items) {
    const tripId = String(item.tripId?._id || item.tripId);
    if (!byTrip.has(tripId)) {
      const spentPaise = await spentForTrip(item.tripId?._id || item.tripId, user._id);
      byTrip.set(tripId, { spentPaise, items: [] });
    }
    byTrip.get(tripId).items.push(item);
  }
  const advances = [];
  let paidPaise = 0;
  let spentPaise = 0;
  byTrip.forEach((group) => {
    group.items.forEach((item) => {
      const row = serializeAdvance(item, { spentPaise: group.spentPaise });
      advances.push(row);
      if (item.status !== "rejected") paidPaise += item.paidPaise || 0;
    });
    spentPaise += group.spentPaise;
  });
  const remainingPaise = paidPaise - spentPaise;
  return {
    items: advances,
    summary: {
      paidPaise,
      spentPaise,
      remainingPaise,
      toReturnPaise: Math.max(0, remainingPaise),
      reimbursementPaise: Math.max(0, -remainingPaise),
    },
  };
}

async function listDocuments(user, tripId) {
  const trip = await requireAssignedTrip(user, tripId);
  const [bookings, invoices, expenses, uploaded] = await Promise.all([
    tripBookings(trip._id),
    Invoice.find({ tripId: trip._id, status: "active" }).sort({ issuedAt: -1 }).lean(),
    Expense.find(notDeleted({ tripId: trip._id, receiptUrl: { $ne: "" } })).lean(),
    TripDocument.find(notDeleted({ tripId: trip._id })).sort({ createdAt: -1 }).lean(),
  ]);
  const passengers = flattenPassengers(bookings);
  const generated = [
    {
      id: `itinerary-${trip._id}`,
      type: "itinerary",
      title: "Trip itinerary",
      source: "generated",
      fileUrl: "",
      body: (trip.itinerary || [])
        .map((day) => `Day ${day.day}: ${day.title || ""}\n${day.description || ""}\n${(day.activities || []).map((act) => `- ${act.time || ""} ${act.name}`).join("\n")}`)
        .join("\n\n"),
    },
    {
      id: `manifest-${trip._id}`,
      type: "passenger_manifest",
      title: "Passenger manifest",
      source: "generated",
      fileUrl: "",
      body: passengers.map((passenger) => `${passenger.name} · ${passenger.bookingCode} · ${passenger.phone || "no phone"} · ${passenger.attendanceStatus}`).join("\n"),
    },
    {
      id: `emergency-${trip._id}`,
      type: "emergency_instructions",
      title: "Emergency instructions",
      source: "generated",
      fileUrl: "",
      body: [trip.emergencyContacts, trip.officeContact].filter(Boolean).join("\n"),
    },
    {
      id: `driver-${trip._id}`,
      type: "driver_instructions",
      title: "Driver instructions",
      source: "generated",
      fileUrl: "",
      body: trip.specialInstructions || "",
    },
  ];
  const invoiceDocs = invoices.map((invoice) => ({
    id: String(invoice._id),
    type: "invoice",
    title: `${invoice.type} ${invoice.code}`,
    source: "generated",
    fileUrl: "",
    body: `Invoice ${invoice.code}\nStatus: ${invoice.status}\nIssued: ${invoice.issuedAt || ""}`,
  }));
  const receiptDocs = expenses.map((expense) => ({
    id: String(expense._id),
    type: "expense_receipt",
    title: expense.code || "Expense receipt",
    source: "uploaded",
    fileUrl: expense.receiptUrl,
    body: expense.description || "",
  }));
  const bookingDocs = bookings.map((booking) => ({
    id: String(booking._id),
    type: "booking_confirmation",
    title: `Booking ${booking.code}`,
    source: "generated",
    fileUrl: "",
    body: `${booking.code} · ${booking.status} · ${booking.passengers?.length || 0} passengers`,
  }));
  return {
    items: [...generated, ...invoiceDocs, ...bookingDocs, ...receiptDocs, ...uploaded.map(serializeTripDocument)],
  };
}

async function dashboard(user) {
  const trips = await assignedTrips(user);
  const { start, end, now } = todayWindow();
  const today = trips.filter((trip) => trip.startAt && new Date(trip.startAt) <= end && new Date(trip.endAt) >= start);
  const active = trips.filter((trip) => ["started", "in_progress", "ready", "emergency"].includes(trip.status));
  const upcoming = trips.filter((trip) => ["scheduled", "assigned", "ready"].includes(trip.status) && new Date(trip.startAt) > now);
  const completed = trips.filter((trip) => trip.status === "completed");
  const todayIds = today.map((trip) => trip.id);
  const bookings = todayIds.length
    ? await Booking.find(notDeleted({ tripId: { $in: todayIds }, status: { $nin: ["cancelled", "enquiry"] } })).lean()
    : [];
  const todayPassengers = flattenPassengers(bookings);
  const pendingChecklist = today.reduce(
    (sum, trip) => sum + (trip.checklist || []).filter((item) => item.status === "pending").length,
    0
  );
  const announcements = await Notification.find({ userId: user._id, readAt: null }).sort({ createdAt: -1 }).limit(10).lean();
  const cash = await cashSummary(user);
  return {
    today,
    upcoming,
    active,
    completed,
    passengerCount: todayPassengers.length,
    pendingAttendance: todayPassengers.filter((passenger) => !passenger.attendanceStatus || passenger.attendanceStatus === "pending").length,
    pendingChecklist,
    pendingDestinationVerification: pendingChecklist,
    pendingExpenses: await Expense.countDocuments(notDeleted({ submittedBy: user._id, status: { $in: ["created", "submitted"] } })),
    announcements: announcements.map((item) => ({
      id: String(item._id),
      type: item.type,
      title: item.title,
      body: item.body,
      createdAt: item.createdAt,
    })),
    cash: cash.summary,
  };
}

function pct(part, total) {
  if (!total) return 0;
  return Math.round((part / total) * 100);
}

async function kpi(user) {
  const trips = await assignedTrips(user);
  const completed = trips.filter((trip) => trip.status === "completed");
  const tripObjectIds = trips.map((trip) => trip.id);
  const ids = tripObjectIds.map((id) => new mongoose.Types.ObjectId(id));
  const [bookings, expenses, tickets, ratings] = await Promise.all([
    ids.length ? Booking.find(notDeleted({ tripId: { $in: ids }, status: { $nin: ["cancelled", "enquiry"] } })).lean() : [],
    ids.length ? Expense.find(notDeleted({ tripId: { $in: ids }, submittedBy: user._id })).lean() : [],
    ids.length ? Ticket.find(notDeleted({ tripId: { $in: ids }, createdBy: user._id })).lean() : [],
    ids.length ? Rating.find({ tripId: { $in: ids } }).lean() : [],
  ]);
  const passengers = flattenPassengers(bookings);
  const marked = passengers.filter((passenger) => passenger.attendanceStatus && passenger.attendanceStatus !== "pending");
  const checklistItems = trips.flatMap((trip) => trip.checklist || []);
  const checklistDone = checklistItems.filter((item) => item.status === "completed" || item.status === "skipped");
  const expensesWithReceipt = expenses.filter((expense) => expense.receiptUrl);
  const approved = expenses.filter((expense) => expense.status === "approved");
  const rejected = expenses.filter((expense) => expense.status === "rejected");
  const complaints = tickets.filter((ticket) => ticket.category === "passenger");
  const emergencies = tickets.filter((ticket) => ticket.kind === "emergency");
  const avgStars = ratings.length ? ratings.reduce((sum, rating) => sum + rating.stars, 0) / ratings.length : 0;
  const onTime = completed.filter((trip) => trip.startedAt && trip.startAt && new Date(trip.startedAt) <= new Date(trip.startAt));
  const documentedTrips = completed.filter((trip) => {
    const items = trip.checklist || [];
    const tripPassengers = passengers.filter((passenger) => String(passenger.bookingId) && trip.id);
    const attendanceDone = flattenPassengers(bookings.filter((booking) => String(booking.tripId) === String(trip.id))).every(
      (passenger) => passenger.attendanceStatus && passenger.attendanceStatus !== "pending"
    );
    const checklistComplete = !items.length || items.every((item) => item.status !== "pending");
    return attendanceDone && checklistComplete;
  });

  const metrics = {
    tripsCompleted: completed.length,
    passengersHandled: passengers.length,
    attendanceAccuracy: pct(marked.length, passengers.length),
    checklistCompletion: pct(checklistDone.length, checklistItems.length),
    expenseCompliance: pct(expensesWithReceipt.length + approved.length, Math.max(expenses.length * 2, 1)),
    expenseReceiptRate: pct(expensesWithReceipt.length, expenses.length),
    expenseApprovalRate: pct(approved.length, approved.length + rejected.length),
    customerComplaints: complaints.length,
    averageRating: Math.round(avgStars * 10) / 10,
    onTimePerformance: pct(onTime.length, completed.length),
    emergencyIncidents: emergencies.length,
    documentationCompletion: pct(documentedTrips.length, completed.length),
  };
  const scoreParts = [
    metrics.attendanceAccuracy,
    metrics.checklistCompletion,
    metrics.expenseReceiptRate,
    metrics.onTimePerformance,
    metrics.documentationCompletion,
    Math.round(avgStars * 20),
    Math.max(0, 100 - emergencies.length * 10),
  ].filter((value) => value != null);
  const score = scoreParts.length ? Math.round(scoreParts.reduce((sum, value) => sum + value, 0) / scoreParts.length) : 0;
  return { metrics, score };
}

async function sync(user, items = [], req) {
  const results = [];
  for (const item of items) {
    if (!item?.key || !item.type) {
      results.push({ key: item?.key, ok: false, error: "key and type required" });
      continue;
    }
    const existing = await SyncEvent.findOne({ key: item.key });
    if (existing) {
      results.push({ key: item.key, ok: true, duplicate: true, result: existing.result });
      continue;
    }
    try {
      let result;
      if (item.type === "attendance") result = await markAttendance(user, item.tripId, item.payload || {});
      else if (item.type === "attendance_bulk") result = await markAttendanceBulk(user, item.tripId, item.payload || {});
      else if (item.type === "checklist") result = await verifyChecklist(user, item.tripId, item.payload?.itemId, item.payload || {});
      else if (item.type === "checklist_arrive") result = await arriveChecklist(user, item.tripId, item.payload?.itemId, item.payload || {});
      else if (item.type === "checklist_activity") result = await logActivity(user, item.tripId, item.payload?.itemId, item.payload || {}, req);
      else if (item.type === "checklist_depart") result = await departChecklist(user, item.tripId, item.payload?.itemId, item.payload || {});
      else if (item.type === "expense") result = await addExpense(user, item.tripId, item.payload || {}, req);
      else if (item.type === "emergency") result = await addEmergency(user, item.tripId, item.payload || {}, req);
      else if (item.type === "advance_request") result = await requestAdvance(user, item.tripId, item.payload || {});
      else if (item.type === "location") result = await pushLocations(user, item.tripId, item.payload || {});
      else if (item.type === "collect_payment") result = await collectPayment(user, item.tripId, item.payload?.bookingId, item.payload || {}, req);
      else if (item.type === "charge") result = await addBookingCharge(user, item.tripId, item.payload?.bookingId, item.payload || {}, req);
      else if (item.type === "prep") result = await prepItem(user, item.tripId, item.payload?.itemId, item.payload || {});
      else if (item.type === "contacted") result = await markContacted(user, item.tripId, item.payload || {});
      else if (item.type === "status") result = await setCaptainStatus(user, item.tripId, item.payload?.status, item.payload || {});
      else throw ApiError.badRequest("Unknown sync type");
      await SyncEvent.create({ key: item.key, type: item.type, tripId: item.tripId, userId: user._id, result });
      results.push({ key: item.key, ok: true, duplicate: false, result });
    } catch (error) {
      results.push({ key: item.key, ok: false, error: error.message });
    }
  }
  return { items: results };
}

module.exports = {
  assignedTrips,
  tripDetail,
  tripWorkflow,
  markAttendance,
  markAttendanceBulk,
  verifyChecklist,
  arriveChecklist,
  logActivity,
  skipChecklist,
  departChecklist,
  addExpense,
  prepItem,
  passengerManifest,
  markContacted,
  pushLocations,
  collections,
  collectPayment,
  addBookingCharge,
  paymentQr,
  tripTimeline,
  computeSettlement,
  collectedByCaptain,
  prepState,
  bookingMoney,
  flattenPassengers,
  tripBookings,
  addEmergency,
  dashboard,
  sync,
  requireAssignedTrip,
  setCaptainStatus,
  passengerQr,
  issueAttendanceOtp,
  listTickets,
  createTicket,
  requestAdvance,
  tripAdvance,
  cashSummary,
  listDocuments,
  kpi,
  serializeAdvanceWithSpend,
  spentForTrip,
  FIELD_EXPENSE_CATEGORIES,
};
