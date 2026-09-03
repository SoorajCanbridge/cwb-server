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
const { notify } = require("../notifications/dispatcher");

const POPULATE = ["customerId", "tripId", "packageId", "salespersonId"];

function computeTotals(booking) {
  const charges = (booking.charges || []).filter((charge) => charge.status !== "waived").reduce((sum, charge) => sum + (charge.amountPaise || 0), 0);
  booking.chargesPaise = charges;
  const total = Math.max(0, (booking.pricePaise || 0) - (booking.discountPaise || 0) + (booking.taxPaise || 0) + charges);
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
  if (query.leadId) filter.leadId = query.leadId;
  if (query.quotationId) filter.quotationId = query.quotationId;
  if (query.pendingPayments === "1") filter["payments.status"] = "pending";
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

  let holdExpiresAt = payload.holdExpiresAt || null;
  if (status === "tentative" && !holdExpiresAt) {
    const settings = await Settings.findOne({ key: "app" }).select("bookingHoldHours").lean();
    const hours = settings?.bookingHoldHours ?? 48;
    holdExpiresAt = hours > 0 ? new Date(Date.now() + hours * 60 * 60 * 1000) : null;
  }

  const booking = await Booking.create({
    ...payload,
    code: await nextCode("CWB-BKG"),
    passengerCount,
    passengers,
    salespersonId: payload.salespersonId || actor?._id,
    slotState: mode,
    payments: [],
    charges: [],
    paidPaise: 0,
    holdExpiresAt: status === "tentative" ? holdExpiresAt : null,
  });
  computeTotals(booking);
  await booking.save();

  if (payload.leadId) {
    await Lead.updateOne({ _id: payload.leadId }, { $set: { status: "booked", customerId: customer._id, bookingId: booking._id } });
  }

  await auditService.log({ actor, action: "create", module: "bookings", resourceType: "Booking", resourceId: booking._id, req });
  if (mode === "booked") {
    const trip = await tripService.findTrip(payload.tripId).catch(() => null);
    await notify("booking.confirmed", { booking, customer, trip });
  }
  return getById(booking._id);
}

async function update(id, payload, actor, req) {
  const booking = await findBooking(id);
  if (booking.status === "cancelled") throw ApiError.conflict("Cancelled bookings cannot be edited");
  if (payload.passengers) {
    if (payload.passengers.length !== booking.passengerCount) {
      throw ApiError.validation({ passengers: "Passenger count must match allocated slots. Cancel and rebook to change party size." });
    }
    // Preserve attendance / boarding history for passengers that already exist (matched by id).
    booking.passengers = payload.passengers.map((incoming) => {
      const existing = incoming.id ? booking.passengers.id(incoming.id) : null;
      const { id, ...fields } = incoming;
      if (!existing) return fields;
      const kept = existing.toObject();
      return { ...kept, ...fields, _id: kept._id, pickupStopId: fields.pickupStopId || kept.pickupStopId || null, dropStopId: fields.dropStopId || kept.dropStopId || null };
    });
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
  booking.holdExpiresAt = null;
  computeTotals(booking);
  await booking.save();
  await auditService.log({ actor, action: "confirm", module: "bookings", resourceType: "Booking", resourceId: booking._id, req });
  await notify("booking.confirmed", { booking, customer: booking.customerId, trip: booking.tripId });
  return getById(booking._id);
}

async function bookSlotsIfReserved(booking) {
  if (booking.slotState === "reserved") {
    await tripService.convertReservedToBooked(booking.tripId?._id || booking.tripId, booking.passengerCount);
    booking.slotState = "booked";
    booking.holdExpiresAt = null;
  }
}

async function addPayment(id, payload, actor, req) {
  const booking = await findBooking(id);
  if (["cancelled", "refunded"].includes(booking.status)) throw ApiError.conflict("Cannot take payment on this booking");
  computeTotals(booking);
  const remaining = booking.balancePaise;
  if (payload.amountPaise > remaining && !payload.override) {
    throw ApiError.validation({ amountPaise: "Payment cannot exceed remaining balance" });
  }
  const status = payload.status || "succeeded";
  if (status === "succeeded") await bookSlotsIfReserved(booking);
  const wasTentative = booking.status === "tentative";
  const payment = {
    code: await nextCode("CWB-PAY"),
    stage: payload.stage || "other",
    amountPaise: payload.amountPaise,
    method: payload.method || "cash",
    reference: payload.reference || "",
    status,
    source: payload.source || "office",
    payerName: payload.payerName || "",
    screenshotUrl: payload.screenshotUrl || "",
    tripId: payload.tripId || booking.tripId?._id || booking.tripId || null,
    collectedBy: actor?._id || null,
    paidAt: payload.paidAt || new Date(),
    notes: payload.notes || "",
  };
  booking.payments.push(payment);
  computeTotals(booking);
  await booking.save();
  const saved = booking.payments[booking.payments.length - 1];
  if (booking.status === "fully_paid") await ensureCommission(booking);
  await auditService.log({
    actor,
    action: status === "pending" ? "payment_claim" : "payment",
    module: "bookings",
    resourceType: "Booking",
    resourceId: booking._id,
    req,
    metadata: { amountPaise: payload.amountPaise, stage: payload.stage, method: payment.method, status, source: payment.source },
  });
  if (status === "pending") {
    await notify("payment.claimed", { booking, payment: saved });
  } else if (payload.source === "captain") {
    await notify("payment.collected", { booking, payment: saved, trip: booking.tripId });
  } else if (wasTentative && booking.status !== "tentative") {
    await notify("booking.confirmed", { booking, customer: booking.customerId, trip: booking.tripId });
  }
  return getById(booking._id);
}

/** Customer / captain reported payment that the office must verify before it counts. */
async function claimPayment(id, payload, actor, req) {
  return addPayment(
    id,
    {
      amountPaise: payload.amountPaise,
      stage: payload.stage || "other",
      method: payload.method || "upi",
      reference: payload.reference || payload.utr || "",
      payerName: payload.payerName || "",
      screenshotUrl: payload.screenshotUrl || "",
      notes: payload.notes || "",
      source: payload.source || "customer",
      tripId: payload.tripId,
      status: "pending",
      override: true,
    },
    actor,
    req
  );
}

async function verifyPayment(id, paymentId, payload = {}, actor, req) {
  const booking = await findBooking(id);
  const payment = booking.payments.id(paymentId);
  if (!payment) throw ApiError.notFound("Payment not found");
  if (payment.status !== "pending") throw ApiError.conflict(`Payment is already ${payment.status}`);
  computeTotals(booking);
  if (payment.amountPaise > booking.balancePaise && !payload.override) {
    throw ApiError.validation({ amountPaise: "Verified amount exceeds remaining balance" });
  }
  await bookSlotsIfReserved(booking);
  payment.status = "succeeded";
  payment.verifiedBy = actor?._id || null;
  payment.verifiedAt = new Date();
  if (payload.reference) payment.reference = payload.reference;
  if (payload.notes) payment.notes = payload.notes;
  computeTotals(booking);
  await booking.save();
  if (booking.status === "fully_paid") await ensureCommission(booking);
  await auditService.log({ actor, action: "payment_verify", module: "bookings", resourceType: "Booking", resourceId: booking._id, req, metadata: { paymentId: String(paymentId), amountPaise: payment.amountPaise } });
  await notify("payment.verified", { booking, payment, customer: booking.customerId });
  return getById(booking._id);
}

async function rejectPayment(id, paymentId, payload = {}, actor, req) {
  const booking = await findBooking(id);
  const payment = booking.payments.id(paymentId);
  if (!payment) throw ApiError.notFound("Payment not found");
  if (payment.status !== "pending") throw ApiError.conflict(`Payment is already ${payment.status}`);
  payment.status = "failed";
  payment.verifiedBy = actor?._id || null;
  payment.verifiedAt = new Date();
  payment.rejectReason = payload.reason || "";
  computeTotals(booking);
  await booking.save();
  await auditService.log({ actor, action: "payment_reject", module: "bookings", resourceType: "Booking", resourceId: booking._id, req, metadata: { paymentId: String(paymentId), reason: payload.reason } });
  await notify("payment.rejected", { booking, payment, customer: booking.customerId });
  return getById(booking._id);
}

/** Extra charge raised during the trip (damage, add-on activity, upgrade). Increases the balance. */
async function addCharge(id, payload, actor, req) {
  const booking = await findBooking(id);
  if (["cancelled", "refunded"].includes(booking.status)) throw ApiError.conflict("Cannot add charges to this booking");
  booking.charges.push({
    code: await nextCode("CWB-CHG"),
    label: payload.label,
    amountPaise: payload.amountPaise,
    reason: payload.reason || "",
    imageUrl: payload.imageUrl || "",
    addedBy: actor?._id || null,
    addedAt: new Date(),
  });
  if (booking.status === "fully_paid") booking.status = "partially_paid";
  computeTotals(booking);
  await booking.save();
  const charge = booking.charges[booking.charges.length - 1];
  await auditService.log({ actor, action: "charge", module: "bookings", resourceType: "Booking", resourceId: booking._id, req, metadata: { label: payload.label, amountPaise: payload.amountPaise } });
  return { booking: await getById(booking._id), charge };
}

async function waiveCharge(id, chargeId, payload = {}, actor, req) {
  const booking = await findBooking(id);
  const charge = booking.charges.id(chargeId);
  if (!charge) throw ApiError.notFound("Charge not found");
  charge.status = "waived";
  if (payload.reason) charge.reason = `${charge.reason ? `${charge.reason} · ` : ""}Waived: ${payload.reason}`;
  computeTotals(booking);
  await booking.save();
  await auditService.log({ actor, action: "charge_waive", module: "bookings", resourceType: "Booking", resourceId: booking._id, req, metadata: { chargeId: String(chargeId) } });
  return getById(booking._id);
}

/** Assign passengers to pickup / drop stops of the trip (multi-point pickup plans). */
async function assignStops(id, payload, actor, req) {
  const booking = await findBooking(id);
  const trip = await tripService.findTrip(booking.tripId?._id || booking.tripId);
  const stopIds = new Set((trip.checklist || []).map((item) => String(item._id)));
  for (const row of payload.assignments || []) {
    const passenger = booking.passengers.id(row.passengerId);
    if (!passenger) throw ApiError.notFound(`Passenger ${row.passengerId} not found`);
    if (row.pickupStopId !== undefined) {
      if (row.pickupStopId && !stopIds.has(String(row.pickupStopId))) throw ApiError.validation({ pickupStopId: "Stop does not belong to this trip" });
      passenger.pickupStopId = row.pickupStopId || null;
      const stop = row.pickupStopId ? trip.checklist.id(row.pickupStopId) : null;
      if (stop) passenger.pickupLocation = stop.label;
    }
    if (row.dropStopId !== undefined) {
      if (row.dropStopId && !stopIds.has(String(row.dropStopId))) throw ApiError.validation({ dropStopId: "Stop does not belong to this trip" });
      passenger.dropStopId = row.dropStopId || null;
      const stop = row.dropStopId ? trip.checklist.id(row.dropStopId) : null;
      if (stop) passenger.dropLocation = stop.label;
    }
    if (row.pickupLocation !== undefined) passenger.pickupLocation = row.pickupLocation;
    if (row.dropLocation !== undefined) passenger.dropLocation = row.dropLocation;
  }
  await booking.save();
  await auditService.log({ actor, action: "assign_stops", module: "bookings", resourceType: "Booking", resourceId: booking._id, req });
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
  if (query.bookingStatus) filter.status = query.bookingStatus;
  if (query.status) filter["payments.status"] = query.status;
  if (query.tripId) filter.tripId = query.tripId;
  const bookings = await Booking.find(filter).populate(["customerId", "tripId", "payments.collectedBy", "payments.verifiedBy"]).sort({ createdAt: -1 }).lean();
  const rows = [];
  bookings.forEach((booking) => {
    (booking.payments || []).forEach((payment) => {
      if (query.status && payment.status !== query.status) return;
      if (query.source && payment.source !== query.source) return;
      rows.push({
        ...payment,
        bookingId: String(booking._id),
        bookingCode: booking.code,
        bookingStatus: booking.status,
        balancePaise: booking.balancePaise,
        customer: booking.customerId,
        trip: booking.tripId,
      });
    });
  });
  rows.sort((a, b) => new Date(b.paidAt || b.createdAt) - new Date(a.paidAt || a.createdAt));
  const total = rows.length;
  const pendingPaise = rows.filter((row) => row.status === "pending").reduce((sum, row) => sum + row.amountPaise, 0);
  const items = rows.slice((page - 1) * limit, page * limit).map((row) => ({
    id: String(row._id),
    code: row.code,
    stage: row.stage,
    amountPaise: row.amountPaise,
    method: row.method,
    reference: row.reference || "",
    status: row.status,
    source: row.source || "office",
    payerName: row.payerName || "",
    screenshotUrl: row.screenshotUrl || "",
    collectedBy: row.collectedBy && row.collectedBy.name ? { id: String(row.collectedBy._id), name: row.collectedBy.name } : null,
    verifiedBy: row.verifiedBy && row.verifiedBy.name ? { id: String(row.verifiedBy._id), name: row.verifiedBy.name } : null,
    verifiedAt: row.verifiedAt,
    rejectReason: row.rejectReason || "",
    paidAt: row.paidAt,
    bookingId: row.bookingId,
    bookingCode: row.bookingCode,
    bookingStatus: row.bookingStatus,
    balancePaise: row.balancePaise,
    customerName: row.customer?.name || "",
    customerPhone: row.customer?.phone || "",
    tripName: row.trip?.name || "",
    tripId: row.trip ? String(row.trip._id) : "",
  }));
  return { items, pagination: paginationMeta({ page, limit, total }), summary: { pendingCount: rows.filter((row) => row.status === "pending").length, pendingPaise } };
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

// ---------- Public rating link (no auth; booking id acts as the token in the WhatsApp/email message) ----------

async function publicRatingInfo(bookingId) {
  const booking = await Booking.findOne(notDeleted({ _id: bookingId })).populate(["customerId", "tripId"]).lean();
  if (!booking) throw ApiError.notFound("Booking not found");
  const [rating, settings] = await Promise.all([Rating.findOne({ bookingId: booking._id }).lean(), Settings.findOne({ key: "app" }).lean()]);
  return {
    bookingId: String(booking._id),
    code: booking.code,
    status: booking.status,
    canRate: booking.status === "completed" && !rating,
    rated: rating ? { stars: rating.stars, comment: rating.comment, at: rating.createdAt } : null,
    customerName: booking.customerId?.name ? String(booking.customerId.name).split(" ")[0] : "",
    trip: booking.tripId ? { name: booking.tripId.name, startAt: booking.tripId.startAt, endAt: booking.tripId.endAt } : null,
    company: { name: settings?.name || "", phone: settings?.phone || "", logoUrl: settings?.logoUrl || "" },
  };
}

async function publicRate(bookingId, payload, req) {
  const booking = await Booking.findOne(notDeleted({ _id: bookingId }));
  if (!booking) throw ApiError.notFound("Booking not found");
  if (booking.status !== "completed") throw ApiError.conflict("Feedback opens once the trip is completed");
  if (await Rating.findOne({ bookingId: booking._id })) throw ApiError.conflict("Thanks, this trip has already been rated");
  const rating = await Rating.create({ bookingId: booking._id, customerId: booking.customerId, tripId: booking.tripId, stars: payload.stars, comment: payload.comment || "" });
  await auditService.log({ actor: null, action: "create", module: "ratings", resourceType: "Rating", resourceId: rating._id, req, metadata: { bookingId: String(booking._id), stars: payload.stars, source: "public" } });
  if (booking.tripId) {
    const tripEvents = require("../tripEvents/tripEvent.service");
    await tripEvents.record(booking.tripId, { type: "note", title: `Customer rating ${payload.stars}/5 · ${booking.code}`, body: payload.comment || "", bookingId: booking._id, severity: payload.stars <= 2 ? "warning" : "info" }, null);
  }
  return publicRatingInfo(bookingId);
}

module.exports = {
  list,
  getById,
  create,
  update,
  confirm,
  addPayment,
  claimPayment,
  verifyPayment,
  rejectPayment,
  addCharge,
  waiveCharge,
  assignStops,
  cancel,
  complete,
  addRating,
  publicRatingInfo,
  publicRate,
  ensureCommission,
  listPayments,
  findBooking,
  computeTotals,
};
