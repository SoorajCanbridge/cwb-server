const OfficeAttendance = require("../../models/OfficeAttendance");
const Employee = require("../../models/Employee");
const ApiError = require("../../utils/ApiError");
const { parsePagination, paginationMeta, parseSort } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { serializeAttendance } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const auditService = require("../audit/audit.service");

function dayStart(value) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query);
  const sort = parseSort(query.sort, ["date", "createdAt"]);
  const filter = {};
  if (query.employeeId) filter.employeeId = query.employeeId;
  if (query.from || query.to) {
    filter.date = {};
    if (query.from) filter.date.$gte = dayStart(query.from);
    if (query.to) {
      const to = dayStart(query.to);
      to.setHours(23, 59, 59, 999);
      filter.date.$lte = to;
    }
  }
  const [items, total] = await Promise.all([
    OfficeAttendance.find(filter).populate("employeeId").sort(sort).skip(skip).limit(limit).lean(),
    OfficeAttendance.countDocuments(filter),
  ]);
  return { items: items.map(serializeAttendance), pagination: paginationMeta({ page, limit, total }) };
}

async function upsert(payload, actor, req) {
  const employee = await Employee.findOne(notDeleted({ _id: payload.employeeId }));
  if (!employee) throw ApiError.validation({ employeeId: "Employee not found" });
  const date = dayStart(payload.date);
  const doc = await OfficeAttendance.findOneAndUpdate(
    { employeeId: employee._id, date },
    {
      $set: {
        status: payload.status || "present",
        checkInAt: payload.checkInAt || null,
        checkOutAt: payload.checkOutAt || null,
        notes: payload.notes || "",
        recordedBy: actor?._id,
      },
      $setOnInsert: {
        code: await nextCode("CWB-ATT"),
        employeeId: employee._id,
        date,
      },
    },
    { new: true, upsert: true }
  );
  await auditService.log({
    actor,
    action: "upsert",
    module: "attendance",
    resourceType: "OfficeAttendance",
    resourceId: doc._id,
    req,
    metadata: { employeeId: String(employee._id), status: doc.status },
  });
  return serializeAttendance(await OfficeAttendance.findById(doc._id).populate("employeeId").lean());
}

module.exports = { list, upsert };
