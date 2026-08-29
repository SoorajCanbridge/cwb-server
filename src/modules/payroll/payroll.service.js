const PayrollPeriod = require("../../models/PayrollPeriod");
const PayrollLine = require("../../models/PayrollLine");
const PayrollAdjustment = require("../../models/PayrollAdjustment");
const Incentive = require("../../models/Incentive");
const Commission = require("../../models/Commission");
const Employee = require("../../models/Employee");
const Booking = require("../../models/Booking");
const ApiError = require("../../utils/ApiError");
const { parsePagination, paginationMeta } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { serializePayrollPeriod, serializePayrollLine } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const auditService = require("../audit/audit.service");
const bookingService = require("../bookings/booking.service");

function periodBounds(year, month) {
  const startAt = new Date(year, month - 1, 1);
  const endAt = new Date(year, month, 0, 23, 59, 59, 999);
  return { startAt, endAt };
}

function netOf(line) {
  return (line.basePaise || 0) + (line.incentivePaise || 0) + (line.commissionPaise || 0) + (line.adjustmentPaise || 0);
}

async function attachPeriod(period) {
  const [lines, adjustments] = await Promise.all([
    PayrollLine.find({ periodId: period._id }).lean(),
    PayrollAdjustment.find({ periodId: period._id }).lean(),
  ]);
  const extraByEmployee = {};
  adjustments.forEach((row) => {
    const key = String(row.employeeId);
    extraByEmployee[key] = (extraByEmployee[key] || 0) + row.amountPaise;
  });
  const serializedLines = lines.map((line) => {
    const extra = extraByEmployee[String(line.employeeId)] || 0;
    return serializePayrollLine({
      ...line,
      adjustmentPaise: (line.adjustmentPaise || 0) + extra,
      netPaise: netOf(line) + extra,
    });
  });
  const totals = serializedLines.reduce(
    (acc, line) => {
      acc.basePaise += line.basePaise;
      acc.incentivePaise += line.incentivePaise;
      acc.commissionPaise += line.commissionPaise;
      acc.adjustmentPaise += line.adjustmentPaise;
      acc.netPaise += line.netPaise;
      return acc;
    },
    { basePaise: 0, incentivePaise: 0, commissionPaise: 0, adjustmentPaise: 0, netPaise: 0 }
  );
  return serializePayrollPeriod({
    ...period,
    lines: serializedLines,
    adjustments: adjustments.map((row) => ({
      id: String(row._id),
      employeeId: String(row.employeeId),
      amountPaise: row.amountPaise,
      reason: row.reason,
      createdAt: row.createdAt,
    })),
    totals,
  });
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.year) filter.year = Number(query.year);
  const [items, total] = await Promise.all([
    PayrollPeriod.find(filter).sort({ year: -1, month: -1 }).skip(skip).limit(limit).lean(),
    PayrollPeriod.countDocuments(filter),
  ]);
  const periods = await Promise.all(items.map((item) => attachPeriod(item)));
  return { items: periods, pagination: paginationMeta({ page, limit, total }) };
}

async function getById(id) {
  const period = await PayrollPeriod.findById(id).lean();
  if (!period) throw ApiError.notFound("Payroll period not found");
  return attachPeriod(period);
}

async function harvestCommissions(startAt, endAt) {
  const bookings = await Booking.find(
    notDeleted({
      status: { $in: ["fully_paid", "completed"] },
      updatedAt: { $gte: startAt, $lte: endAt },
    })
  );
  for (const booking of bookings) {
    await bookingService.ensureCommission(booking);
  }
}

async function generate(payload, actor, req) {
  const year = Number(payload.year);
  const month = Number(payload.month);
  if (!year || !month) throw ApiError.validation({ month: "Year and month are required" });
  const existing = await PayrollPeriod.findOne({ year, month });
  if (existing) throw ApiError.conflict("Payroll already generated for this month");
  const { startAt, endAt } = periodBounds(year, month);
  await harvestCommissions(startAt, endAt);

  const employees = await Employee.find(notDeleted({ status: { $in: ["active", "on_leave"] } }));
  const period = await PayrollPeriod.create({
    code: await nextCode("CWB-PRL"),
    year,
    month,
    startAt,
    endAt,
    status: "draft",
    notes: payload.notes || "",
  });

  for (const employee of employees) {
    const incentives = await Incentive.find({
      employeeId: employee._id,
      periodId: null,
      date: { $gte: startAt, $lte: endAt },
    });
    const commissions = employee.userId
      ? await Commission.find({
          $or: [{ employeeId: employee._id }, { salespersonId: employee.userId, employeeId: null }],
          periodId: null,
        })
      : await Commission.find({ employeeId: employee._id, periodId: null });
    const incentivePaise = incentives.reduce((sum, row) => sum + row.amountPaise, 0);
    const commissionPaise = commissions.reduce((sum, row) => sum + row.amountPaise, 0);
    const line = {
      periodId: period._id,
      employeeId: employee._id,
      name: employee.name,
      kind: employee.kind,
      basePaise: employee.baseSalaryPaise || 0,
      incentivePaise,
      commissionPaise,
      adjustmentPaise: 0,
    };
    line.netPaise = netOf(line);
    await PayrollLine.create(line);
    if (incentives.length) {
      await Incentive.updateMany({ _id: { $in: incentives.map((row) => row._id) } }, { $set: { periodId: period._id } });
    }
    if (commissions.length) {
      await Commission.updateMany(
        { _id: { $in: commissions.map((row) => row._id) } },
        { $set: { periodId: period._id, employeeId: employee._id } }
      );
    }
  }

  await auditService.log({
    actor,
    action: "create",
    module: "payroll",
    resourceType: "PayrollPeriod",
    resourceId: period._id,
    req,
    metadata: { year, month },
  });
  return getById(period._id);
}

async function findPeriod(id) {
  const period = await PayrollPeriod.findById(id);
  if (!period) throw ApiError.notFound("Payroll period not found");
  return period;
}

async function approve(id, actor, req) {
  const period = await findPeriod(id);
  if (period.status !== "draft") throw ApiError.conflict("Only draft payroll can be approved");
  period.status = "approved";
  await period.save();
  await auditService.log({ actor, action: "approve", module: "payroll", resourceType: "PayrollPeriod", resourceId: period._id, req });
  return getById(period._id);
}

async function lock(id, actor, req) {
  const period = await findPeriod(id);
  if (period.status === "locked") throw ApiError.conflict("Payroll already locked");
  if (period.status !== "approved") throw ApiError.conflict("Approve payroll before locking");
  period.status = "locked";
  period.lockedAt = new Date();
  period.lockedBy = actor?._id;
  await period.save();
  await auditService.log({ actor, action: "lock", module: "payroll", resourceType: "PayrollPeriod", resourceId: period._id, req });
  return getById(period._id);
}

async function updateLine(periodId, lineId, payload, actor, req) {
  const period = await findPeriod(periodId);
  if (period.status === "locked") throw ApiError.conflict("Locked payroll lines cannot be edited");
  const line = await PayrollLine.findOne({ _id: lineId, periodId: period._id });
  if (!line) throw ApiError.notFound("Payroll line not found");
  ["basePaise", "incentivePaise", "commissionPaise", "adjustmentPaise"].forEach((field) => {
    if (payload[field] != null) line[field] = payload[field];
  });
  line.netPaise = netOf(line);
  await line.save();
  await auditService.log({
    actor,
    action: "update",
    module: "payroll",
    resourceType: "PayrollLine",
    resourceId: line._id,
    req,
    metadata: payload,
  });
  return getById(period._id);
}

async function addAdjustment(periodId, payload, actor, req) {
  const period = await findPeriod(periodId);
  const employee = await Employee.findOne(notDeleted({ _id: payload.employeeId }));
  if (!employee) throw ApiError.validation({ employeeId: "Employee not found" });
  const adjustment = await PayrollAdjustment.create({
    periodId: period._id,
    employeeId: employee._id,
    amountPaise: payload.amountPaise,
    reason: payload.reason,
    createdBy: actor?._id,
  });
  await auditService.log({
    actor,
    action: "adjust",
    module: "payroll",
    resourceType: "PayrollAdjustment",
    resourceId: adjustment._id,
    req,
    metadata: { periodId: String(period._id), amountPaise: payload.amountPaise },
  });
  return getById(period._id);
}

async function addIncentive(payload, actor, req) {
  const employee = await Employee.findOne(notDeleted({ _id: payload.employeeId }));
  if (!employee) throw ApiError.validation({ employeeId: "Employee not found" });
  const incentive = await Incentive.create({
    employeeId: employee._id,
    amountPaise: payload.amountPaise,
    date: payload.date || new Date(),
    note: payload.note || "",
    tripId: payload.tripId || null,
  });
  await auditService.log({
    actor,
    action: "create",
    module: "payroll",
    resourceType: "Incentive",
    resourceId: incentive._id,
    req,
  });
  return {
    id: String(incentive._id),
    employeeId: String(employee._id),
    amountPaise: incentive.amountPaise,
    date: incentive.date,
    note: incentive.note,
  };
}

module.exports = { list, getById, generate, approve, lock, updateLine, addAdjustment, addIncentive };
