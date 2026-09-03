const Trip = require("../models/Trip");
const Booking = require("../models/Booking");
const Employee = require("../models/Employee");
const Settings = require("../models/Settings");
const { notify } = require("../modules/notifications/dispatcher");
const tripEvents = require("../modules/tripEvents/tripEvent.service");

async function settings() {
  return (await Settings.findOne({ key: "app" }).lean()) || {};
}

function prepOpensAt(startAt, hours) {
  return new Date(new Date(startAt).getTime() - (hours ?? 24) * 60 * 60 * 1000);
}

/**
 * Trips whose preparation window (T - prepWindowHours) has opened get a captain notification.
 * Also back-fills prepOpensAt for trips created before the field existed.
 */
async function openPrepWindows() {
  const cfg = await settings();
  const now = new Date();
  const missing = await Trip.find({ deletedAt: null, prepOpensAt: null, status: { $in: ["scheduled", "assigned"] } }).select("startAt");
  for (const trip of missing) {
    await Trip.updateOne({ _id: trip._id }, { $set: { prepOpensAt: prepOpensAt(trip.startAt, cfg.prepWindowHours) } });
  }

  const due = await Trip.find({
    deletedAt: null,
    status: { $in: ["scheduled", "assigned"] },
    prepOpensAt: { $lte: now },
    prepNotifiedAt: null,
    captainId: { $ne: null },
  });
  for (const trip of due) {
    await notify("trip.prep_open", { trip });
    trip.prepNotifiedAt = now;
    await trip.save();
  }
  return { count: due.length };
}

/** Customers get a WhatsApp/SMS reminder once the prep window opens (same T-24h horizon). */
async function sendCustomerReminders() {
  const now = new Date();
  const trips = await Trip.find({
    deletedAt: null,
    status: { $in: ["scheduled", "assigned", "ready"] },
    prepOpensAt: { $lte: now },
    customerReminderSentAt: null,
    startAt: { $gt: now },
  }).populate("captainId");
  let sent = 0;
  for (const trip of trips) {
    const bookings = await Booking.find({ tripId: trip._id, deletedAt: null, status: { $in: ["confirmed", "partially_paid", "fully_paid"] } }).populate("customerId");
    let captain = null;
    if (trip.captainId) {
      const employee = await Employee.findOne({ userId: trip.captainId._id, deletedAt: null }).select("phone").lean();
      captain = { name: trip.captainId.name, phone: employee?.phone || "" };
    }
    for (const booking of bookings) {
      await notify("trip.customer_reminder", { trip, booking, customer: booking.customerId, captain });
      sent += 1;
    }
    trip.customerReminderSentAt = now;
    await trip.save();
  }
  return { sent };
}

/** Active trips that have not reported a GPS fix for > 10 minutes raise an ops alert (once per gap). */
async function flagStaleLocations() {
  const threshold = new Date(Date.now() - 10 * 60 * 1000);
  const trips = await Trip.find({
    deletedAt: null,
    status: { $in: ["started", "in_progress", "emergency"] },
    "lastLocation.at": { $ne: null, $lt: threshold },
    $or: [{ trackingStaleNotifiedAt: null }, { $expr: { $lt: ["$trackingStaleNotifiedAt", "$lastLocation.at"] } }],
  });
  for (const trip of trips) {
    const minutes = Math.round((Date.now() - new Date(trip.lastLocation.at).getTime()) / 60000);
    await notify("trip.alert", { trip, kind: "tracking_lost", message: `No GPS update for ${minutes} min.` });
    await tripEvents.record(trip._id, { type: "note", title: "Tracking lost", body: `No GPS update for ${minutes} min`, severity: "warning" });
    trip.trackingStaleNotifiedAt = new Date();
    await trip.save();
  }
  return { count: trips.length };
}

module.exports = { openPrepWindows, sendCustomerReminders, flagStaleLocations, prepOpensAt };
