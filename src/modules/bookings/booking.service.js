const Booking = require("../../models/Booking");
const Customer = require("../../models/Customer");
const Lead = require("../../models/Lead");
const Rating = require("../../models/Rating");
const Commission = require("../../models/Commission");
const Employee = require("../../models/Employee");
const Settings = require("../../models/Settings");
const ApiError = require("../../utils/ApiError");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { serializeBooking, serializeRating } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const auditService = require("../audit/audit.service");
const tripService = require("../trips/trip.service");

const POPULATE = ["customerId", "tripId", "packageId", "salespersonId"];

function computeTotals(booking) {
  const total = Math.max(0, (booking.pricePaise || 0) - (booking.discountPaise || 0) + (booking.taxPaise || 0));
  const succeeded = (booking.payments || [])
    .filter((payment) => payment.status === "succeeded")
    .reduce((sum, payment) => sum + payment.amountPaise, 0);
  const markedRefunded = (booking.payments || [])
    .filter((payment) => payment.status === "refunded")
    .reduce((sum, payment) => sum + payment.amountPaise, 0);
  const refundedPaise = booking.refundedPaise || 0;
  const unmarkedRefund = Math.max(0, refundedPaise - markedRefunded);
  const paid = Math.max(0, succeeded - unmarkedRefund);
  booking.totalPaise = total;
  booking.paidPaise = paid;
  const terminal = ["cancelled", "refunded"].includes(booking.status);
  booking.balancePaise = terminal ? 0 : Math.max(0, total - paid);
  if (["cancelled", "refunded", "completed", "enquiry"].includes(booking.status)) return;
  if (paid <= 0 && booking.status === "tentative") return;
  if (paid <= 0) booking.status = booking.status === "enquiry" ? "enquiry" : "confirmed";
  else if (paid < total) booking.status = "partially_paid";
  else booking.status = "fully_paid";
}

async function findBooking(id) {
  const booking = await Booking.findOne(notDeleted({ _id: id })).populate(POPULATE);
  if (!booking) throw ApiError.notFound("Booking not found");
  return booking;
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const sort = parseSort(query.sort, ["createdAt", "status", "code"]);
  const filter = notDeleted();
  if (query.status) filter.status = query.status;
  if (query.tripId) filter.tripId = query.tripId;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.search) {
    filter.$or = [{ code: { $regex: query.search, $options: "i" } }, { notes: { $regex: query.search, $options: "i" } }];
  }
  const [items, total] = await Promise.all([
    Booking.find(filter).populate(POPULATE).sort(sort).skip(skip).limit(limit).lean(),
    Booking.countDocuments(filter),
  ]);
  return { items: items.map(serializeBooking), pagination: paginationMeta({ page, limit, total }) };
}

async function getById(id) {
  const booking = await findBooking(id);
  const rating = await Rating.findOne({ bookingId: booking._id }).lean();
  return serializeBooking({ ...booking.toObject(), rating: rating ? serializeRating(rating) : null });
}

async function create(payload, actor, req) {
  const customer = await Customer.findOne(notDeleted({ _id: payload.customerId }));
  if (!customer) throw ApiError.validation({ customerId: "Customer not found" });
  await tripService.findTrip(payload.tripId);

  const passengers = payload.passengers || [];
  const passengerCount = payload.passengerCount || passengers.length;
  if (passengerCount < 1) throw ApiError.validation({ passengerCount: "At least one passenger is required" });
  if (passengers.length && passengers.length !== passengerCount) {
    throw ApiError.validation({ passengers: "Passenger count must match the passenger list" });
  }

  const status = payload.status || "tentative";
  const mode = ["confirmed", "partially_paid", "fully_paid"].includes(status) ? "booked" : "reserved";
  await tripService.consumeSlots(payload.tripId, passengerCount, mode);

  const booking = await Booking.create({
    ...payload,
    code: await nextCode("CWB-BKG"),
    passengerCount,
    passengers,
    salespersonId: payload.salespersonId || actor?._id,
    slotState: mode,
    payments: [],
    paidPaise: 0,
  });
  computeTotals(booking);
  await booking.save();

  if (payload.leadId) {
    await Lead.updateOne({ _id: payload.leadId }, { $set: { status: "booked", customerId: customer._id, bookingId: booking._id } });
  }

  await auditService.log({ actor, action: "create", module: "bookings", resourceType: "Booking", resourceId: booking._id, req });
  return getById(booking._id);
}

async function update(id, payload, actor, req) {
  const booking = await findBooking(id);
  if (booking.status === "cancelled") throw ApiError.conflict("Cancelled bookings cannot be edited");
  if (payload.passengers) {
    if (payload.passengers.length !== booking.passengerCount) {
      throw ApiError.validation({ passengers: "Passenger count must match allocated slots. Cancel and rebook to change party size." });
    }
    booking.passengers = payload.passengers;
  }
  ["notes", "discountPaise", "taxPaise", "pricePaise", "packageId"].forEach((field) => {
    if (payload[field] !== undefined) booking[field] = payload[field];
  });
  computeTotals(booking);
  await booking.save();
  await auditService.log({ actor, action: "update", module: "bookings", resourceType: "Booking", resourceId: booking._id, req, metadata: payload });
  return getById(booking._id);
}

async function confirm(id, actor, req) {
  const booking = await findBooking(id);
  if (booking.status === "cancelled") throw ApiError.conflict("Cancelled booking");
  if (booking.slotState === "reserved") {
    await tripService.convertReservedToBooked(booking.tripId, booking.passengerCount);
    booking.slotState = "booked";
  }
  if (booking.status === "tentative" || booking.status === "enquiry") booking.status = "confirmed";
  computeTotals(booking);
  await booking.save();
  await auditService.log({ actor, action: "confirm", module: "bookings", resourceType: "Booking", resourceId: booking._id, req });
  return getById(booking._id);
}

async function addPayment(id, payload, actor, req) {
  const booking = await findBooking(id);
  if (["cancelled", "refunded"].includes(booking.status)) throw ApiError.conflict("Cannot take payment on this booking");
  computeTotals(booking);
  const remaining = booking.balancePaise;
  if (payload.amountPaise > remaining && !payload.override) {
    throw ApiError.validation({ amountPaise: "Payment cannot exceed remaining balance" });
  }
  if (booking.slotState === "reserved") {
    await tripService.convertReservedToBooked(booking.tripId, booking.passengerCount);
    booking.slotState = "booked";
  }
  booking.payments.push({
    code: await nextCode("CWB-PAY"),
    stage: payload.stage || "other",
    amountPaise: payload.amountPaise,
    method: payload.method || "cash",
    reference: payload.reference || "",
    status: "succeeded",
    collectedBy: actor?._id,
    paidAt: payload.paidAt || new Date(),
    notes: payload.notes || "",
  });
  computeTotals(booking);
  await booking.save();
  if (booking.status === "fully_paid") await ensureCommission(booking);
  await auditService.log({
    actor,
    action: "payment",
    module: "bookings",
    resourceType: "Booking",
    resourceId: booking._id,
    req,
    metadata: { amountPaise: payload.amountPaise, stage: payload.stage },
  });
  return getById(booking._id);
}

async function cancel(id, payload, actor, req) {
  const booking = await findBooking(id);
  if (booking.status === "cancelled") throw ApiError.conflict("Booking already cancelled");
  if (booking.slotState !== "released") {
    await tripService.releaseSlots(booking.tripId, booking.passengerCount, booking.slotState);
    booking.slotState = "released";
  }
  booking.status = "cancelled";
  booking.cancelledAt = new Date();
  booking.cancelledBy = actor?._id;
  booking.cancelReason = payload?.reason || "";
  await booking.save();
  await auditService.log({
    actor,
    action: "cancel",
    module: "bookings",
    resourceType: "Booking",
    resourceId: booking._id,
    req,
    metadata: { reason: booking.cancelReason },
  });
  return getById(booking._id);
}

async function listPayments(query) {
  const { page, limit } = parsePagination(query);
  const filter = notDeleted();
  if (query.status) filter.status = query.status;
  const bookings = await Booking.find(filter).populate(["customerId", "tripId"]).sort({ createdAt: -1 }).lean();
  const rows = [];
  bookings.forEach((booking) => {
    (booking.payments || []).forEach((payment) => {
      rows.push({
        ...payment,
        bookingId: String(booking._id),
        bookingCode: booking.code,
        customer: booking.customerId,
        trip: booking.tripId,
      });
    });
  });
  const total = rows.length;
  const items = rows.slice((page - 1) * limit, page * limit).map((row) => ({
    id: String(row._id),
    code: row.code,
    stage: row.stage,
    amountPaise: row.amountPaise,
    method: row.method,
    reference: row.reference || "",
    status: row.status,
    paidAt: row.paidAt,
    bookingId: row.bookingId,
    bookingCode: row.bookingCode,
    customerName: row.customer?.name || "",
    tripName: row.trip?.name || "",
  }));
  return { items, pagination: paginationMeta({ page, limit, total }) };
}

async function complete(id, actor, req) {
  const booking = await findBooking(id);
  if (booking.status === "cancelled" || booking.status === "refunded") {
    throw ApiError.conflict("Cannot complete a cancelled or refunded booking");
  }
  booking.status = "completed";
  booking.completedAt = new Date();
  booking.completedBy = actor?._id;
  computeTotals(booking);
  await booking.save();
  await ensureCommission(booking);
  await auditService.log({ actor, action: "complete", module: "bookings", resourceType: "Booking", resourceId: booking._id, req });
  return getById(booking._id);
}

async function ensureCommission(booking) {
  const salespersonId = booking.salespersonId?._id || booking.salespersonId;
  if (!salespersonId) return null;
  const existing = await Commission.findOne({ bookingId: booking._id });
  if (existing) return existing;
  const settings = await Settings.findOne({ key: "app" }).lean();
  const rateBps = settings?.commissionRateBps ?? 200;
  computeTotals(booking);
  const amountPaise = Math.round(((booking.paidPaise || 0) * rateBps) / 10000);
  const employee = await Employee.findOne(notDeleted({ userId: salespersonId }));
  try {
    return await Commission.create({
      bookingId: booking._id,
      salespersonId,
      employeeId: employee?._id || null,
      amountPaise,
      rateBps,
    });
  } catch (err) {
    if (err?.code === 11000) return Commission.findOne({ bookingId: booking._id });
    throw err;
  }
}

async function addRating(id, payload, actor, req) {
  const booking = await findBooking(id);
  if (booking.status !== "completed") {
    throw ApiError.validation({ status: "Rating is only allowed on completed bookings" });
  }
  const existing = await Rating.findOne({ bookingId: booking._id });
  if (existing) throw ApiError.conflict("This booking already has a rating");
  const rating = await Rating.create({
    bookingId: booking._id,
    customerId: booking.customerId._id || booking.customerId,
    tripId: booking.tripId._id || booking.tripId,
    stars: payload.stars,
    comment: payload.comment || "",
    createdBy: actor?._id,
  });
  await auditService.log({
    actor,
    action: "create",
    module: "ratings",
    resourceType: "Rating",
    resourceId: rating._id,
    req,
    metadata: { bookingId: String(booking._id), stars: payload.stars },
  });
  return getById(booking._id);
}

module.exports = {
  list,
  getById,
  create,
  update,
  confirm,
  addPayment,
  cancel,
  complete,
  addRating,
  ensureCommission,
  listPayments,
  findBooking,
  computeTotals,
};
