const Employee = require("../../models/Employee");
const User = require("../../models/User");
const Trip = require("../../models/Trip");
const OfficeAttendance = require("../../models/OfficeAttendance");
const PayrollLine = require("../../models/PayrollLine");
const ApiError = require("../../utils/ApiError");
const { createCrudService, notDeleted } = require("../../utils/crudFactory");
const { serializeEmployee } = require("../../utils/erpSerializers");
const { nextCode } = require("../../utils/codes");
const auditService = require("../audit/audit.service");

const base = createCrudService({
  Model: Employee,
  resourceName: "Employee",
  moduleName: "employees",
  serialize: serializeEmployee,
  searchFields: ["code", "name", "email", "phone", "designation"],
  sortFields: ["createdAt", "name", "kind", "status"],
  populate: ["userId"],
  codePrefix: "CWB-EMP",
});

async function create(payload, actor, req) {
  if (payload.userId) {
    const user = await User.findOne({ _id: payload.userId, deletedAt: null });
    if (!user) throw ApiError.validation({ userId: "User not found" });
    const existing = await Employee.findOne(notDeleted({ userId: payload.userId }));
    if (existing) throw ApiError.conflict("This user already has an employee profile");
    if (!payload.name) payload.name = user.name;
    if (!payload.email) payload.email = user.email;
  }
  return base.create(payload, actor, req);
}

async function getById(id) {
  const employee = await Employee.findOne(notDeleted({ _id: id })).populate("userId").lean();
  if (!employee) throw ApiError.notFound("Employee not found");
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0, 23, 59, 59, 999);
  const userId = employee.userId?._id || employee.userId;
  const [trips, attendance, lastPayroll] = await Promise.all([
    userId
      ? Trip.find(notDeleted({ $or: [{ captainId: userId }, { driverId: userId }] }))
          .sort({ startAt: -1 })
          .limit(20)
          .lean()
      : [],
    OfficeAttendance.find({ employeeId: employee._id, date: { $gte: monthStart, $lte: monthEnd } })
      .sort({ date: 1 })
      .lean(),
    PayrollLine.findOne({ employeeId: employee._id }).sort({ createdAt: -1 }).populate("periodId").lean(),
  ]);
  return serializeEmployee({
    ...employee,
    trips: trips.map((trip) => ({
      id: String(trip._id),
      code: trip.code,
      name: trip.name,
      startAt: trip.startAt,
      status: trip.status,
    })),
    attendance: attendance.map((row) => ({
      id: String(row._id),
      date: row.date,
      status: row.status,
    })),
    lastPayroll: lastPayroll
      ? {
          periodId: lastPayroll.periodId ? String(lastPayroll.periodId._id || lastPayroll.periodId) : "",
          periodCode: lastPayroll.periodId?.code || "",
          netPaise: lastPayroll.netPaise,
        }
      : null,
  });
}

async function update(id, payload, actor, req) {
  const employee = await Employee.findOne(notDeleted({ _id: id }));
  if (!employee) throw ApiError.notFound("Employee not found");
  if (payload.baseSalaryPaise != null && payload.baseSalaryPaise !== employee.baseSalaryPaise) {
    await auditService.log({
      actor,
      action: "salary",
      module: "employees",
      resourceType: "Employee",
      resourceId: employee._id,
      req,
      metadata: { from: employee.baseSalaryPaise, to: payload.baseSalaryPaise },
    });
  }
  return base.update(id, payload, actor, req);
}

module.exports = { ...base, create, getById, update };
