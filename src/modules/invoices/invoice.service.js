const Invoice = require("../../models/Invoice");
const ApiError = require("../../utils/ApiError");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { serializeInvoice } = require("../../utils/erpSerializers");
const auditService = require("../audit/audit.service");
const bookingService = require("../bookings/booking.service");

const POPULATE = ["customerId", "bookingId", "tripId"];

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const sort = parseSort(query.sort, ["createdAt", "code", "status"]);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.type) filter.type = query.type;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.bookingId) filter.bookingId = query.bookingId;
  if (query.search) filter.code = { $regex: query.search, $options: "i" };
  const [items, total] = await Promise.all([
    Invoice.find(filter).populate(POPULATE).sort(sort).skip(skip).limit(limit).lean(),
    Invoice.countDocuments(filter),
  ]);
  return { items: items.map(serializeInvoice), pagination: paginationMeta({ page, limit, total }) };
}

async function getById(id) {
  const invoice = await Invoice.findById(id).populate(POPULATE).lean();
  if (!invoice) throw ApiError.notFound("Invoice not found");
  return serializeInvoice(invoice);
}

async function create(payload, actor, req) {
  let snapshot = payload;
  if (payload.bookingId) {
    const booking = await bookingService.findBooking(payload.bookingId);
    snapshot = {
      type: payload.type || "tax_invoice",
      customerId: booking.customerId._id || booking.customerId,
      bookingId: booking._id,
      tripId: booking.tripId._id || booking.tripId,
      items: payload.items?.length
        ? payload.items
        : [{ description: `Booking ${booking.code}`, quantity: booking.passengerCount, amountPaise: booking.pricePaise }],
      subtotalPaise: booking.pricePaise,
      discountPaise: booking.discountPaise,
      taxPaise: booking.taxPaise,
      totalPaise: booking.totalPaise,
      paidPaise: booking.paidPaise,
      balancePaise: booking.balancePaise,
      notes: payload.notes || booking.notes,
      terms: payload.terms || "",
    };
  } else {
    const items = payload.items || [];
    const subtotalPaise = items.reduce((sum, item) => sum + (item.amountPaise || 0), 0);
    snapshot = {
      ...payload,
      subtotalPaise,
      totalPaise: Math.max(0, subtotalPaise - (payload.discountPaise || 0) + (payload.taxPaise || 0)),
      paidPaise: payload.paidPaise || 0,
    };
    snapshot.balancePaise = Math.max(0, snapshot.totalPaise - snapshot.paidPaise);
  }

  const invoice = await Invoice.create({ ...snapshot, code: await nextCode("CWB-INV"), status: "active" });
  await auditService.log({ actor, action: "create", module: "invoices", resourceType: "Invoice", resourceId: invoice._id, req });
  return getById(invoice._id);
}

async function cancel(id, payload, actor, req) {
  const invoice = await Invoice.findById(id);
  if (!invoice) throw ApiError.notFound("Invoice not found");
  if (invoice.status === "cancelled") throw ApiError.conflict("Invoice already cancelled");
  if (!payload?.reason) throw ApiError.validation({ reason: "Cancellation reason is required" });
  invoice.status = "cancelled";
  invoice.cancelledAt = new Date();
  invoice.cancelledBy = actor?._id;
  invoice.cancelReason = payload.reason;
  invoice.refundPaise = payload.refundPaise || 0;
  await invoice.save();
  await auditService.log({
    actor,
    action: "cancel",
    module: "invoices",
    resourceType: "Invoice",
    resourceId: invoice._id,
    req,
    metadata: { reason: payload.reason, refundPaise: invoice.refundPaise },
  });
  return getById(invoice._id);
}

module.exports = { list, getById, create, cancel };
