const Trip = require("../../models/Trip");
const User = require("../../models/User");
const Vehicle = require("../../models/Vehicle");
const Booking = require("../../models/Booking");
const Expense = require("../../models/Expense");
const Refund = require("../../models/Refund");
const TripAdvance = require("../../models/TripAdvance");
const ApiError = require("../../utils/ApiError");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { serializeTrip } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const auditService = require("../audit/audit.service");
const Settings = require("../../models/Settings");

const POPULATE = ["packageId", "destinationId", "captainId", "driverId", "vehicleId"];

async function computePrepOpensAt(startAt) {
  const settings = await Settings.findOne({ key: "app" }).select("prepWindowHours").lean();
  const hours = settings?.prepWindowHours ?? 24;
  return new Date(new Date(startAt).getTime() - hours * 60 * 60 * 1000);
}

async function findTrip(id) {
  const trip = await Trip.findOne(notDeleted({ _id: id })).populate(POPULATE);
  if (!trip) throw ApiError.notFound("Trip not found");
  return trip;
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const sort = parseSort(query.sort, ["createdAt", "name", "startAt", "status"]);
  const filter = notDeleted();
  if (query.status) filter.status = query.status;
  if (query.destinationId) filter.destinationId = query.destinationId;
  if (query.captainId) filter.captainId = query.captainId;
  if (query.from || query.to) {
    filter.startAt = {};
    if (query.from) filter.startAt.$gte = new Date(query.from);
    if (query.to) filter.startAt.$lte = new Date(query.to);
  }
  if (query.search) {
    filter.$or = [
      { name: { $regex: query.search, $options: "i" } },
      { code: { $regex: query.search, $options: "i" } },
    ];
  }
  const [items, total] = await Promise.all([
    Trip.find(filter).populate(POPULATE).sort(sort).skip(skip).limit(limit).lean(),
    Trip.countDocuments(filter),
  ]);
  return { items: items.map(serializeTrip), pagination: paginationMeta({ page, limit, total }) };
}

async function tripPnl(tripId) {
  const [revenue, expenses, refunds] = await Promise.all([
    Booking.aggregate([
      { $match: { tripId, deletedAt: null, status: { $nin: ["cancelled", "refunded", "enquiry"] } } },
      { $group: { _id: null, paid: { $sum: "$paidPaise" } } },
    ]),
    Expense.aggregate([
      { $match: { tripId, deletedAt: null, status: "approved" } },
      { $group: { _id: null, total: { $sum: "$amountPaise" } } },
    ]),
    Refund.aggregate([
      { $lookup: { from: "bookings", localField: "bookingId", foreignField: "_id", as: "booking" } },
      { $unwind: "$booking" },
      { $match: { status: "processed", "booking.tripId": tripId } },
      { $group: { _id: null, total: { $sum: "$amountPaise" } } },
    ]),
  ]);
  const revenuePaise = revenue[0]?.paid || 0;
  const expensePaise = expenses[0]?.total || 0;
  const refundPaise = refunds[0]?.total || 0;
  return {
    revenuePaise,
    expensePaise,
    refundPaise,
    profitPaise: revenuePaise - expensePaise,
  };
}

async function getById(id) {
  const trip = await findTrip(id);
  const pnl = await tripPnl(trip._id);
  return serializeTrip({ ...(trip.toObject ? trip.toObject() : trip), pnl });
}

async function overlappingAssignment({ captainId, driverId, vehicleId, vehicleNumber, startAt, endAt, excludeId }) {
  const filter = {
    deletedAt: null,
    status: { $nin: ["cancelled", "completed"] },
    startAt: { $lt: endAt },
    endAt: { $gt: startAt },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  const or = [];
  if (captainId) or.push({ captainId });
  if (driverId) or.push({ driverId });
  if (vehicleId) or.push({ vehicleId });
  else if (vehicleNumber) or.push({ "vehicle.number": vehicleNumber });
  if (!or.length) return null;
  filter.$or = or;
  return Trip.findOne(filter);
}

async function applyVehicleSnapshot(payload) {
  if (!payload.vehicleId) return payload;
  const vehicle = await Vehicle.findOne(notDeleted({ _id: payload.vehicleId }));
  if (!vehicle) throw ApiError.validation({ vehicleId: "Vehicle not found" });
  if (vehicle.status !== "active") throw ApiError.validation({ vehicleId: "Vehicle is not active" });
  return {
    ...payload,
    vehicle: {
      number: vehicle.number,
      type: vehicle.type,
      seatingCapacity: vehicle.seatingCapacity,
    },
  };
}

function normalizeChecklist(items = []) {
  return items.map((item, sortOrder) => {
    const next = { ...item, sortOrder: item.sortOrder ?? sortOrder };
    if (item.id && !item._id) next._id = item.id;
    if (next.destinationId === "") next.destinationId = null;
    return next;
  });
}

function mergeChecklist(existingItems, incoming) {
  return normalizeChecklist(incoming).map((item) => {
    const current = item._id ? existingItems.id(item._id) : null;
    if (!current) return item;
    const kept = current.toObject();
    return {
      ...kept,
      ...item,
      status: kept.status,
      verificationStatus: kept.verificationStatus,
      verifiedAt: kept.verifiedAt,
      verifiedBy: kept.verifiedBy,
      arrivedAt: kept.arrivedAt,
      departedAt: kept.departedAt,
      timeSpentMinutes: kept.timeSpentMinutes,
      lat: kept.lat,
      lng: kept.lng,
      distanceMeters: kept.distanceMeters,
      gpsAccuracy: kept.gpsAccuracy,
      imageUrl: kept.imageUrl,
    };
  });
}

async function create(payload, actor, req) {
  if (new Date(payload.endAt) <= new Date(payload.startAt)) {
    throw ApiError.validation({ endAt: "End must be after start" });
  }
  payload = await applyVehicleSnapshot(payload);
  if (payload.checklist) payload.checklist = normalizeChecklist(payload.checklist);
  const clash = await overlappingAssignment({
    captainId: payload.captainId,
    driverId: payload.driverId,
    vehicleId: payload.vehicleId,
    vehicleNumber: payload.vehicle?.number,
    startAt: payload.startAt,
    endAt: payload.endAt,
  });
  if (clash) throw ApiError.conflict("Captain, driver, or vehicle is already assigned to an overlapping trip");

  const trip = await Trip.create({
    ...payload,
    code: await nextCode("CWB-TRP"),
    reservedSlots: 0,
    bookedSlots: 0,
    blockedSlots: payload.blockedSlots || 0,
    status: payload.captainId ? "assigned" : "scheduled",
    prepOpensAt: await computePrepOpensAt(payload.startAt),
  });
  await auditService.log({ actor, action: "create", module: "trips", resourceType: "Trip", resourceId: trip._id, req });
  return getById(trip._id);
}

async function update(id, payload, actor, req) {
  const trip = await findTrip(id);
  const startAt = payload.startAt || trip.startAt;
  const endAt = payload.endAt || trip.endAt;
  if (new Date(endAt) <= new Date(startAt)) throw ApiError.validation({ endAt: "End must be after start" });
  payload = await applyVehicleSnapshot(payload);
  if (payload.checklist) payload.checklist = mergeChecklist(trip.checklist, payload.checklist);
  if (payload.prepChecklist) payload.prepChecklist = mergePrepChecklist(trip.prepChecklist, payload.prepChecklist);

  const captainId = payload.captainId !== undefined ? payload.captainId : trip.captainId;
  const driverId = payload.driverId !== undefined ? payload.driverId : trip.driverId;
  const vehicleId = payload.vehicleId !== undefined ? payload.vehicleId : trip.vehicleId;
  const vehicleNumber = payload.vehicle?.number ?? trip.vehicle?.number;
  const clash = await overlappingAssignment({
    captainId,
    driverId,
    vehicleId,
    vehicleNumber,
    startAt,
    endAt,
    excludeId: trip._id,
  });
  if (clash) throw ApiError.conflict("Captain, driver, or vehicle is already assigned to an overlapping trip");

  const slotFields = ["capacity", "blockedSlots"];
  slotFields.forEach((field) => {
    if (payload[field] != null) trip[field] = payload[field];
  });
  const used = trip.reservedSlots + trip.bookedSlots + (payload.blockedSlots ?? trip.blockedSlots);
  if (payload.capacity != null && payload.capacity < used) {
    throw ApiError.validation({ capacity: "Capacity cannot be below slots already reserved or booked" });
  }

  Object.assign(trip, payload);
  if (trip.captainId && trip.status === "scheduled") trip.status = "assigned";
  if (payload.startAt || !trip.prepOpensAt) {
    trip.prepOpensAt = await computePrepOpensAt(trip.startAt);
    if (payload.startAt) trip.prepNotifiedAt = null;
  }
  await trip.save();
  await auditService.log({ actor, action: "update", module: "trips", resourceType: "Trip", resourceId: trip._id, req, metadata: payload });
  return getById(trip._id);
}

async function remove(id, actor, req) {
  const trip = await findTrip(id);
  if (trip.bookedSlots > 0 || trip.reservedSlots > 0) {
    throw ApiError.conflict("Cannot delete a trip that has reserved or booked slots. Cancel it instead.");
  }
  trip.deletedAt = new Date();
  await trip.save();
  await auditService.log({ actor, action: "delete", module: "trips", resourceType: "Trip", resourceId: trip._id, req });
  return { id: String(trip._id) };
}

async function setStatus(id, status, actor, req, note = "") {
  const trip = await findTrip(id);
  const previous = trip.status;
  trip.status = status;
  if (status === "started" && !trip.startedAt) trip.startedAt = new Date();
  if (status === "completed") trip.completedAt = new Date();
  if (status === "emergency") trip.statusBeforeEmergency = previous;
  else trip.statusBeforeEmergency = "";
  await trip.save();
  await auditService.log({ actor, action: "status", module: "trips", resourceType: "Trip", resourceId: trip._id, req, metadata: { status } });
  const tripEvents = require("../tripEvents/tripEvent.service");
  await tripEvents.record(trip._id, { type: status === "cancelled" ? "trip.cancelled" : "note", title: `Status set to ${status.replace("_", " ")} by office`, body: note || "", payload: { previous, status } }, actor);
  const { notify } = require("../notifications/dispatcher");
  await notify("trip.status", { trip, status, actor });
  return getById(trip._id);
}

function mergePrepChecklist(existing, incoming = []) {
  return incoming.map((item) => {
    const current = item.id || item._id ? existing.id(item.id || item._id) : null;
    if (!current) return { key: item.key || "", label: item.label, required: item.required !== false, done: Boolean(item.done), notes: item.notes || "" };
    const kept = current.toObject();
    return { ...kept, label: item.label ?? kept.label, required: item.required ?? kept.required, notes: item.notes ?? kept.notes, done: item.done ?? kept.done };
  });
}

function passengersOf(bookings) {
  const rows = [];
  bookings.forEach((booking) => {
    (booking.passengers || []).forEach((passenger) => {
      rows.push({
        id: String(passenger._id),
        bookingId: String(booking._id),
        bookingCode: booking.code,
        bookingStatus: booking.status,
        customerName: booking.customerId?.name || "",
        customerPhone: booking.customerId?.phone || "",
        name: passenger.name,
        age: passenger.age,
        gender: passenger.gender,
        phone: passenger.phone || "",
        emergencyContact: passenger.emergencyContact || "",
        pickupLocation: passenger.pickupLocation || "",
        dropLocation: passenger.dropLocation || "",
        pickupStopId: passenger.pickupStopId ? String(passenger.pickupStopId) : "",
        dropStopId: passenger.dropStopId ? String(passenger.dropStopId) : "",
        contactedAt: passenger.contactedAt || null,
        specialRequirements: passenger.specialRequirements || "",
        attendanceStatus: passenger.attendanceStatus,
        attendanceAt: passenger.attendanceAt,
        boardingChecks: (passenger.boardingChecks || []).map((check) => ({ checklistItemId: String(check.checklistItemId), phase: check.phase, status: check.status, at: check.at })),
        balancePaise: booking.balancePaise || 0,
      });
    });
  });
  return rows;
}

async function activeBookings(tripId) {
  return Booking.find(notDeleted({ tripId, status: { $nin: ["cancelled", "enquiry"] } })).populate("customerId").lean();
}

/** Full passenger manifest + pickup plan grouped by stop. */
async function manifest(id) {
  const trip = await findTrip(id);
  const bookings = await activeBookings(trip._id);
  const passengers = passengersOf(bookings);
  const workflow = require("../captain/captain.workflow");
  const plain = trip.toObject();
  return {
    tripId: String(trip._id),
    pickupMode: trip.pickupMode || "single",
    passengers,
    bookings: bookings.map((booking) => ({
      id: String(booking._id),
      code: booking.code,
      status: booking.status,
      customer: booking.customerId ? { id: String(booking.customerId._id), name: booking.customerId.name, phone: booking.customerId.phone } : null,
      passengerCount: booking.passengerCount,
      totalPaise: booking.totalPaise || 0,
      paidPaise: booking.paidPaise || 0,
      balancePaise: booking.balancePaise || 0,
      pendingPaise: (booking.payments || []).filter((payment) => payment.status === "pending").reduce((sum, payment) => sum + payment.amountPaise, 0),
      chargesPaise: booking.chargesPaise || 0,
    })),
    pickupPlan: workflow.pickupPlan(plain, passengers),
    stops: (plain.checklist || []).map((item) => ({ id: String(item._id), label: item.label, kind: item.kind || "", sortOrder: item.sortOrder })),
    summary: {
      passengers: passengers.length,
      bookedSlots: trip.bookedSlots,
      reservedSlots: trip.reservedSlots,
      boarded: passengers.filter((passenger) => ["present", "late"].includes(passenger.attendanceStatus)).length,
      contacted: passengers.filter((passenger) => passenger.contactedAt).length,
      unassignedPickup: (trip.pickupMode || "single") === "single" ? 0 : passengers.filter((passenger) => !passenger.pickupStopId).length,
    },
  };
}

/** Readiness checklist the office sees before a trip can go out. */
async function readiness(id) {
  const trip = await findTrip(id);
  const bookings = await activeBookings(trip._id);
  const passengers = passengersOf(bookings);
  const items = trip.checklist || [];
  const kindOf = require("../captain/captain.workflow").checklistKind;
  const pickups = items.filter((item) => kindOf(item) === "pickup");
  const dropoffs = items.filter((item) => kindOf(item) === "dropoff");
  const multi = (trip.pickupMode || "single") !== "single";
  const unassigned = multi ? passengers.filter((passenger) => !passenger.pickupStopId) : [];
  const missingGeo = items.filter((item) => item.expectedLat == null || item.expectedLng == null);
  const unpaidBookings = bookings.filter((booking) => (booking.balancePaise || 0) > 0);
  const tentative = bookings.filter((booking) => booking.status === "tentative");
  const advance = await TripAdvance.findOne(notDeleted({ tripId: trip._id, status: { $in: ["approved", "paid", "settled"] } })).lean();
  const checks = [
    { key: "captain", label: "Captain assigned", ok: Boolean(trip.captainId), detail: trip.captainId?.name || "No captain" },
    { key: "vehicle", label: "Vehicle assigned", ok: Boolean(trip.vehicleId || trip.vehicle?.number), detail: trip.vehicleId?.number || trip.vehicle?.number || "No vehicle" },
    { key: "passengers", label: "Passenger manifest filled", ok: passengers.length > 0 && passengers.length >= trip.bookedSlots, detail: `${passengers.length} passenger(s) for ${trip.bookedSlots} booked slot(s)` },
    { key: "names", label: "All passenger names captured", ok: !passengers.some((passenger) => /^Traveller \d+$/.test(passenger.name)), detail: `${passengers.filter((passenger) => /^Traveller \d+$/.test(passenger.name)).length} placeholder name(s)` },
    { key: "pickup", label: "Pickup stop defined", ok: pickups.length > 0, detail: `${pickups.length} pickup stop(s)` },
    { key: "dropoff", label: "Drop-off stop defined", ok: dropoffs.length > 0, detail: `${dropoffs.length} drop-off stop(s)`, optional: true },
    { key: "assignments", label: multi ? "Every passenger assigned to a pickup stop" : "Single pickup point", ok: unassigned.length === 0, detail: multi ? `${unassigned.length} unassigned` : trip.pickupPoint || pickups[0]?.label || "" },
    { key: "geo", label: "All stops geo-tagged", ok: missingGeo.length === 0, detail: `${missingGeo.length} stop(s) without coordinates`, optional: true },
    { key: "tentative", label: "No tentative bookings", ok: tentative.length === 0, detail: `${tentative.length} tentative booking(s)` },
    { key: "balance", label: "Balances collected or planned", ok: true, detail: `${unpaidBookings.length} booking(s) with balance ₹${(unpaidBookings.reduce((sum, booking) => sum + booking.balancePaise, 0) / 100).toLocaleString("en-IN")}`, optional: true },
    { key: "advance", label: "Trip advance arranged", ok: Boolean(advance), detail: advance ? `${advance.status} ₹${((advance.paidPaise || advance.approvedPaise || advance.requestedPaise) / 100).toLocaleString("en-IN")}` : "No advance", optional: true },
    { key: "prep", label: "Captain preparation checklist", ok: Boolean(trip.prepCompletedAt), detail: trip.prepCompletedAt ? `Completed ${new Date(trip.prepCompletedAt).toLocaleString("en-IN")}` : `${(trip.prepChecklist || []).filter((item) => item.done).length}/${(trip.prepChecklist || []).length} done`, optional: true },
  ];
  const required = checks.filter((check) => !check.optional);
  return {
    tripId: String(trip._id),
    status: trip.status,
    prepOpensAt: trip.prepOpensAt,
    ready: required.every((check) => check.ok),
    score: Math.round((checks.filter((check) => check.ok).length / checks.length) * 100),
    checks,
  };
}

async function settlementSummary(id) {
  const trip = await findTrip(id);
  const captainService = require("../captain/captain.service");
  const [bookings, advances, expenses] = await Promise.all([
    activeBookings(trip._id),
    TripAdvance.find(notDeleted({ tripId: trip._id })).populate("captainId").lean(),
    Expense.find(notDeleted({ tripId: trip._id })).populate("submittedBy").sort({ date: 1 }).lean(),
  ]);
  const collected = await captainService.collectedByCaptain(trip._id, trip.captainId?._id || trip.captainId);
  const advancePaidPaise = advances.filter((item) => item.status !== "rejected").reduce((sum, item) => sum + (item.paidPaise || 0), 0);
  const expenseByStatus = expenses.reduce((acc, expense) => ({ ...acc, [expense.status]: (acc[expense.status] || 0) + expense.amountPaise }), {});
  const expensePaise = expenses.filter((expense) => ["submitted", "reviewed", "approved"].includes(expense.status)).reduce((sum, expense) => sum + expense.amountPaise, 0);
  const revenue = bookings.reduce((acc, booking) => ({ totalPaise: acc.totalPaise + (booking.totalPaise || 0), paidPaise: acc.paidPaise + (booking.paidPaise || 0), balancePaise: acc.balancePaise + (booking.balancePaise || 0), chargesPaise: acc.chargesPaise + (booking.chargesPaise || 0) }), { totalPaise: 0, paidPaise: 0, balancePaise: 0, chargesPaise: 0 });
  return {
    tripId: String(trip._id),
    status: trip.status,
    settlement: trip.settlement || { status: "pending" },
    captain: trip.captainId ? { id: String(trip.captainId._id), name: trip.captainId.name } : null,
    advances: advances.map((item) => ({ id: String(item._id), code: item.code, status: item.status, requestedPaise: item.requestedPaise, approvedPaise: item.approvedPaise, paidPaise: item.paidPaise })),
    advancePaidPaise,
    expensePaise,
    expenseByStatus,
    expenses: expenses.map((expense) => ({ id: String(expense._id), code: expense.code, category: expense.category, amountPaise: expense.amountPaise, status: expense.status, description: expense.description, receiptUrl: expense.receiptUrl, date: expense.date, submittedBy: expense.submittedBy?.name || "" })),
    collected,
    revenue,
    netCashPaise: advancePaidPaise + collected.cashCollectedPaise - expensePaise,
    bookings: bookings.map((booking) => ({ id: String(booking._id), code: booking.code, status: booking.status, customer: booking.customerId?.name || "", totalPaise: booking.totalPaise, paidPaise: booking.paidPaise, balancePaise: booking.balancePaise, chargesPaise: booking.chargesPaise || 0 })),
  };
}

/** Office closes the trip: cash handed over, advances settled, bookings completed, ratings requested. */
async function settle(id, payload, actor, req) {
  const trip = await findTrip(id);
  if (trip.status !== "completed") throw ApiError.conflict("Only completed trips can be settled");
  if (trip.settlement?.status === "settled") throw ApiError.conflict("Trip already settled");
  const summary = await settlementSummary(id);
  trip.settlement = {
    status: "settled",
    advancePaidPaise: summary.advancePaidPaise,
    expensePaise: summary.expensePaise,
    cashCollectedPaise: summary.collected.cashCollectedPaise,
    upiCollectedPaise: summary.collected.upiCollectedPaise,
    pendingClaimsPaise: summary.collected.pendingClaimsPaise,
    netCashPaise: payload.cashReceivedPaise ?? summary.netCashPaise,
    settledAt: new Date(),
    settledBy: actor?._id || null,
    notes: payload.notes || "",
  };
  await trip.save();
  await TripAdvance.updateMany({ tripId: trip._id, status: "paid", deletedAt: null }, { $set: { status: "settled", settledAt: new Date() } });
  const bookingService = require("../bookings/booking.service");
  const bookings = await activeBookings(trip._id);
  const env = require("../../config/env");
  const { notify } = require("../notifications/dispatcher");
  for (const booking of bookings) {
    if (["confirmed", "partially_paid", "fully_paid"].includes(booking.status)) {
      await bookingService.complete(booking._id, actor, req).catch(() => null);
      await notify("booking.rating_request", { booking, customer: booking.customerId, trip, link: `${env.APP_URL}/rate/${booking._id}` });
    }
  }
  const tripEvents = require("../tripEvents/tripEvent.service");
  await tripEvents.record(trip._id, { type: "settlement", title: "Trip settled", body: `Net cash ₹${(trip.settlement.netCashPaise / 100).toLocaleString("en-IN")}${payload.notes ? ` · ${payload.notes}` : ""}`, payload: trip.settlement }, actor);
  await auditService.log({ actor, action: "settle", module: "trips", resourceType: "Trip", resourceId: trip._id, req, metadata: trip.settlement });
  return settlementSummary(id);
}

async function consumeSlots(tripId, count, mode) {
  if (count < 1) throw ApiError.validation({ passengerCount: "At least one passenger is required" });
  const inc = mode === "booked" ? { bookedSlots: count } : { reservedSlots: count };
  const trip = await Trip.findOneAndUpdate(
    {
      _id: tripId,
      deletedAt: null,
      status: { $nin: ["cancelled"] },
      $expr: {
        $lte: [{ $add: ["$reservedSlots", "$bookedSlots", "$blockedSlots", count] }, "$capacity"],
      },
    },
    { $inc: inc },
    { new: true }
  );
  if (!trip) throw ApiError.conflict("Not enough slots available");
  return trip;
}

async function convertReservedToBooked(tripId, count) {
  const trip = await Trip.findOneAndUpdate(
    { _id: tripId, deletedAt: null, reservedSlots: { $gte: count } },
    { $inc: { reservedSlots: -count, bookedSlots: count } },
    { new: true }
  );
  if (!trip) throw ApiError.conflict("Could not confirm reserved slots");
  return trip;
}

async function releaseSlots(tripId, count, slotState) {
  const inc = slotState === "booked" ? { bookedSlots: -count } : { reservedSlots: -count };
  const trip = await Trip.findOneAndUpdate(
    {
      _id: tripId,
      deletedAt: null,
      ...(slotState === "booked" ? { bookedSlots: { $gte: count } } : { reservedSlots: { $gte: count } }),
    },
    { $inc: inc },
    { new: true }
  );
  if (!trip) throw ApiError.conflict("Could not release slots");
  return trip;
}

async function assertUserExists(id) {
  if (!id) return;
  const user = await User.findOne({ _id: id, deletedAt: null });
  if (!user) throw ApiError.validation({ captainId: "User not found" });
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
  setStatus,
  consumeSlots,
  convertReservedToBooked,
  releaseSlots,
  findTrip,
  assertUserExists,
  tripPnl,
  readiness,
  manifest,
  settlementSummary,
  settle,
};
