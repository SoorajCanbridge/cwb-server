const express = require("express");
const { success } = require("../../utils/ApiResponse");
const catchAsync = require("../../utils/catchAsync");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./report.service");

async function dashboard(req, res) {
  const data = await service.dashboard();
  return success(res, { message: "Dashboard fetched", data });
}
async function bookings(req, res) {
  const data = await service.bookingsReport(req.query);
  return success(res, { message: "Booking report fetched", data });
}
async function trips(req, res) {
  const data = await service.tripsReport(req.query);
  return success(res, { message: "Trip report fetched", data });
}
async function finance(req, res) {
  const data = await service.financeReport();
  return success(res, { message: "Finance report fetched", data });
}
async function receivables(req, res) {
  const data = await service.receivablesReport();
  return success(res, { message: "Receivables fetched", data });
}
async function payables(req, res) {
  const data = await service.payablesReport();
  return success(res, { message: "Payables fetched", data });
}
async function profitability(req, res) {
  const data = await service.profitabilityReport();
  return success(res, { message: "Profitability fetched", data });
}
async function payroll(req, res) {
  const data = await service.payrollReport();
  return success(res, { message: "Payroll report fetched", data });
}

const router = express.Router();
router.use(authenticate);
router.use(requirePermission("reports.view"));
router.get("/dashboard", catchAsync(dashboard));
router.get("/bookings", catchAsync(bookings));
router.get("/trips", catchAsync(trips));
router.get("/finance", catchAsync(finance));
router.get("/receivables", catchAsync(receivables));
router.get("/payables", catchAsync(payables));
router.get("/profitability", catchAsync(profitability));
router.get("/payroll", catchAsync(payroll));

module.exports = router;
