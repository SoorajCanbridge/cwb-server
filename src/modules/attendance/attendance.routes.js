const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./attendance.service");

const upsertSchema = Joi.object({
  body: Joi.object({
    employeeId: objectId.required(),
    date: Joi.date().required(),
    status: Joi.string().valid("present", "absent", "half_day", "leave", "holiday").required(),
    checkInAt: Joi.date().allow(null),
    checkOutAt: Joi.date().allow(null),
    notes: Joi.string().allow(""),
  }).required(),
});

async function list(req, res) {
  const data = await service.list(req.query);
  return success(res, { message: "Attendance fetched", data });
}

async function upsert(req, res) {
  const item = await service.upsert(req.body, req.user, req);
  return success(res, { message: "Attendance saved", data: { attendance: item } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", requirePermission("attendance.view"), catchAsync(list));
router.post("/", requirePermission("attendance.update"), validate(upsertSchema), catchAsync(upsert));

module.exports = router;
