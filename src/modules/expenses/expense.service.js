const Expense = require("../../models/Expense");
const { createCrudService } = require("../../utils/crudFactory");
const { serializeExpense } = require("../../utils/erpSerializers");
const { nextCode } = require("../../utils/codes");
const ApiError = require("../../utils/ApiError");
const auditService = require("../audit/audit.service");

const base = createCrudService({
  Model: Expense,
  resourceName: "Expense",
  moduleName: "expenses",
  serialize: serializeExpense,
  searchFields: ["code", "description", "vendor"],
  sortFields: ["createdAt", "date", "amountPaise", "status"],
  populate: ["tripId", "submittedBy", "reviewedBy"],
  codePrefix: "CWB-EXP",
});

async function create(payload, actor, req) {
  return base.create(
    {
      ...payload,
      submittedBy: payload.submittedBy || actor?._id,
      status: payload.status || "submitted",
      kind: payload.tripId ? "trip" : payload.kind || "operational",
    },
    actor,
    req
  );
}

async function review(id, payload, actor, req) {
  const expense = await Expense.findOne({ _id: id, deletedAt: null });
  if (!expense) throw ApiError.notFound("Expense not found");
  if (!["approved", "rejected", "reviewed"].includes(payload.status)) {
    throw ApiError.validation({ status: "Invalid review status" });
  }
  expense.status = payload.status;
  expense.reviewedBy = actor?._id;
  expense.reviewNotes = payload.reviewNotes || "";
  await expense.save();
  await auditService.log({
    actor,
    action: payload.status,
    module: "expenses",
    resourceType: "Expense",
    resourceId: expense._id,
    req,
    metadata: payload,
  });
  return base.getById(id);
}

async function pay(id, actor, req) {
  const expense = await Expense.findOne({ _id: id, deletedAt: null });
  if (!expense) throw ApiError.notFound("Expense not found");
  if (expense.status !== "approved") throw ApiError.conflict("Only approved expenses can be marked paid");
  if (expense.payableStatus === "paid") throw ApiError.conflict("Expense already paid");
  expense.payableStatus = "paid";
  expense.paidAt = new Date();
  await expense.save();
  await auditService.log({
    actor,
    action: "pay",
    module: "expenses",
    resourceType: "Expense",
    resourceId: expense._id,
    req,
  });
  return base.getById(id);
}

module.exports = { ...base, create, review, pay };
