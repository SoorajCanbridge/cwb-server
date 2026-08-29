const Ticket = require("../../models/Ticket");
const { createCrudService } = require("../../utils/crudFactory");
const { serializeTicket } = require("../../utils/erpSerializers");
const ApiError = require("../../utils/ApiError");
const auditService = require("../audit/audit.service");

const base = createCrudService({
  Model: Ticket,
  resourceName: "Ticket",
  moduleName: "tickets",
  serialize: serializeTicket,
  searchFields: ["code", "title", "description"],
  sortFields: ["createdAt", "priority", "status"],
  populate: ["customerId", "tripId", "assignedTo", "createdBy"],
  codePrefix: "CWB-TKT",
});

async function create(payload, actor, req) {
  const priority = payload.kind === "emergency" && !payload.priority ? "critical" : payload.priority;
  return base.create({ ...payload, createdBy: actor?._id, priority: priority || "normal" }, actor, req);
}

async function update(id, payload, actor, req) {
  if (payload.status === "closed" || payload.status === "resolved") {
    const ticket = await Ticket.findById(id);
    if (!ticket) throw ApiError.notFound("Ticket not found");
    ticket.set(payload);
    ticket.closedAt = ticket.closedAt || new Date();
    await ticket.save();
    await auditService.log({ actor, action: "update", module: "tickets", resourceType: "Ticket", resourceId: ticket._id, req, metadata: payload });
    return base.getById(id);
  }
  return base.update(id, payload, actor, req);
}

module.exports = { ...base, create, update };
