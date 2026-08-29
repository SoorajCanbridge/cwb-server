const Communication = require("../../models/Communication");
const { serializeCommunication } = require("../../utils/erpSerializers");
const { parsePagination, paginationMeta } = require("../../utils/pagination");

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};
  ["leadId", "customerId", "bookingId", "tripId", "ticketId"].forEach((field) => {
    if (query[field]) filter[field] = query[field];
  });
  const [items, total] = await Promise.all([
    Communication.find(filter).populate("createdBy").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Communication.countDocuments(filter),
  ]);
  return { items: items.map(serializeCommunication), pagination: paginationMeta({ page, limit, total }) };
}

async function create(payload, actor) {
  const doc = await Communication.create({ ...payload, createdBy: actor?._id });
  return serializeCommunication(await Communication.findById(doc._id).populate("createdBy").lean());
}

module.exports = { list, create };
