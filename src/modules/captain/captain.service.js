const Booking = require("../../models/Booking");
const Trip = require("../../models/Trip");
const Expense = require("../../models/Expense");
const SyncEvent = require("../../models/SyncEvent");
const ApiError = require("../../utils/ApiError");
const { haversineMeters, verificationStatus } = require("../../utils/geo");
const { serializeTrip, serializeExpense } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const expenseService = require("../expenses/expense.service");
const ticketService = require("../tickets/ticket.service");

function isAssigned(trip, userId) {
  const id = String(userId);
  return String(trip.captainId?._id || trip.captainId || "") === id || String(trip.driverId?._id || trip.driverId || "") === id;
}

async function assignedTrips(user, query = {}) {
  const filter = notDeleted({
    $or: [{ captainId: user._id }, { driverId: user._id }],
  });
  if (query.status) filter.status = query.status;
  const trips = await Trip.find(filter).populate(["destinationId", "packageId", "captainId", "driverId"]).sort({ startAt: 1 }).lean();
  return trips.map(serializeTrip);
}

async function requireAssignedTrip(user, tripId) {
  const trip = await Trip.findOne(notDeleted({ _id: tripId })).populate(["destinationId", "packageId", "captainId", "driverId"]);
  if (!trip) throw ApiError.notFound("Trip not found");
  if (!isAssigned(trip, user._id)) throw ApiError.forbidden("You are not assigned to this trip");
  return trip;
}

async function tripDetail(user, tripId) {
  const trip = await requireAssignedTrip(user, tripId);
  const bookings = await Booking.find(
    notDeleted({ tripId, status: { $nin: ["cancelled", "enquiry"] } })
  )
    .populate("customerId")
    .lean();
  const passengers = [];
  bookings.forEach((booking) => {
    (booking.passengers || []).forEach((passenger) => {
      passengers.push({
        ...passenger,
        id: String(passenger._id),
        bookingId: String(booking._id),
        bookingCode: booking.code,
        customerName: booking.customerId?.name || "",
      });
    });
  });
  const expenses = await Expense.find(notDeleted({ tripId })).sort({ createdAt: -1 }).lean();
  return {
    trip: serializeTrip(trip.toObject()),
    passengers: passengers.map((passenger) => ({
      id: passenger.id,
      bookingId: passenger.bookingId,
      bookingCode: passenger.bookingCode,
      name: passenger.name,
      age: passenger.age,
      gender: passenger.gender,
      phone: passenger.phone,
      emergencyContact: passenger.emergencyContact,
      pickupLocation: passenger.pickupLocation,
      specialRequirements: passenger.specialRequirements,
      attendanceStatus: passenger.attendanceStatus,
    })),
    expenses: expenses.map(serializeExpense),
  };
}

async function markAttendance(user, tripId, payload) {
  const trip = await requireAssignedTrip(user, tripId);
  const booking = await Booking.findOne(notDeleted({ _id: payload.bookingId, tripId: trip._id }));
  if (!booking) throw ApiError.notFound("Booking not found on this trip");
  const passenger = booking.passengers.id(payload.passengerId);
  if (!passenger) throw ApiError.notFound("Passenger not found");
  passenger.attendanceStatus = payload.status;
  passenger.attendanceAt = new Date();
  passenger.attendanceMethod = payload.method || "manual";
  passenger.attendanceBy = user._id;
  if (payload.lat != null) passenger.attendanceLat = payload.lat;
  if (payload.lng != null) passenger.attendanceLng = payload.lng;
  await booking.save();
  return { passengerId: String(passenger._id), attendanceStatus: passenger.attendanceStatus };
}

async function verifyChecklist(user, tripId, itemId, payload) {
  const trip = await requireAssignedTrip(user, tripId);
  const item = trip.checklist.id(itemId);
  if (!item) throw ApiError.notFound("Checklist item not found");
  const expected = { lat: item.expectedLat, lng: item.expectedLng };
  const actual = { lat: payload.lat, lng: payload.lng };
  const distance = haversineMeters(expected, actual);
  item.status = "completed";
  item.lat = payload.lat;
  item.lng = payload.lng;
  item.gpsAccuracy = payload.accuracy ?? null;
  item.distanceMeters = distance;
  item.imageUrl = payload.imageUrl || item.imageUrl;
  item.notes = payload.notes || "";
  item.verifiedAt = new Date();
  item.verifiedBy = user._id;
  item.verificationStatus = verificationStatus(distance, item.radiusMeters || 250, payload.accuracy);
  await trip.save();
  return serializeTrip(trip.toObject()).checklist.find((entry) => entry.id === String(item._id));
}

async function addExpense(user, tripId, payload, req) {
  await requireAssignedTrip(user, tripId);
  return expenseService.create({ ...payload, tripId, kind: "trip", status: "submitted", submittedBy: user._id }, user, req);
}

async function addEmergency(user, tripId, payload, req) {
  await requireAssignedTrip(user, tripId);
  return ticketService.create(
    {
      ...payload,
      tripId,
      kind: "emergency",
      title: payload.title || "Emergency",
      priority: payload.priority || "critical",
    },
    user,
    req
  );
}

async function dashboard(user) {
  const trips = await assignedTrips(user);
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const today = trips.filter((trip) => trip.startAt && new Date(trip.startAt) <= end && new Date(trip.endAt) >= start);
  const active = trips.filter((trip) => ["started", "in_progress", "ready", "emergency"].includes(trip.status));
  const upcoming = trips.filter((trip) => ["scheduled", "assigned", "ready"].includes(trip.status) && new Date(trip.startAt) > now);
  const completed = trips.filter((trip) => trip.status === "completed");
  const pendingChecklist = today.reduce(
    (sum, trip) => sum + (trip.checklist || []).filter((item) => item.status === "pending").length,
    0
  );
  return {
    today,
    upcoming,
    active,
    completed,
    passengerCount: 0,
    pendingChecklist,
    pendingExpenses: await Expense.countDocuments(notDeleted({ submittedBy: user._id, status: { $in: ["created", "submitted"] } })),
  };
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
      else if (item.type === "checklist") result = await verifyChecklist(user, item.tripId, item.payload?.itemId, item.payload || {});
      else if (item.type === "expense") result = await addExpense(user, item.tripId, item.payload || {}, req);
      else if (item.type === "emergency") result = await addEmergency(user, item.tripId, item.payload || {}, req);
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
  markAttendance,
  verifyChecklist,
  addExpense,
  addEmergency,
  dashboard,
  sync,
  requireAssignedTrip,
};
