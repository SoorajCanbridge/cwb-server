const Refund = require("../../models/Refund");
const Invoice = require("../../models/Invoice");
const ApiError = require("../../utils/ApiError");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { serializeRefund } = require("../../utils/erpSerializers");
const auditService = require("../audit/audit.service");
const bookingService = require("../bookings/booking.service");

const POPULATE = ["bookingId", "requestedBy", "approvedBy", "processedBy"];

function alreadyRefundedPaise(booking) {
  return booking.refundedPaise || 0;
}

async function pendingRefundPaise(bookingId, excludeId) {
  const filter = {
    bookingId,
    status: { $in: ["requested", "approved"] },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  const rows = await Refund.aggregate([{ $match: filter }, { $group: { _id: null, total: { $sum: "$amountPaise" } } }]);
  return rows[0]?.total || 0;
}

async function availableRefundPaise(booking, excludeId) {
  bookingService.computeTotals(booking);
  const pending = await pendingRefundPaise(booking._id, excludeId);
  return Math.max(0, (booking.paidPaise || 0) - pending);
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const sort = parseSort(query.sort, ["createdAt", "status", "code"]);
  const filter = {};
  if (query.bookingId) filter.bookingId = query.bookingId;
  if (query.status) filter.status = query.status;
  const [items, total] = await Promise.all([
    Refund.find(filter).populate(POPULATE).sort(sort).skip(skip).limit(limit).lean(),
    Refund.countDocuments(filter),
  ]);
  return { items: items.map(serializeRefund), pagination: paginationMeta({ page, limit, total }) };
}

async function getById(id) {
  const refund = await Refund.findById(id).populate(POPULATE).lean();
  if (!refund) throw ApiError.notFound("Refund not found");
  return serializeRefund(refund);
}

async function createForBooking(bookingId, payload, actor, req) {
  const booking = await bookingService.findBooking(bookingId);
  const available = await availableRefundPaise(booking);
  if (!payload.amountPaise || payload.amountPaise > available) {
    throw ApiError.validation({ amountPaise: "Refund cannot exceed paid amount minus already refunded" });
  }
  const refund = await Refund.create({
    code: await nextCode("CWB-REF"),
    bookingId: booking._id,
    invoiceId: payload.invoiceId || null,
    paymentId: payload.paymentId || null,
    amountPaise: payload.amountPaise,
    reason: payload.reason,
    method: payload.method || "upi",
    notes: payload.notes || "",
    requestedBy: actor?._id,
    status: "requested",
  });
  await auditService.log({
    actor,
    action: "create",
    module: "refunds",
    resourceType: "Refund",
    resourceId: refund._id,
    req,
    metadata: { bookingId: String(booking._id), amountPaise: payload.amountPaise },
  });
  return getById(refund._id);
}

async function approve(id, payload, actor, req) {
  const refund = await Refund.findById(id);
  if (!refund) throw ApiError.notFound("Refund not found");
  if (refund.status !== "requested") throw ApiError.conflict("Only requested refunds can be approved or rejected");
  const reject = payload?.status === "rejected" || payload?.reject === true;
  refund.status = reject ? "rejected" : "approved";
  if (reject) refund.rejectedBy = actor?._id;
  else refund.approvedBy = actor?._id;
  if (payload?.notes) refund.notes = payload.notes;
  await refund.save();
  await auditService.log({
    actor,
    action: reject ? "reject" : "approve",
    module: "refunds",
    resourceType: "Refund",
    resourceId: refund._id,
    req,
  });
  return getById(refund._id);
}

function applyRefundToPayments(booking, amountPaise) {
  let remaining = amountPaise;
  const payments = [...(booking.payments || [])].reverse();
  for (const payment of payments) {
    if (remaining <= 0) break;
    if (payment.status !== "succeeded") continue;
    if (payment.amountPaise <= remaining) {
      payment.status = "refunded";
      remaining -= payment.amountPaise;
    }
  }
  booking.refundedPaise = alreadyRefundedPaise(booking) + amountPaise;
}

async function process(id, payload, actor, req) {
  const refund = await Refund.findById(id);
  if (!refund) throw ApiError.notFound("Refund not found");
  if (refund.status === "processed") throw ApiError.conflict("Refund already processed");
  if (refund.status !== "approved") throw ApiError.conflict("Refund must be approved before processing");

  const booking = await bookingService.findBooking(refund.bookingId);
  const available = await availableRefundPaise(booking, refund._id);
  if (refund.amountPaise > available) {
    throw ApiError.validation({ amountPaise: "Refund cannot exceed paid amount minus already refunded" });
  }

  applyRefundToPayments(booking, refund.amountPaise);
  const wasCancelled = booking.status === "cancelled" || booking.status === "refunded";
  bookingService.computeTotals(booking);
  if (wasCancelled) {
    booking.balancePaise = 0;
    if (booking.paidPaise <= 0) booking.status = "refunded";
  }
  await booking.save();

  const taxInvoice = await Invoice.findOne({
    bookingId: booking._id,
    type: "tax_invoice",
    status: "active",
  }).sort({ createdAt: -1 });
  if (taxInvoice) {
    const credit = await Invoice.create({
      code: await nextCode("CWB-INV"),
      type: "credit_note",
      status: "active",
      customerId: booking.customerId._id || booking.customerId,
      bookingId: booking._id,
      tripId: booking.tripId._id || booking.tripId,
      items: [{ description: `Refund ${refund.code}`, quantity: 1, amountPaise: refund.amountPaise }],
      subtotalPaise: refund.amountPaise,
      totalPaise: refund.amountPaise,
      paidPaise: 0,
      balancePaise: 0,
      refundPaise: refund.amountPaise,
      notes: refund.reason,
    });
    taxInvoice.refundPaise = (taxInvoice.refundPaise || 0) + refund.amountPaise;
    await taxInvoice.save();
    refund.invoiceId = credit._id;
  }

  refund.status = "processed";
  refund.processedBy = actor?._id;
  refund.processedAt = new Date();
  if (payload?.notes) refund.notes = payload.notes;
  await refund.save();
  await auditService.log({
    actor,
    action: "process",
    module: "refunds",
    resourceType: "Refund",
    resourceId: refund._id,
    req,
    metadata: { bookingId: String(booking._id), amountPaise: refund.amountPaise },
  });
  return getById(refund._id);
}

module.exports = { list, getById, createForBooking, approve, process, availableRefundPaise };
