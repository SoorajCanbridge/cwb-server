const Lead = require("../../models/Lead");
const Customer = require("../../models/Customer");
const Appointment = require("../../models/Appointment");
const Communication = require("../../models/Communication");
const LeadCategory = require("../../models/LeadCategory");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { normalizePhone } = require("../../utils/phone");
const { notDeleted } = require("../../utils/crudFactory");
const { serializeLead } = require("../../utils/erpSerializers");
const auditService = require("../audit/audit.service");
const communicationService = require("../communications/communication.service");
const ApiError = require("../../utils/ApiError");

const POPULATE = ["assignedTo", "customerId", "categoryId", "destinationId"];
const OPEN_STATUSES = ["new", "contacted", "qualified", "quotation", "negotiation"];

function emptyToNull(value) {
  return value === "" || value === undefined ? null : value;
}

async function timeline(leadId, actor, payload) {
  return communicationService.create({ ...payload, leadId, customerId: payload.customerId }, actor);
}

async function findDuplicates({ phoneNormalized, excludeId }) {
  if (!phoneNormalized) return [];
  const filter = notDeleted({ phoneNormalized });
  if (excludeId) filter._id = { $ne: excludeId };
  const leads = await Lead.find(filter).populate("categoryId").sort({ createdAt: -1 }).limit(5).lean();
  const customers = await Customer.find(filter).limit(5).lean();
  return {
    leads: leads.map(serializeLead),
    customers: customers.map((item) => ({ id: String(item._id), code: item.code, name: item.name, phone: item.phone })),
  };
}

function applyListFilters(query, actor) {
  const filter = notDeleted();
  if (query.status) filter.status = query.status;
  if (query.kind) filter.kind = query.kind;
  if (query.source) filter.source = query.source;
  if (query.categoryId) filter.categoryId = query.categoryId;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.priority) filter.priority = query.priority;
  if (query.mine === "1" && actor?._id) filter.assignedTo = actor._id;
  else if (query.unassigned === "1") filter.assignedTo = null;
  else if (query.assignedTo) filter.assignedTo = query.assignedTo;

  if (query.followUp === "overdue") {
    filter.nextFollowUpAt = { $lt: new Date() };
    filter.status = filter.status || { $nin: ["booked", "lost"] };
  } else if (query.followUp === "today") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    filter.nextFollowUpAt = { $gte: start, $lte: end };
  } else if (query.followUp === "upcoming") {
    filter.nextFollowUpAt = { $gt: new Date() };
  }

  const search = query.q || query.search;
  if (search) {
    const phone = normalizePhone(search);
    filter.$or = [
      { name: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
      { code: { $regex: search, $options: "i" } },
      { destination: { $regex: search, $options: "i" } },
      { phone: { $regex: search, $options: "i" } },
    ];
    if (phone) filter.$or.push({ phoneNormalized: phone });
  }
  return filter;
}

async function list(query, actor) {
  const filter = applyListFilters(query, actor);
  const sort = parseSort(query.sort, ["createdAt", "name", "status", "nextFollowUpAt", "priority"]);

  if (query.view === "pipeline") {
    const groups = {};
    const statuses = ["new", "contacted", "qualified", "quotation", "negotiation", "booked", "lost"];
    await Promise.all(
      statuses.map(async (status) => {
        const items = await Lead.find({ ...filter, status })
          .populate(POPULATE)
          .sort({ nextFollowUpAt: 1, createdAt: -1 })
          .limit(50)
          .lean();
        groups[status] = { items: items.map(serializeLead), total: await Lead.countDocuments({ ...filter, status }) };
      })
    );
    return { groups };
  }

  const { page, limit, skip } = parsePagination(query);
  const [items, total] = await Promise.all([
    Lead.find(filter).populate(POPULATE).sort(sort).skip(skip).limit(limit).lean(),
    Lead.countDocuments(filter),
  ]);
  return { items: items.map(serializeLead), pagination: paginationMeta({ page, limit, total }) };
}

async function stats(query, actor) {
  const filter = applyListFilters({ ...query, status: undefined, followUp: undefined }, actor);
  const [byStatus, overdue, unassigned, byCategory] = await Promise.all([
    Lead.aggregate([{ $match: filter }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    Lead.countDocuments({ ...filter, status: { $nin: ["booked", "lost"] }, nextFollowUpAt: { $lt: new Date() } }),
    Lead.countDocuments({ ...filter, assignedTo: null, status: { $nin: ["booked", "lost"] } }),
    Lead.aggregate([{ $match: filter }, { $group: { _id: "$categoryId", count: { $sum: 1 } } }]),
  ]);
  return {
    byStatus: Object.fromEntries(byStatus.map((row) => [row._id || "unknown", row.count])),
    overdueFollowUps: overdue,
    unassigned,
    byCategory: byCategory.map((row) => ({ categoryId: row._id ? String(row._id) : "", count: row.count })),
  };
}

async function getById(id) {
  const lead = await Lead.findOne(notDeleted({ _id: id })).populate(POPULATE).lean();
  if (!lead) throw ApiError.notFound("Lead not found");
  const phoneNormalized = lead.phoneNormalized || normalizePhone(lead.phone);
  const [communications, appointments, duplicates] = await Promise.all([
    communicationService.list({ leadId: id, limit: 50 }),
    Appointment.find({ leadId: id }).populate("assignedTo").sort({ startAt: 1 }).lean(),
    findDuplicates({ phoneNormalized, excludeId: id }),
  ]);
  return {
    ...serializeLead(lead),
    communications: communications.items,
    appointments: appointments.map((item) => ({
      id: String(item._id),
      code: item.code,
      title: item.title,
      type: item.type,
      startAt: item.startAt,
      status: item.status,
      assignedTo: item.assignedTo ? { id: String(item.assignedTo._id), name: item.assignedTo.name } : null,
    })),
    duplicates,
  };
}

async function create(payload, actor, req) {
  const phoneNormalized = normalizePhone(payload.phone);
  const duplicates = await findDuplicates({ phoneNormalized });
  if (!payload.force && (duplicates.leads.length || duplicates.customers.length)) {
    throw ApiError.conflict("A lead or customer with this phone already exists", { matches: duplicates });
  }
  let categoryId = emptyToNull(payload.categoryId);
  if (!categoryId) {
    const fallback = await LeadCategory.findOne({ deletedAt: null, isActive: true }).sort({ sortOrder: 1 });
    categoryId = fallback?._id || null;
  }
  const assignedTo = emptyToNull(payload.assignedTo) || actor?._id || null;
  const lead = await Lead.create({
    name: payload.name,
    phone: payload.phone,
    phoneNormalized,
    email: payload.email || "",
    location: payload.location || "",
    travelRequirement: payload.travelRequirement || "",
    destination: payload.destination || "",
    destinationId: emptyToNull(payload.destinationId),
    packageId: emptyToNull(payload.packageId),
    preferredTripId: emptyToNull(payload.preferredTripId),
    categoryId,
    kind: payload.kind || "enquiry",
    travelDate: emptyToNull(payload.travelDate),
    peopleCount: payload.peopleCount || 1,
    budgetPaise: payload.budgetPaise || 0,
    source: payload.source || "manual",
    status: payload.status || "new",
    priority: payload.priority || "normal",
    tags: payload.tags || [],
    assignedTo,
    assignedAt: assignedTo ? new Date() : null,
    customerId: emptyToNull(payload.customerId),
    notes: payload.notes || "",
    branchId: emptyToNull(payload.branchId),
    code: await nextCode("CWB-LED"),
  });
  await auditService.log({ actor, action: "create", module: "leads", resourceType: "Lead", resourceId: lead._id, req });
  await timeline(lead._id, actor, { type: "system", body: "Lead created", customerId: lead.customerId });
  return getById(lead._id);
}

async function update(id, payload, actor, req) {
  const lead = await Lead.findOne(notDeleted({ _id: id }));
  if (!lead) throw ApiError.notFound("Lead not found");
  if (payload.phone) lead.phoneNormalized = normalizePhone(payload.phone);
  ["name", "phone", "email", "location", "travelRequirement", "destination", "peopleCount", "budgetPaise", "source", "priority", "notes", "tags", "travelDate", "lostNotes"].forEach((field) => {
    if (payload[field] !== undefined) lead[field] = payload[field];
  });
  ["destinationId", "packageId", "preferredTripId", "categoryId", "branchId", "customerId"].forEach((field) => {
    if (payload[field] !== undefined) lead[field] = emptyToNull(payload[field]);
  });
  if (payload.kind) lead.kind = payload.kind;
  await lead.save();
  await auditService.log({ actor, action: "update", module: "leads", resourceType: "Lead", resourceId: lead._id, req, metadata: payload });
  return getById(lead._id);
}

async function remove(id, actor, req) {
  const lead = await Lead.findOne(notDeleted({ _id: id }));
  if (!lead) throw ApiError.notFound("Lead not found");
  lead.deletedAt = new Date();
  await lead.save();
  await auditService.log({ actor, action: "delete", module: "leads", resourceType: "Lead", resourceId: lead._id, req });
  return { id: String(lead._id) };
}

async function setStatus(id, payload, actor, req) {
  const lead = await Lead.findOne(notDeleted({ _id: id }));
  if (!lead) throw ApiError.notFound("Lead not found");
  const status = payload.status;
  if (status === "lost" && !payload.lostReason) throw ApiError.validation({ lostReason: "Lost reason is required" });
  if (status === "booked" && !lead.customerId) throw ApiError.validation({ customerId: "Convert the lead to a customer before marking booked" });
  const previous = lead.status;
  lead.status = status;
  if (status === "lost") {
    lead.lostReason = payload.lostReason;
    lead.lostNotes = payload.lostNotes || "";
  }
  await lead.save();
  await timeline(lead._id, actor, {
    type: "status_change",
    body: payload.note || `Status ${previous} → ${status}`,
    customerId: lead.customerId,
  });
  await auditService.log({ actor, action: "status", module: "leads", resourceType: "Lead", resourceId: lead._id, req, metadata: { previous, status } });
  return getById(lead._id);
}

async function assign(id, payload, actor, req) {
  const lead = await Lead.findOne(notDeleted({ _id: id }));
  if (!lead) throw ApiError.notFound("Lead not found");
  lead.assignedTo = emptyToNull(payload.assignedTo);
  lead.assignedAt = lead.assignedTo ? new Date() : null;
  await lead.save();
  await timeline(lead._id, actor, { type: "assignment", body: "Lead assignment updated", customerId: lead.customerId });
  await auditService.log({ actor, action: "assign", module: "leads", resourceType: "Lead", resourceId: lead._id, req });
  return getById(lead._id);
}

async function convert(id, payload, actor, req) {
  const lead = await Lead.findOne(notDeleted({ _id: id }));
  if (!lead) throw ApiError.notFound("Lead not found");
  let customer = null;
  let created = false;
  if (payload?.customerId) {
    customer = await Customer.findOne(notDeleted({ _id: payload.customerId }));
  }
  if (!customer && lead.customerId) {
    customer = await Customer.findOne(notDeleted({ _id: lead.customerId }));
  }
  const phoneNormalized = lead.phoneNormalized || normalizePhone(lead.phone);
  if (!customer) customer = await Customer.findOne(notDeleted({ phoneNormalized }));
  if (!customer) {
    customer = await Customer.create({
      code: await nextCode("CWB-CUS"),
      name: lead.name,
      phone: lead.phone,
      phoneNormalized,
      email: lead.email,
      location: lead.location,
      source: lead.source,
      notes: lead.notes,
      branchId: lead.branchId,
      ownerId: lead.assignedTo,
      whatsappPhone: lead.phone,
    });
    created = true;
  }
  lead.customerId = customer._id;
  if (OPEN_STATUSES.includes(lead.status) || lead.status === "new") {
    if (["new", "contacted"].includes(lead.status)) lead.status = "qualified";
  }
  await lead.save();
  await timeline(lead._id, actor, { type: "system", body: created ? "Converted to new customer" : "Linked to existing customer", customerId: customer._id });
  await auditService.log({ actor, action: "convert", module: "leads", resourceType: "Lead", resourceId: lead._id, req });
  return { lead: await getById(lead._id), customer: { id: String(customer._id), code: customer.code, name: customer.name, phone: customer.phone }, created };
}

async function listAssignees() {
  const User = require("../../models/User");
  const users = await User.find({ deletedAt: null, status: "active" }).select("name email").sort({ name: 1 }).limit(200).lean();
  return users.map((user) => ({ id: String(user._id), name: user.name, email: user.email }));
}

async function addActivity(id, payload, actor, req) {
  const lead = await Lead.findOne(notDeleted({ _id: id }));
  if (!lead) throw ApiError.notFound("Lead not found");
  const type = payload.type || "note";
  const item = await timeline(lead._id, actor, {
    type,
    channel: payload.channel || (type === "call" ? "phone" : type === "whatsapp" ? "whatsapp" : "note"),
    body: payload.body,
    outcome: payload.outcome || "",
    nextFollowUpAt: payload.nextFollowUpAt || null,
    customerId: lead.customerId,
    direction: payload.direction || "outbound",
    subject: payload.subject || "",
  });
  if (["call", "whatsapp", "visit", "email"].includes(type)) {
    lead.lastContactedAt = new Date();
    if (["new"].includes(lead.status)) lead.status = "contacted";
  }
  if (payload.nextFollowUpAt) lead.nextFollowUpAt = payload.nextFollowUpAt;
  await lead.save();
  await auditService.log({ actor, action: "activity", module: "leads", resourceType: "Lead", resourceId: lead._id, req });
  return item;
}

module.exports = {
  list,
  stats,
  getById,
  create,
  update,
  remove,
  setStatus,
  assign,
  convert,
  addActivity,
  listAssignees,
  findDuplicates,
  OPEN_STATUSES,
};
