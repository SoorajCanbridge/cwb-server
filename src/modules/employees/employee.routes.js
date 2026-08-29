const Joi = require("joi");
const { crudRoutes, createController, objectId } = require("../../utils/moduleHttp");
const service = require("./employee.service");

const createSchema = Joi.object({
  body: Joi.object({
    userId: objectId,
    name: Joi.string().trim().min(2).required(),
    kind: Joi.string().valid("office", "captain", "driver"),
    department: Joi.string().allow(""),
    designation: Joi.string().allow(""),
    phone: Joi.string().allow(""),
    email: Joi.string().email().allow(""),
    joinDate: Joi.date(),
    baseSalaryPaise: Joi.number().integer().min(0),
    bankAccount: Joi.string().allow(""),
    ifsc: Joi.string().allow(""),
    pan: Joi.string().allow(""),
    emergencyName: Joi.string().allow(""),
    emergencyPhone: Joi.string().allow(""),
    licenseNumber: Joi.string().allow(""),
    licenseExpiresAt: Joi.date().allow(null),
    status: Joi.string().valid("active", "on_leave", "exited"),
    notes: Joi.string().allow(""),
  }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    userId: objectId.allow(null),
    name: Joi.string().trim().min(2),
    kind: Joi.string().valid("office", "captain", "driver"),
    department: Joi.string().allow(""),
    designation: Joi.string().allow(""),
    phone: Joi.string().allow(""),
    email: Joi.string().email().allow(""),
    joinDate: Joi.date(),
    exitDate: Joi.date().allow(null),
    baseSalaryPaise: Joi.number().integer().min(0),
    bankAccount: Joi.string().allow(""),
    ifsc: Joi.string().allow(""),
    pan: Joi.string().allow(""),
    emergencyName: Joi.string().allow(""),
    emergencyPhone: Joi.string().allow(""),
    licenseNumber: Joi.string().allow(""),
    licenseExpiresAt: Joi.date().allow(null),
    status: Joi.string().valid("active", "on_leave", "exited"),
    notes: Joi.string().allow(""),
  }).required(),
});

const controller = createController(service, {
  list: "Employees fetched",
  get: "Employee fetched",
  create: "Employee created",
  update: "Employee updated",
  key: "employee",
});

module.exports = crudRoutes({
  permissions: { view: "employees.view", create: "employees.create", update: "employees.update" },
  controller,
  createSchema,
  updateSchema,
});
