const Customer = require("../../models/Customer");
const CustomerContact = require("../../models/CustomerContact");
const Lead = require("../../models/Lead");
const Booking = require("../../models/Booking");
const Invoice = require("../../models/Invoice");
const Ticket = require("../../models/Ticket");
const Appointment = require("../../models/Appointment");
const Communication = require("../../models/Communication");
const LeadCategory = require("../../models/LeadCategory");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { normalizePhone } = require("../../utils/phone");
const { notDeleted } = require("../../utils/crudFactory");
const {
  serializeCustomer,
  serializeCustomerContact,
  serializeLead,
  serializeBooking,
  serializeInvoice,
  serializeTicket,
  serializeAppointment,
  serializeCommunication,
} = require("../../utils/erpSerializers");
const auditService = require("../audit/audit.service");
const communicationService = require("../communications/communication.service");
const ApiError = require("../../utils/ApiError");

const OPEN_LEAD_STATUSES = ["new", "contacted", "qualified", "quotation", "negotiation"];
const POPULATE = ["ownerId"];

function emptyToNull(value) {
  return value === "" || value === undefined ? null : value;
}

async function findDuplicates({ phoneNormalized, excludeId }) {
  if (!phoneNormalized) return { customers: [], leads: [] };
  const filter = notDeleted({ phoneNormalized });
  if (excludeId) filter._id = { $ne: excludeId };
  const [customers, leads] = await Promise.all([
    Customer.find(filter).limit(5).lean(),
    Lead.find(notDeleted({ phoneNormalized })).limit(5).lean(),
  ]);
  return {
    customers: customers.map(serializeCustomer),
    leads: leads.map((item) => ({ id: String(item._id), code: item.code, name: item.name, phone: item.phone, status: item.status })),
  };
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const sort = parseSort(query.sort, ["createdAt", "name"]);
  const filter = notDeleted();
  if (query.status) filter.status = query.status;
  if (query.ownerId) filter.ownerId = query.ownerId;
  const search = query.q || query.search;
  if (search) {
    const phone = normalizePhone(search);
    filter.$or = [
      { name: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
      { code: { $regex: search, $options: "i" } },
      { phone: { $regex: search, $options: "i" } },
      { city: { $regex: search, $options: "i" } },
    ];
    if (phone) filter.$or.push({ phoneNormalized: phone });
  }
  const [items, total] = await Promise.all([
    Customer.find(filter).populate(POPULATE).sort(sort).skip(skip).limit(limit).lean(),
    Customer.countDocuments(filter),
  ]);
  return { items: items.map(serializeCustomer), pagination: paginationMeta({ page, limit, total }) };
}

async function getById(id) {
  const customer = await Customer.findOne(notDeleted({ _id: id })).populate(POPULATE).lean();
  if (!customer) throw ApiError.notFound("Customer not found");
  const [contacts, leads, bookings, invoices, tickets, appointments, communications] = await Promise.all([
    CustomerContact.find(notDeleted({ customerId: id })).sort({ isPrimary: -1, name: 1 }).lean(),
    Lead.find(notDeleted({ customerId: id })).populate(["categoryId", "assignedTo"]).sort({ createdAt: -1 }).lean(),
    Booking.find(notDeleted({ customerId: id })).populate("tripId").sort({ createdAt: -1 }).limit(50).lean(),
    Invoice.find({ customerId: id }).sort({ createdAt: -1 }).limit(50).lean(),
    Ticket.find(notDeleted({ customerId: id })).sort({ createdAt: -1 }).limit(50).lean(),
    Appointment.find({ customerId: id }).populate("assignedTo").sort({ startAt: 1 }).lean(),
    Communication.find({ customerId: id }).populate("createdBy").sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  const ltvPaise = bookings
    .filter((item) => !["cancelled", "refunded"].includes(item.status))
    .reduce((sum, item) => sum + (item.paidPaise || 0), 0);
  const outstandingPaise = bookings
    .filter((item) => !["cancelled", "refunded"].includes(item.status))
    .reduce((sum, item) => sum + (item.balancePaise || 0), 0);
  const openOpportunities = leads.filter((item) => OPEN_LEAD_STATUSES.includes(item.status));
  const now = new Date();
  return {
    ...serializeCustomer(customer),
    contacts: contacts.map(serializeCustomerContact),
    leads: leads.map(serializeLead),
    opportunities: openOpportunities.map(serializeLead),
    bookings: bookings.map(serializeBooking),
    invoices: invoices.map(serializeInvoice),
    tickets: tickets.map(serializeTicket),
    appointments: appointments.map(serializeAppointment),
    upcomingAppointments: appointments.filter((item) => item.status === "scheduled" && item.startAt >= now).map(serializeAppointment),
    communications: communications.map(serializeCommunication),
    ltvPaise,
    outstandingPaise,
    bookingCount: bookings.length,
  };
}

async function create(payload, actor, req) {
  const phoneNormalized = normalizePhone(payload.phone);
  const duplicates = await findDuplicates({ phoneNormalized });
  if (!payload.force && duplicates.customers.length) {
    throw ApiError.conflict("A customer with this phone already exists", { matches: duplicates });
  }
  const customer = await Customer.create({
    name: payload.name,
    phone: payload.phone,
    phoneNormalized,
    altPhone: payload.altPhone || "",
    whatsappPhone: payload.whatsappPhone || payload.phone,
    email: payload.email || "",
    location: payload.location || "",
    address: payload.address || "",
    city: payload.city || "",
    state: payload.state || "",
    pincode: payload.pincode || "",
    gstin: payload.gstin || "",
    dateOfBirth: emptyToNull(payload.dateOfBirth),
    gender: payload.gender || "unspecified",
    tags: payload.tags || [],
    preferences: payload.preferences || "",
    emergencyName: payload.emergencyName || "",
    emergencyPhone: payload.emergencyPhone || "",
    notes: payload.notes || "",
    source: payload.source || "manual",
    status: payload.status || "active",
    ownerId: emptyToNull(payload.ownerId) || actor?._id || null,
    branchId: emptyToNull(payload.branchId),
    code: await nextCode("CWB-CUS"),
  });
  await auditService.log({ actor, action: "create", module: "customers", resourceType: "Customer", resourceId: customer._id, req });
  await communicationService.create({ type: "system", body: "Customer created", customerId: customer._id }, actor);
  return getById(customer._id);
}

async function update(id, payload, actor, req) {
  const customer = await Customer.findOne(notDeleted({ _id: id }));
  if (!customer) throw ApiError.notFound("Customer not found");
  if (payload.phone) customer.phoneNormalized = normalizePhone(payload.phone);
  [
    "name", "phone", "altPhone", "whatsappPhone", "email", "location", "address", "city", "state", "pincode",
    "gstin", "gender", "preferences", "emergencyName", "emergencyPhone", "notes", "source", "status", "tags",
  ].forEach((field) => {
    if (payload[field] !== undefined) customer[field] = payload[field];
  });
  if (payload.dateOfBirth !== undefined) customer.dateOfBirth = emptyToNull(payload.dateOfBirth);
  if (payload.ownerId !== undefined) customer.ownerId = emptyToNull(payload.ownerId);
  if (payload.branchId !== undefined) customer.branchId = emptyToNull(payload.branchId);
  await customer.save();
  await auditService.log({ actor, action: "update", module: "customers", resourceType: "Customer", resourceId: customer._id, req, metadata: payload });
  return getById(customer._id);
}

async function remove(id, actor, req) {
  const customer = await Customer.findOne(notDeleted({ _id: id }));
  if (!customer) throw ApiError.notFound("Customer not found");
  customer.deletedAt = new Date();
  await customer.save();
  await auditService.log({ actor, action: "delete", module: "customers", resourceType: "Customer", resourceId: customer._id, req });
  return { id: String(customer._id) };
}

async function createOpportunity(id, payload, actor, req) {
  const customer = await Customer.findOne(notDeleted({ _id: id }));
  if (!customer) throw ApiError.notFound("Customer not found");
  const destinationId = emptyToNull(payload.destinationId);
  const openSameDestination = destinationId
    ? await Lead.find(notDeleted({
        customerId: customer._id,
        destinationId,
        status: { $in: OPEN_LEAD_STATUSES },
      })).lean()
    : [];
  let categoryId = emptyToNull(payload.categoryId);
  if (!categoryId) {
    const repeat = await LeadCategory.findOne({ slug: "repeat", deletedAt: null });
    categoryId = repeat?._id || (await LeadCategory.findOne({ deletedAt: null, isActive: true }).sort({ sortOrder: 1 }))?._id;
  }
  let destinationName = payload.destination || "";
  if (!destinationName && destinationId) {
    const Destination = require("../../models/Destination");
    const dest = await Destination.findById(destinationId).lean();
    destinationName = dest?.name || "";
  }
  const lead = await Lead.create({
    code: await nextCode("CWB-LED"),
    name: customer.name,
    phone: customer.phone,
    phoneNormalized: customer.phoneNormalized || normalizePhone(customer.phone),
    email: customer.email,
    location: customer.location,
    destination: destinationName,
    destinationId,
    packageId: emptyToNull(payload.packageId),
    preferredTripId: emptyToNull(payload.preferredTripId),
    categoryId,
    kind: "opportunity",
    travelDate: emptyToNull(payload.travelDate),
    peopleCount: payload.peopleCount || 1,
    budgetPaise: payload.budgetPaise || 0,
    source: "existing_customer",
    status: "qualified",
    notes: payload.notes || "",
    customerId: customer._id,
    assignedTo: customer.ownerId || actor?._id || null,
    assignedAt: new Date(),
    branchId: customer.branchId,
  });
  await communicationService.create(
    { type: "system", body: "Opportunity opened from customer", leadId: lead._id, customerId: customer._id },
    actor
  );
  await auditService.log({ actor, action: "create", module: "leads", resourceType: "Lead", resourceId: lead._id, req, metadata: { fromCustomerId: String(customer._id) } });
  const warnings = openSameDestination.length
    ? [{ code: "open_opportunity", message: "Another open opportunity exists for this destination", leadIds: openSameDestination.map((item) => String(item._id)) }]
    : [];
  const populated = await Lead.findById(lead._id).populate(["categoryId", "assignedTo", "customerId"]).lean();
  return { lead: serializeLead(populated), warnings };
}

async function listContacts(customerId) {
  const items = await CustomerContact.find(notDeleted({ customerId })).sort({ isPrimary: -1, name: 1 }).lean();
  return { items: items.map(serializeCustomerContact) };
}

async function addContact(customerId, payload, actor, req) {
  const customer = await Customer.findOne(notDeleted({ _id: customerId }));
  if (!customer) throw ApiError.notFound("Customer not found");
  const contact = await CustomerContact.create({
    customerId,
    name: payload.name,
    phone: payload.phone || "",
    email: payload.email || "",
    relation: payload.relation || "",
    isPrimary: Boolean(payload.isPrimary),
  });
  await auditService.log({ actor, action: "create", module: "customers", resourceType: "CustomerContact", resourceId: contact._id, req });
  return serializeCustomerContact(contact.toObject());
}

async function updateContact(customerId, contactId, payload, actor, req) {
  const contact = await CustomerContact.findOne(notDeleted({ _id: contactId, customerId }));
  if (!contact) throw ApiError.notFound("Contact not found");
  ["name", "phone", "email", "relation"].forEach((field) => {
    if (payload[field] !== undefined) contact[field] = payload[field];
  });
  if (payload.isPrimary !== undefined) contact.isPrimary = payload.isPrimary;
  await contact.save();
  await auditService.log({ actor, action: "update", module: "customers", resourceType: "CustomerContact", resourceId: contact._id, req });
  return serializeCustomerContact(contact.toObject());
}

async function removeContact(customerId, contactId, actor, req) {
  const contact = await CustomerContact.findOne(notDeleted({ _id: contactId, customerId }));
  if (!contact) throw ApiError.notFound("Contact not found");
  contact.deletedAt = new Date();
  await contact.save();
  await auditService.log({ actor, action: "delete", module: "customers", resourceType: "CustomerContact", resourceId: contact._id, req });
  return { id: String(contact._id) };
}

async function merge(payload, actor, req) {
  const sourceId = payload.sourceId;
  const targetId = payload.targetId;
  if (!sourceId || !targetId || String(sourceId) === String(targetId)) {
    throw ApiError.validation({ targetId: "Choose two different customers" });
  }
  const [source, target] = await Promise.all([
    Customer.findOne(notDeleted({ _id: sourceId })),
    Customer.findOne(notDeleted({ _id: targetId })),
  ]);
  if (!source || !target) throw ApiError.notFound("Customer not found");
  await Promise.all([
    Lead.updateMany({ customerId: source._id }, { customerId: target._id }),
    Booking.updateMany({ customerId: source._id }, { customerId: target._id }),
    Invoice.updateMany({ customerId: source._id }, { customerId: target._id }),
    Ticket.updateMany({ customerId: source._id }, { customerId: target._id }),
    Appointment.updateMany({ customerId: source._id }, { customerId: target._id }),
    Communication.updateMany({ customerId: source._id }, { customerId: target._id }),
    CustomerContact.updateMany({ customerId: source._id }, { customerId: target._id }),
  ]);
  source.deletedAt = new Date();
  source.status = "inactive";
  await source.save();
  await communicationService.create(
    { type: "system", body: `Merged customer ${source.code} into ${target.code}`, customerId: target._id },
    actor
  );
  await auditService.log({
    actor,
    action: "merge",
    module: "customers",
    resourceType: "Customer",
    resourceId: target._id,
    req,
    metadata: { sourceId: String(source._id), targetId: String(target._id) },
  });
  return getById(target._id);
}

async function addNote(id, payload, actor) {
  const customer = await Customer.findOne(notDeleted({ _id: id }));
  if (!customer) throw ApiError.notFound("Customer not found");
  return communicationService.create({ ...payload, customerId: id, type: payload.type || "note" }, actor);
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
  createOpportunity,
  listContacts,
  addContact,
  updateContact,
  removeContact,
  merge,
  addNote,
  findDuplicates,
};
