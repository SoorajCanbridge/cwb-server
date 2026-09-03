const TripAdvance = require("../../models/TripAdvance");
const ApiError = require("../../utils/ApiError");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { serializeAdvance } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const auditService = require("../audit/audit.service");
const captainService = require("../captain/captain.service");

async function withSpend(doc) {
  return captainService.serializeAdvanceWithSpend(doc);
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const sort = parseSort(query.sort, ["createdAt", "status", "requestedPaise"]);
  const filter = notDeleted();
  if (query.status) filter.status = query.status;
  if (query.tripId) filter.tripId = query.tripId;
  const [items, total] = await Promise.all([
    TripAdvance.find(filter).populate(["tripId", "captainId", "requestedBy", "approvedBy"]).sort(sort).skip(skip).limit(limit).lean(),
    TripAdvance.countDocuments(filter),
  ]);
  const serialized = [];
  for (const item of items) {
    serialized.push(await withSpend(item));
  }
  return { items: serialized, pagination: paginationMeta({ page, limit, total }) };
}

async function getById(id) {
  const doc = await TripAdvance.findOne(notDeleted({ _id: id })).populate(["tripId", "captainId", "requestedBy", "approvedBy"]).lean();
  if (!doc) throw ApiError.notFound("Advance not found");
  return withSpend(doc);
}

async function approve(id, payload, actor, req) {
  const doc = await TripAdvance.findOne(notDeleted({ _id: id }));
  if (!doc) throw ApiError.notFound("Advance not found");
  if (!["requested", "approved"].includes(doc.status)) throw ApiError.conflict("Advance cannot be approved in its current status");
  if (payload.status === "rejected") {
    doc.status = "rejected";
    doc.reviewNotes = payload.reviewNotes || "";
    doc.approvedBy = actor._id;
  } else {
    doc.status = "approved";
    doc.approvedPaise = payload.approvedPaise || doc.requestedPaise;
    doc.reviewNotes = payload.reviewNotes || "";
    doc.approvedBy = actor._id;
  }
  await doc.save();
  await auditService.log({ actor, action: doc.status, module: "advances", resourceType: "TripAdvance", resourceId: doc._id, req, metadata: payload });
  return getById(id);
}

async function pay(id, actor, req) {
  const doc = await TripAdvance.findOne(notDeleted({ _id: id }));
  if (!doc) throw ApiError.notFound("Advance not found");
  if (doc.status !== "approved") throw ApiError.conflict("Only approved advances can be marked paid");
  doc.status = "paid";
  doc.paidPaise = doc.approvedPaise || doc.requestedPaise;
  doc.paidAt = new Date();
  await doc.save();
  await auditService.log({ actor, action: "pay", module: "advances", resourceType: "TripAdvance", resourceId: doc._id, req });
  return getById(id);
}

async function settle(id, actor, req) {
  const doc = await TripAdvance.findOne(notDeleted({ _id: id }));
  if (!doc) throw ApiError.notFound("Advance not found");
  if (doc.status !== "paid") throw ApiError.conflict("Only paid advances can be settled");
  doc.status = "settled";
  doc.settledAt = new Date();
  await doc.save();
  await auditService.log({ actor, action: "settle", module: "advances", resourceType: "TripAdvance", resourceId: doc._id, req });
  return getById(id);
}

module.exports = { list, getById, approve, pay, settle, serializeAdvance };
