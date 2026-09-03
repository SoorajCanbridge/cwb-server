const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const Lead = require("../../models/Lead");
const Customer = require("../../models/Customer");
const Booking = require("../../models/Booking");
const Trip = require("../../models/Trip");
const Quotation = require("../../models/Quotation");
const { normalizePhone } = require("../../utils/phone");

function allowed(req, permission) {
  return req.isSuperAdmin || (req.permissions || []).includes(permission);
}

function regex(q) {
  return { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
}

async function search(req, res) {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return success(res, { message: "Search", data: { items: [] } });
  const rx = regex(q);
  const phone = normalizePhone(q);
  const tasks = [];

  if (allowed(req, "leads.view")) {
    const or = [{ name: rx }, { code: rx }, { phone: rx }, { email: rx }];
    if (phone.length >= 6) or.push({ phoneNormalized: { $regex: phone } });
    tasks.push(
      Lead.find({ deletedAt: null, $or: or }).select("name code phone status").limit(5).lean().then((rows) =>
        rows.map((row) => ({ type: "lead", id: String(row._id), title: row.name, subtitle: `${row.code} · ${row.phone} · ${row.status}`, href: `/leads/${row._id}` }))
      )
    );
  }
  if (allowed(req, "customers.view")) {
    const or = [{ name: rx }, { code: rx }, { phone: rx }, { email: rx }];
    if (phone.length >= 6) or.push({ phoneNormalized: { $regex: phone } });
    tasks.push(
      Customer.find({ deletedAt: null, $or: or }).select("name code phone").limit(5).lean().then((rows) =>
        rows.map((row) => ({ type: "customer", id: String(row._id), title: row.name, subtitle: `${row.code} · ${row.phone}`, href: `/customers/${row._id}` }))
      )
    );
  }
  if (allowed(req, "bookings.view")) {
    tasks.push(
      Booking.find({ deletedAt: null, $or: [{ code: rx }, { "passengers.name": rx }, { "passengers.phone": rx }] })
        .populate("customerId", "name")
        .select("code status customerId passengerCount")
        .limit(5)
        .lean()
        .then((rows) => rows.map((row) => ({ type: "booking", id: String(row._id), title: row.code, subtitle: `${row.customerId?.name || ""} · ${row.passengerCount} pax · ${row.status}`, href: `/bookings/${row._id}` })))
    );
  }
  if (allowed(req, "trips.view")) {
    tasks.push(
      Trip.find({ deletedAt: null, $or: [{ name: rx }, { code: rx }, { "vehicle.number": rx }] }).select("name code status startAt").limit(5).lean().then((rows) =>
        rows.map((row) => ({ type: "trip", id: String(row._id), title: row.name, subtitle: `${row.code} · ${row.status} · ${new Date(row.startAt).toLocaleDateString("en-IN")}`, href: `/trips/${row._id}` }))
      )
    );
  }
  if (allowed(req, "quotations.view")) {
    tasks.push(
      Quotation.find({ deletedAt: null, $or: [{ code: rx }, { title: rx }, { "recipient.name": rx }, { "recipient.phone": rx }] }).select("code title status recipient totalPaise").limit(5).lean().then((rows) =>
        rows.map((row) => ({ type: "quotation", id: String(row._id), title: `${row.code} · ${row.recipient?.name || row.title}`, subtitle: `${row.status} · ₹${(row.totalPaise / 100).toLocaleString("en-IN")}`, href: `/quotations/${row._id}` }))
      )
    );
  }
  const groups = await Promise.all(tasks);
  return success(res, { message: "Search", data: { items: groups.flat() } });
}

const router = express.Router();
router.use(authenticate);
router.get("/", validate(Joi.object({ query: Joi.object({ q: Joi.string().allow("").max(80) }) })), catchAsync(search));

module.exports = router;
