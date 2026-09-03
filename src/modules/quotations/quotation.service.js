const crypto = require("crypto");
const Quotation = require("../../models/Quotation");
const Lead = require("../../models/Lead");
const Customer = require("../../models/Customer");
const Package = require("../../models/Package");
const Trip = require("../../models/Trip");
const Booking = require("../../models/Booking");
const Invoice = require("../../models/Invoice");
const Settings = require("../../models/Settings");
const ApiError = require("../../utils/ApiError");
const env = require("../../config/env");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { notDeleted } = require("../../utils/crudFactory");
const { normalizePhone } = require("../../utils/phone");
const { idOf, pickUser } = require("../../utils/serialize");
const { serializeCustomer } = require("../../utils/erpSerializers");
const auditService = require("../audit/audit.service");
const communicationService = require("../communications/communication.service");
const bookingService = require("../bookings/booking.service");
const { notify } = require("../notifications/dispatcher");
const { whatsappDeepLink } = require("../notifications/providers");

const POPULATE = ["leadId", "customerId", "packageId", "tripId", "salespersonId", "createdBy"];
const EDITABLE_STATUSES = ["draft"];

function publicLink(quotation) {
  return `${env.APP_URL}/q/${quotation.publicToken}`;
}

function serializeItem(item) {
  return {
    id: idOf(item),
    label: item.label,
    description: item.description || "",
    quantity: item.quantity ?? 1,
    unitPaise: item.unitPaise || 0,
    amountPaise: item.amountPaise || 0,
  };
}

function serializeSchedule(item) {
  return { id: idOf(item), stage: item.stage, label: item.label || "", amountPaise: item.amountPaise || 0, dueAt: item.dueAt };
}

function serializeQuotation(doc, { includeToken = true } = {}) {
  const trip = doc.tripId && doc.tripId.name ? doc.tripId : null;
  const pkg = doc.packageId && doc.packageId.name ? doc.packageId : null;
  return {
    id: idOf(doc),
    code: doc.code,
    version: doc.version || 1,
    rootId: doc.rootId ? idOf(doc.rootId) : "",
    previousId: doc.previousId ? idOf(doc.previousId) : "",
    leadId: doc.leadId ? idOf(doc.leadId) : "",
    lead: doc.leadId && doc.leadId.name ? { id: idOf(doc.leadId), name: doc.leadId.name, code: doc.leadId.code, status: doc.leadId.status } : null,
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    customer: doc.customerId && doc.customerId.name ? serializeCustomer(doc.customerId) : null,
    packageId: doc.packageId ? idOf(doc.packageId) : "",
    package: pkg ? { id: idOf(pkg), name: pkg.name, code: pkg.code, durationDays: pkg.durationDays, basePricePaise: pkg.basePricePaise } : null,
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    trip: trip
      ? { id: idOf(trip), name: trip.name, code: trip.code, startAt: trip.startAt, endAt: trip.endAt, availableSlots: Math.max(0, (trip.capacity || 0) - (trip.reservedSlots || 0) - (trip.bookedSlots || 0) - (trip.blockedSlots || 0)) }
      : null,
    bookingId: doc.bookingId ? idOf(doc.bookingId) : "",
    branchId: doc.branchId ? idOf(doc.branchId) : "",
    salesperson: pickUser(doc.salespersonId),
    createdBy: pickUser(doc.createdBy),
    title: doc.title || "",
    recipient: doc.recipient || { name: "", phone: "", email: "" },
    travelDate: doc.travelDate,
    peopleCount: doc.peopleCount || 1,
    items: (doc.items || []).map(serializeItem),
    subtotalPaise: doc.subtotalPaise || 0,
    discountPaise: doc.discountPaise || 0,
    taxPaise: doc.taxPaise || 0,
    totalPaise: doc.totalPaise || 0,
    paymentSchedule: (doc.paymentSchedule || []).map(serializeSchedule),
    inclusions: doc.inclusions || [],
    exclusions: doc.exclusions || [],
    terms: doc.terms || "",
    notes: doc.notes || "",
    validUntil: doc.validUntil,
    status: doc.status,
    publicToken: includeToken ? doc.publicToken || "" : undefined,
    publicUrl: includeToken && doc.publicToken ? publicLink(doc) : undefined,
    sentAt: doc.sentAt,
    sentVia: doc.sentVia || [],
    viewedAt: doc.viewedAt,
    viewCount: doc.viewCount || 0,
    acceptedAt: doc.acceptedAt,
    acceptedBy: doc.acceptedBy || null,
    rejectedAt: doc.rejectedAt,
    rejectReason: doc.rejectReason || "",
    convertedAt: doc.convertedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function computeTotals(doc) {
  const items = (doc.items || []).map((item) => {
    const quantity = item.quantity ?? 1;
    const unit = item.unitPaise || 0;
    const amount = item.amountPaise != null && !(item.unitPaise != null && item.quantity != null) ? item.amountPaise : Math.round(quantity * unit);
    return { ...item, quantity, unitPaise: unit, amountPaise: amount };
  });
  doc.items = items;
  doc.subtotalPaise = items.reduce((sum, item) => sum + (item.amountPaise || 0), 0);
  doc.totalPaise = Math.max(0, doc.subtotalPaise - (doc.discountPaise || 0) + (doc.taxPaise || 0));
  return doc;
}

async function findQuotation(id) {
  const quotation = await Quotation.findOne(notDeleted({ _id: id })).populate(POPULATE);
  if (!quotation) throw ApiError.notFound("Quotation not found");
  return quotation;
}

async function getById(id) {
  return serializeQuotation(await findQuotation(id));
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const sort = parseSort(query.sort, ["createdAt", "status", "code", "validUntil", "totalPaise"]);
  const filter = notDeleted();
  if (query.status) filter.status = query.status;
  if (query.leadId) filter.leadId = query.leadId;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.tripId) filter.tripId = query.tripId;
  if (query.latest === "1") filter.status = { $nin: ["superseded"] };
  if (query.search) {
    filter.$or = [
      { code: { $regex: query.search, $options: "i" } },
      { title: { $regex: query.search, $options: "i" } },
      { "recipient.name": { $regex: query.search, $options: "i" } },
      { "recipient.phone": { $regex: query.search, $options: "i" } },
    ];
  }
  const [items, total] = await Promise.all([
    Quotation.find(filter).populate(POPULATE).sort(sort).skip(skip).limit(limit).lean(),
    Quotation.countDocuments(filter),
  ]);
  return { items: items.map((item) => serializeQuotation(item)), pagination: paginationMeta({ page, limit, total }) };
}

async function stats() {
  const rows = await Quotation.aggregate([
    { $match: { deletedAt: null } },
    { $group: { _id: "$status", count: { $sum: 1 }, totalPaise: { $sum: "$totalPaise" } } },
  ]);
  return Object.fromEntries(rows.map((row) => [row._id, { count: row.count, totalPaise: row.totalPaise }]));
}

/** Builds a default line-item set from a package (base price x pax). */
async function defaultsFromPackage(packageId, peopleCount) {
  const pkg = packageId ? await Package.findOne(notDeleted({ _id: packageId })).lean() : null;
  if (!pkg) return { items: [], inclusions: [], exclusions: [], title: "" };
  return {
    title: pkg.name,
    items: [
      {
        label: `${pkg.name} (${pkg.durationDays} day${pkg.durationDays > 1 ? "s" : ""})`,
        description: pkg.description || "",
        quantity: peopleCount || 1,
        unitPaise: pkg.basePricePaise || 0,
      },
    ],
    inclusions: pkg.inclusions || [],
    exclusions: pkg.exclusions || [],
  };
}

async function draftFromLead(leadId) {
  const lead = await Lead.findOne(notDeleted({ _id: leadId })).populate("customerId").lean();
  if (!lead) throw ApiError.notFound("Lead not found");
  const settings = await Settings.findOne({ key: "app" }).lean();
  const defaults = await defaultsFromPackage(lead.packageId, lead.peopleCount);
  const subtotal = defaults.items.reduce((sum, item) => sum + item.quantity * item.unitPaise, 0);
  return {
    leadId: String(lead._id),
    customerId: lead.customerId ? String(lead.customerId._id || lead.customerId) : "",
    packageId: lead.packageId ? String(lead.packageId) : "",
    tripId: lead.preferredTripId ? String(lead.preferredTripId) : "",
    title: defaults.title || lead.destination || "Tour quotation",
    recipient: { name: lead.name, phone: lead.phone, email: lead.email || "" },
    travelDate: lead.travelDate,
    peopleCount: lead.peopleCount || 1,
    items: defaults.items,
    inclusions: defaults.inclusions,
    exclusions: defaults.exclusions,
    discountPaise: 0,
    taxPaise: 0,
    paymentSchedule: subtotal
      ? [
          { stage: "advance", label: "Advance to confirm booking", amountPaise: Math.round(subtotal * 0.3) },
          { stage: "final", label: "Balance before departure", amountPaise: subtotal - Math.round(subtotal * 0.3) },
        ]
      : [],
    terms: settings?.quotationTerms || "",
    validUntil: new Date(Date.now() + (settings?.quotationValidityDays ?? 7) * 24 * 60 * 60 * 1000),
  };
}

function normalizePayload(payload) {
  const data = { ...payload };
  ["leadId", "customerId", "packageId", "tripId", "branchId", "salespersonId"].forEach((field) => {
    if (data[field] === "") data[field] = null;
  });
  if (data.travelDate === "") data.travelDate = null;
  if (data.validUntil === "") data.validUntil = null;
  return data;
}

async function create(payload, actor, req) {
  const data = normalizePayload(payload);
  if (data.leadId) {
    const lead = await Lead.findOne(notDeleted({ _id: data.leadId })).lean();
    if (!lead) throw ApiError.validation({ leadId: "Lead not found" });
    if (!data.recipient?.name) data.recipient = { name: lead.name, phone: lead.phone, email: lead.email || "" };
    if (!data.customerId && lead.customerId) data.customerId = lead.customerId;
    if (!data.salespersonId) data.salespersonId = lead.assignedTo || actor?._id;
    if (!data.branchId) data.branchId = lead.branchId;
  }
  if (data.customerId) {
    const customer = await Customer.findOne(notDeleted({ _id: data.customerId })).lean();
    if (!customer) throw ApiError.validation({ customerId: "Customer not found" });
    if (!data.recipient?.name) data.recipient = { name: customer.name, phone: customer.phone, email: customer.email || "" };
  }
  if (!data.recipient?.name) throw ApiError.validation({ recipient: "Recipient name is required" });
  if (data.tripId) {
    const trip = await Trip.findOne(notDeleted({ _id: data.tripId })).lean();
    if (!trip) throw ApiError.validation({ tripId: "Trip not found" });
  }
  if (!data.validUntil) {
    const settings = await Settings.findOne({ key: "app" }).lean();
    data.validUntil = new Date(Date.now() + (settings?.quotationValidityDays ?? 7) * 24 * 60 * 60 * 1000);
    if (!data.terms) data.terms = settings?.quotationTerms || "";
  }
  computeTotals(data);
  const quotation = await Quotation.create({
    ...data,
    code: await nextCode("CWB-QUO"),
    version: 1,
    status: "draft",
    publicToken: crypto.randomBytes(18).toString("base64url"),
    salespersonId: data.salespersonId || actor?._id,
    createdBy: actor?._id,
  });
  quotation.rootId = quotation._id;
  await quotation.save();
  if (quotation.leadId) {
    await communicationService.create({ type: "system", body: `Quotation ${quotation.code} drafted`, leadId: quotation.leadId, customerId: quotation.customerId }, actor);
  }
  await auditService.log({ actor, action: "create", module: "quotations", resourceType: "Quotation", resourceId: quotation._id, req });
  return getById(quotation._id);
}

async function update(id, payload, actor, req) {
  const quotation = await findQuotation(id);
  if (!EDITABLE_STATUSES.includes(quotation.status)) {
    throw ApiError.conflict("Only draft quotations can be edited. Use revise to create a new version.");
  }
  const data = normalizePayload(payload);
  [
    "title",
    "recipient",
    "travelDate",
    "peopleCount",
    "items",
    "discountPaise",
    "taxPaise",
    "paymentSchedule",
    "inclusions",
    "exclusions",
    "terms",
    "notes",
    "validUntil",
    "packageId",
    "tripId",
    "customerId",
    "salespersonId",
  ].forEach((field) => {
    if (data[field] !== undefined) quotation[field] = data[field];
  });
  computeTotals(quotation);
  await quotation.save();
  await auditService.log({ actor, action: "update", module: "quotations", resourceType: "Quotation", resourceId: quotation._id, req, metadata: payload });
  return getById(quotation._id);
}

async function remove(id, actor, req) {
  const quotation = await findQuotation(id);
  if (quotation.status !== "draft") throw ApiError.conflict("Only draft quotations can be deleted");
  quotation.deletedAt = new Date();
  await quotation.save();
  await auditService.log({ actor, action: "delete", module: "quotations", resourceType: "Quotation", resourceId: quotation._id, req });
  return { id: String(quotation._id) };
}

async function send(id, payload = {}, actor, req) {
  const quotation = await findQuotation(id);
  if (!["draft", "sent", "viewed"].includes(quotation.status)) throw ApiError.conflict(`Cannot send a ${quotation.status} quotation`);
  if (!quotation.items.length) throw ApiError.validation({ items: "Add at least one line item before sending" });
  if (!quotation.publicToken) quotation.publicToken = crypto.randomBytes(18).toString("base64url");
  const channels = payload.channels?.length ? payload.channels : ["whatsapp", "email"];
  quotation.status = quotation.status === "viewed" ? "viewed" : "sent";
  quotation.sentAt = new Date();
  quotation.sentVia = [...new Set([...(quotation.sentVia || []), ...channels])];
  if (quotation.validUntil && quotation.validUntil < new Date()) {
    const settings = await Settings.findOne({ key: "app" }).lean();
    quotation.validUntil = new Date(Date.now() + (settings?.quotationValidityDays ?? 7) * 24 * 60 * 60 * 1000);
  }
  await quotation.save();

  const link = publicLink(quotation);
  await notify("quotation.sent", { quotation: quotation.toObject(), link, channels });

  if (quotation.leadId) {
    await Lead.updateOne({ _id: quotation.leadId._id || quotation.leadId, status: { $in: ["new", "contacted", "qualified"] } }, { $set: { status: "quotation" } });
    await communicationService.create(
      { type: "system", channel: channels[0] === "email" ? "email" : "whatsapp", direction: "outbound", body: `Quotation ${quotation.code} v${quotation.version} sent (${channels.join(", ")})`, leadId: quotation.leadId._id || quotation.leadId, customerId: quotation.customerId?._id || quotation.customerId },
      actor
    );
  }
  await auditService.log({ actor, action: "send", module: "quotations", resourceType: "Quotation", resourceId: quotation._id, req, metadata: { channels } });
  const message = `Hi ${quotation.recipient?.name || ""}, here is your quotation ${quotation.code} for ₹${(quotation.totalPaise / 100).toLocaleString("en-IN")}. View & accept: ${link}`;
  return { quotation: await getById(quotation._id), link, whatsappLink: whatsappDeepLink(quotation.recipient?.phone, message) };
}

async function revise(id, payload = {}, actor, req) {
  const previous = await findQuotation(id);
  if (["converted"].includes(previous.status)) throw ApiError.conflict("Converted quotations cannot be revised");
  const data = normalizePayload(payload);
  const base = previous.toObject();
  const next = {
    leadId: base.leadId?._id || base.leadId || null,
    customerId: base.customerId?._id || base.customerId || null,
    packageId: data.packageId !== undefined ? data.packageId : base.packageId?._id || base.packageId || null,
    tripId: data.tripId !== undefined ? data.tripId : base.tripId?._id || base.tripId || null,
    branchId: base.branchId || null,
    salespersonId: base.salespersonId?._id || base.salespersonId || actor?._id,
    title: data.title ?? base.title,
    recipient: data.recipient ?? base.recipient,
    travelDate: data.travelDate !== undefined ? data.travelDate : base.travelDate,
    peopleCount: data.peopleCount ?? base.peopleCount,
    items: data.items ?? base.items.map(({ _id, ...item }) => item),
    discountPaise: data.discountPaise ?? base.discountPaise,
    taxPaise: data.taxPaise ?? base.taxPaise,
    paymentSchedule: data.paymentSchedule ?? base.paymentSchedule.map(({ _id, ...item }) => item),
    inclusions: data.inclusions ?? base.inclusions,
    exclusions: data.exclusions ?? base.exclusions,
    terms: data.terms ?? base.terms,
    notes: data.notes ?? base.notes,
    validUntil: data.validUntil ?? null,
  };
  if (!next.validUntil) {
    const settings = await Settings.findOne({ key: "app" }).lean();
    next.validUntil = new Date(Date.now() + (settings?.quotationValidityDays ?? 7) * 24 * 60 * 60 * 1000);
  }
  computeTotals(next);
  const quotation = await Quotation.create({
    ...next,
    code: await nextCode("CWB-QUO"),
    version: (previous.version || 1) + 1,
    rootId: previous.rootId || previous._id,
    previousId: previous._id,
    status: "draft",
    publicToken: crypto.randomBytes(18).toString("base64url"),
    createdBy: actor?._id,
  });
  if (previous.status !== "rejected" && previous.status !== "expired") previous.status = "superseded";
  await previous.save();
  if (quotation.leadId) {
    await Lead.updateOne({ _id: quotation.leadId, status: { $in: ["quotation", "qualified", "contacted", "new"] } }, { $set: { status: "negotiation" } });
    await communicationService.create({ type: "system", body: `Quotation revised: ${previous.code} → ${quotation.code} (v${quotation.version})`, leadId: quotation.leadId, customerId: quotation.customerId }, actor);
  }
  await auditService.log({ actor, action: "revise", module: "quotations", resourceType: "Quotation", resourceId: quotation._id, req, metadata: { previousId: String(previous._id) } });
  return getById(quotation._id);
}

async function markAccepted(quotation, { name, phone, ip, source }, actor) {
  if (!["sent", "viewed", "draft"].includes(quotation.status)) throw ApiError.conflict(`Quotation is ${quotation.status}`);
  if (quotation.validUntil && quotation.validUntil < new Date() && source === "public") {
    quotation.status = "expired";
    await quotation.save();
    throw ApiError.conflict("This quotation has expired. Please contact us for a fresh quote.");
  }
  quotation.status = "accepted";
  quotation.acceptedAt = new Date();
  quotation.acceptedBy = { name: name || quotation.recipient?.name || "", phone: phone || quotation.recipient?.phone || "", ip: ip || "", source };
  await quotation.save();
  const leadId = quotation.leadId?._id || quotation.leadId;
  if (leadId) {
    await Lead.updateOne({ _id: leadId, status: { $nin: ["booked", "lost"] } }, { $set: { status: "negotiation" } });
    await communicationService.create(
      { type: "system", direction: source === "public" ? "inbound" : "internal", body: `Quotation ${quotation.code} accepted${source === "public" ? " by customer online" : ""}`, leadId, customerId: quotation.customerId?._id || quotation.customerId },
      actor
    );
  }
  await notify("quotation.accepted", { quotation: quotation.toObject() });
}

async function accept(id, payload = {}, actor, req) {
  const quotation = await findQuotation(id);
  await markAccepted(quotation, { name: payload.name, phone: payload.phone, source: "office" }, actor);
  await auditService.log({ actor, action: "accept", module: "quotations", resourceType: "Quotation", resourceId: quotation._id, req });
  return getById(quotation._id);
}

async function reject(id, payload = {}, actor, req) {
  const quotation = await findQuotation(id);
  if (["converted", "rejected"].includes(quotation.status)) throw ApiError.conflict(`Quotation is ${quotation.status}`);
  quotation.status = "rejected";
  quotation.rejectedAt = new Date();
  quotation.rejectReason = payload.reason || "";
  await quotation.save();
  const leadId = quotation.leadId?._id || quotation.leadId;
  if (leadId) {
    await communicationService.create({ type: "system", body: `Quotation ${quotation.code} rejected${payload.reason ? `: ${payload.reason}` : ""}`, leadId, customerId: quotation.customerId?._id || quotation.customerId }, actor);
  }
  await auditService.log({ actor, action: "reject", module: "quotations", resourceType: "Quotation", resourceId: quotation._id, req, metadata: { reason: payload.reason } });
  return getById(quotation._id);
}

async function ensureCustomer(quotation, actor) {
  if (quotation.customerId) {
    const existing = await Customer.findOne(notDeleted({ _id: quotation.customerId._id || quotation.customerId }));
    if (existing) return existing;
  }
  const phoneNormalized = normalizePhone(quotation.recipient?.phone || "");
  let customer = phoneNormalized ? await Customer.findOne(notDeleted({ phoneNormalized })) : null;
  if (!customer) {
    const lead = quotation.leadId ? await Lead.findOne(notDeleted({ _id: quotation.leadId._id || quotation.leadId })).lean() : null;
    customer = await Customer.create({
      code: await nextCode("CWB-CUS"),
      name: quotation.recipient?.name || lead?.name || "Customer",
      phone: quotation.recipient?.phone || lead?.phone || "",
      phoneNormalized,
      whatsappPhone: quotation.recipient?.phone || lead?.phone || "",
      email: quotation.recipient?.email || lead?.email || "",
      location: lead?.location || "",
      source: lead?.source || "manual",
      branchId: quotation.branchId || lead?.branchId || null,
      ownerId: quotation.salespersonId?._id || quotation.salespersonId || actor?._id || null,
    });
  }
  return customer;
}

/**
 * Convert an accepted quotation into a booking (+ proforma invoice).
 * Passengers default to the recipient plus unnamed slots so the manifest can be filled in later.
 */
async function convert(id, payload = {}, actor, req) {
  const quotation = await findQuotation(id);
  if (quotation.status === "converted") throw ApiError.conflict("Quotation already converted");
  if (!["accepted", "sent", "viewed"].includes(quotation.status)) throw ApiError.conflict(`Cannot convert a ${quotation.status} quotation`);
  const tripId = payload.tripId || quotation.tripId?._id || quotation.tripId;
  if (!tripId) throw ApiError.validation({ tripId: "Select the trip to book slots on" });

  const customer = await ensureCustomer(quotation, actor);
  const passengerCount = payload.passengerCount || quotation.peopleCount || 1;
  let passengers = payload.passengers || [];
  if (!passengers.length) {
    passengers = Array.from({ length: passengerCount }, (_, index) =>
      index === 0
        ? { name: quotation.recipient?.name || customer.name, phone: quotation.recipient?.phone || customer.phone }
        : { name: `Traveller ${index + 1}` }
    );
  }
  const settings = await Settings.findOne({ key: "app" }).lean();
  const status = payload.status || "tentative";
  const booking = await bookingService.create(
    {
      customerId: customer._id,
      tripId,
      packageId: quotation.packageId?._id || quotation.packageId || undefined,
      leadId: quotation.leadId?._id || quotation.leadId || undefined,
      branchId: quotation.branchId || undefined,
      salespersonId: quotation.salespersonId?._id || quotation.salespersonId || actor?._id,
      passengerCount,
      passengers,
      pricePaise: quotation.subtotalPaise,
      discountPaise: quotation.discountPaise,
      taxPaise: quotation.taxPaise,
      status,
      notes: payload.notes || `From quotation ${quotation.code}`,
      quotationId: quotation._id,
      holdExpiresAt: status === "tentative" ? new Date(Date.now() + (settings?.bookingHoldHours ?? 48) * 60 * 60 * 1000) : null,
    },
    actor,
    req
  );

  const invoice = await Invoice.create({
    code: await nextCode("CWB-INV"),
    type: "proforma",
    customerId: customer._id,
    bookingId: booking.id,
    tripId,
    items: quotation.items.map((item) => ({ description: item.label, quantity: item.quantity, amountPaise: item.amountPaise })),
    subtotalPaise: quotation.subtotalPaise,
    discountPaise: quotation.discountPaise,
    taxPaise: quotation.taxPaise,
    totalPaise: quotation.totalPaise,
    paidPaise: 0,
    balancePaise: quotation.totalPaise,
    terms: quotation.terms,
    notes: `Proforma for quotation ${quotation.code}`,
  });

  quotation.status = "converted";
  quotation.convertedAt = new Date();
  quotation.bookingId = booking.id;
  quotation.customerId = customer._id;
  await quotation.save();

  const leadId = quotation.leadId?._id || quotation.leadId;
  if (leadId) {
    await Lead.updateOne({ _id: leadId }, { $set: { status: "booked", customerId: customer._id, bookingId: booking.id } });
    await communicationService.create({ type: "system", body: `Quotation ${quotation.code} converted to booking ${booking.code}`, leadId, customerId: customer._id, bookingId: booking.id }, actor);
  }
  await auditService.log({ actor, action: "convert", module: "quotations", resourceType: "Quotation", resourceId: quotation._id, req, metadata: { bookingId: booking.id } });
  return { quotation: await getById(quotation._id), booking, invoice: { id: String(invoice._id), code: invoice.code } };
}

// ---------- Public (token) access ----------

async function findByToken(token) {
  if (!token) throw ApiError.notFound("Quotation not found");
  const quotation = await Quotation.findOne(notDeleted({ publicToken: token })).populate(["packageId", "tripId", "customerId", "bookingId"]);
  if (!quotation) throw ApiError.notFound("Quotation not found");
  return quotation;
}

async function publicView(token) {
  const quotation = await findByToken(token);
  if (["sent"].includes(quotation.status)) quotation.status = "viewed";
  if (!quotation.viewedAt) quotation.viewedAt = new Date();
  quotation.viewCount = (quotation.viewCount || 0) + 1;
  await quotation.save();
  const settings = await Settings.findOne({ key: "app" }).lean();
  const booking = quotation.bookingId && quotation.bookingId.code ? quotation.bookingId : null;
  const serialized = serializeQuotation(quotation, { includeToken: false });
  return {
    quotation: {
      ...serialized,
      customer: undefined,
      lead: undefined,
      salesperson: undefined,
      createdBy: undefined,
      booking: booking
        ? {
            code: booking.code,
            status: booking.status,
            totalPaise: booking.totalPaise,
            paidPaise: booking.paidPaise,
            balancePaise: booking.balancePaise,
            payments: (booking.payments || []).map((payment) => ({ amountPaise: payment.amountPaise, method: payment.method, status: payment.status, reference: payment.reference, paidAt: payment.paidAt })),
          }
        : null,
    },
    company: {
      name: settings?.name || "Camp with Buddies",
      legalName: settings?.legalName || settings?.name || "",
      phone: settings?.phone || "",
      email: settings?.supportEmail || "",
      address: settings?.address || "",
      logoUrl: settings?.logoUrl || "",
      gstin: settings?.gstin || "",
      upiId: settings?.upiId || "",
      upiPayeeName: settings?.upiPayeeName || settings?.legalName || settings?.name || "",
      paymentInstructions: settings?.paymentInstructions || "",
    },
  };
}

async function publicAccept(token, payload = {}, req) {
  const quotation = await findByToken(token);
  await markAccepted(quotation, { name: payload.name, phone: payload.phone, ip: req?.ip, source: "public" }, null);
  return publicView(token);
}

/**
 * Customer reports that they paid (UPI/bank) against the quotation.
 * If the quotation has already been converted, the claim attaches to the booking as a pending payment.
 * Otherwise the quotation is auto-converted (tentative booking) so the claim has a home.
 */
async function publicPaymentClaim(token, payload, req) {
  const quotation = await findByToken(token);
  if (["rejected", "expired", "superseded"].includes(quotation.status)) throw ApiError.conflict(`Quotation is ${quotation.status}`);
  if (quotation.status !== "accepted" && quotation.status !== "converted") {
    await markAccepted(quotation, { name: payload.payerName, phone: payload.phone, ip: req?.ip, source: "public" }, null);
  }
  let bookingId = quotation.bookingId?._id || quotation.bookingId;
  if (!bookingId) {
    const tripId = quotation.tripId?._id || quotation.tripId;
    if (!tripId) {
      // Without a trip we cannot allocate slots; leave the claim on the quotation for the office to convert.
      quotation.notes = `${quotation.notes ? `${quotation.notes}\n` : ""}[Payment claim] ${payload.payerName || ""} ₹${(payload.amountPaise / 100).toFixed(2)} via ${payload.method} ref ${payload.reference || "n/a"} at ${new Date().toISOString()}`;
      await quotation.save();
      await notify("payment.claimed", {
        booking: { _id: quotation._id, code: quotation.code },
        payment: { _id: quotation._id, amountPaise: payload.amountPaise, method: payload.method, reference: payload.reference, payerName: payload.payerName },
      });
      return publicView(token);
    }
    const converted = await convert(quotation._id, { status: "tentative" }, null, req);
    bookingId = converted.booking.id;
  }
  await bookingService.claimPayment(bookingId, { ...payload, source: "customer" }, null, req);
  return publicView(token);
}

module.exports = {
  list,
  stats,
  getById,
  create,
  update,
  remove,
  send,
  revise,
  accept,
  reject,
  convert,
  draftFromLead,
  publicView,
  publicAccept,
  publicPaymentClaim,
  serializeQuotation,
  findQuotation,
};
