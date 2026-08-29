const Trip = require("../../models/Trip");
const User = require("../../models/User");
const Vehicle = require("../../models/Vehicle");
const Booking = require("../../models/Booking");
const Expense = require("../../models/Expense");
const Refund = require("../../models/Refund");
const ApiError = require("../../utils/ApiError");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { serializeTrip } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const auditService = require("../audit/audit.service");

const POPULATE = ["packageId", "destinationId", "captainId", "driverId", "vehicleId"];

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

async function create(payload, actor, req) {
  if (new Date(payload.endAt) <= new Date(payload.startAt)) {
    throw ApiError.validation({ endAt: "End must be after start" });
  }
  payload = await applyVehicleSnapshot(payload);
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

async function setStatus(id, status, actor, req) {
  const trip = await findTrip(id);
  trip.status = status;
  await trip.save();
  await auditService.log({ actor, action: "status", module: "trips", resourceType: "Trip", resourceId: trip._id, req, metadata: { status } });
  return getById(trip._id);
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
};
