const Trip = require("../../models/Trip");
const Booking = require("../../models/Booking");
const TripLocation = require("../../models/TripLocation");
const Ticket = require("../../models/Ticket");
const ApiError = require("../../utils/ApiError");
const { serializeTrip } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const workflow = require("../captain/captain.workflow");
const tripEvents = require("../tripEvents/tripEvent.service");

const ACTIVE = ["ready", "started", "in_progress", "emergency"];
const POPULATE = ["destinationId", "packageId", "captainId", "driverId", "vehicleId"];

function flatten(bookings) {
  const passengers = [];
  bookings.forEach((booking) => {
    (booking.passengers || []).forEach((passenger) => {
      passengers.push({
        id: String(passenger._id),
        bookingId: String(booking._id),
        name: passenger.name,
        phone: passenger.phone || "",
        pickupLocation: passenger.pickupLocation || "",
        dropLocation: passenger.dropLocation || "",
        pickupStopId: passenger.pickupStopId ? String(passenger.pickupStopId) : "",
        dropStopId: passenger.dropStopId ? String(passenger.dropStopId) : "",
        attendanceStatus: passenger.attendanceStatus,
        boardingChecks: passenger.boardingChecks || [],
      });
    });
  });
  return passengers;
}

function parseTime(base, hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  const date = new Date(base);
  date.setHours(h, m, 0, 0);
  return date;
}

function buildAlerts(trip, flow, passengers, openEmergencies) {
  const alerts = [];
  const now = Date.now();
  if (trip.status === "emergency" || openEmergencies > 0) {
    alerts.push({ kind: "emergency", severity: "critical", message: `${openEmergencies || 1} open emergency ticket(s)` });
  }
  if (trip.lastLocation?.at && now - new Date(trip.lastLocation.at).getTime() > 10 * 60 * 1000 && ["started", "in_progress", "emergency"].includes(trip.status)) {
    alerts.push({ kind: "tracking_lost", severity: "warning", message: `No GPS fix for ${Math.round((now - new Date(trip.lastLocation.at).getTime()) / 60000)} min` });
  }
  if (!trip.lastLocation?.at && ["started", "in_progress"].includes(trip.status)) {
    alerts.push({ kind: "tracking_off", severity: "warning", message: "Captain app has not reported a location yet" });
  }
  (trip.checklist || []).forEach((item) => {
    if (item.verificationStatus === "outside_radius") {
      alerts.push({ kind: "outside_radius", severity: "warning", message: `${item.label}: verified ${Math.round(item.distanceMeters || 0)} m away`, checklistItemId: String(item._id) });
    }
  });
  if (flow.step === "boarding" && flow.boarding?.missing?.length) {
    alerts.push({ kind: "missing_passengers", severity: "warning", message: `${flow.boarding.missing.length} passenger(s) not accounted for at ${flow.checklistItem?.label || "stop"}` });
  }
  if (flow.checklistItem?.plannedArrivalTime && ["verify", "boarding"].includes(flow.step) && !flow.checklistItem.arrivedAt) {
    const planned = parseTime(trip.startAt, flow.checklistItem.plannedArrivalTime);
    if (planned && flow.checklistItem.day != null) planned.setDate(planned.getDate() + Math.max(0, (flow.checklistItem.day || 1) - 1));
    if (planned && now - planned.getTime() > 30 * 60 * 1000) {
      alerts.push({ kind: "delayed", severity: "info", message: `${flow.checklistItem.label} running ${Math.round((now - planned.getTime()) / 60000)} min late` });
    }
  }
  if (["scheduled", "assigned"].includes(trip.status) && new Date(trip.startAt).getTime() < now) {
    alerts.push({ kind: "not_started", severity: "warning", message: "Trip start time has passed but the captain has not started" });
  }
  const pendingPickup = passengers.filter((p) => p.attendanceStatus === "pending").length;
  return { alerts, pendingPickup };
}

async function summarizeTrip(tripDoc, bookings, openEmergencies) {
  const trip = tripDoc.toObject ? tripDoc.toObject() : tripDoc;
  const passengers = flatten(bookings);
  const flow = workflow.buildWorkflow(trip, passengers);
  const { alerts, pendingPickup } = buildAlerts(trip, flow, passengers, openEmergencies);
  const serialized = serializeTrip(trip);
  const money = bookings.reduce(
    (acc, booking) => {
      acc.totalPaise += booking.totalPaise || 0;
      acc.paidPaise += booking.paidPaise || 0;
      acc.balancePaise += booking.balancePaise || 0;
      return acc;
    },
    { totalPaise: 0, paidPaise: 0, balancePaise: 0 }
  );
  return {
    ...serialized,
    passengerCount: passengers.length,
    boarded: passengers.filter((p) => ["present", "late"].includes(p.attendanceStatus)).length,
    absent: passengers.filter((p) => p.attendanceStatus === "absent").length,
    pendingPickup,
    workflow: { step: flow.step, nextLabel: flow.nextLabel, progress: flow.progress, currentStop: flow.checklistItem ? { id: flow.checklistItem.id, label: flow.checklistItem.label, kind: flow.checklistItem.kind } : null },
    alerts,
    money,
    openEmergencies,
  };
}

async function board(query = {}) {
  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const horizon = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const filter = notDeleted({
    $or: [{ status: { $in: ACTIVE } }, { status: { $in: ["scheduled", "assigned"] }, startAt: { $gte: dayStart, $lte: horizon } }],
  });
  if (query.scope === "active") {
    filter.$or = undefined;
    filter.status = { $in: ACTIVE };
  }
  Object.keys(filter).forEach((key) => filter[key] === undefined && delete filter[key]);
  const trips = await Trip.find(filter).populate(POPULATE).sort({ startAt: 1 }).lean();
  const ids = trips.map((trip) => trip._id);
  const [bookings, emergencies] = await Promise.all([
    ids.length ? Booking.find(notDeleted({ tripId: { $in: ids }, status: { $nin: ["cancelled", "enquiry"] } })).lean() : [],
    ids.length ? Ticket.aggregate([{ $match: { tripId: { $in: ids }, kind: "emergency", status: { $nin: ["resolved", "closed"] }, deletedAt: null } }, { $group: { _id: "$tripId", count: { $sum: 1 } } }]) : [],
  ]);
  const emergencyMap = new Map(emergencies.map((row) => [String(row._id), row.count]));
  const items = [];
  for (const trip of trips) {
    const tripBookings = bookings.filter((booking) => String(booking.tripId) === String(trip._id));
    items.push(await summarizeTrip(trip, tripBookings, emergencyMap.get(String(trip._id)) || 0));
  }
  const events = await tripEvents.recent({ tripIds: ids, limit: 60 });
  return {
    items,
    events: events.items,
    summary: {
      active: items.filter((trip) => ACTIVE.includes(trip.status)).length,
      upcoming: items.filter((trip) => ["scheduled", "assigned"].includes(trip.status)).length,
      emergencies: items.filter((trip) => trip.status === "emergency" || trip.openEmergencies > 0).length,
      alerts: items.reduce((sum, trip) => sum + trip.alerts.length, 0),
      passengersOnBoard: items.reduce((sum, trip) => sum + trip.boarded, 0),
    },
    generatedAt: now,
  };
}

async function tripDetail(tripId) {
  const trip = await Trip.findOne(notDeleted({ _id: tripId })).populate(POPULATE);
  if (!trip) throw ApiError.notFound("Trip not found");
  const [bookings, openEmergencies, track, events] = await Promise.all([
    Booking.find(notDeleted({ tripId: trip._id, status: { $nin: ["cancelled", "enquiry"] } })).populate("customerId").lean(),
    Ticket.countDocuments({ tripId: trip._id, kind: "emergency", status: { $nin: ["resolved", "closed"] }, deletedAt: null }),
    TripLocation.find({ tripId: trip._id }).sort({ at: 1 }).limit(2000).lean(),
    tripEvents.list(trip._id, { limit: 200 }),
  ]);
  const summary = await summarizeTrip(trip, bookings, openEmergencies);
  return {
    trip: summary,
    passengers: flatten(bookings).map((passenger) => ({ ...passenger, boardingChecks: undefined })),
    track: track.map((point) => ({ lat: point.lat, lng: point.lng, at: point.at, speed: point.speed })),
    events: events.items,
  };
}

async function track(tripId, query = {}) {
  const filter = { tripId };
  if (query.since) filter.at = { $gt: new Date(query.since) };
  const points = await TripLocation.find(filter).sort({ at: 1 }).limit(5000).lean();
  return { items: points.map((point) => ({ lat: point.lat, lng: point.lng, accuracy: point.accuracy, speed: point.speed, heading: point.heading, at: point.at })) };
}

module.exports = { board, tripDetail, track, summarizeTrip };
