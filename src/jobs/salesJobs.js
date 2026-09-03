const Booking = require("../models/Booking");
const Quotation = require("../models/Quotation");
const Lead = require("../models/Lead");
const tripService = require("../modules/trips/trip.service");
const auditService = require("../modules/audit/audit.service");

/** Tentative bookings past their hold expiry are cancelled and their reserved slots released. */
async function releaseExpiredHolds() {
  const now = new Date();
  const expired = await Booking.find({
    deletedAt: null,
    status: "tentative",
    slotState: "reserved",
    holdExpiresAt: { $ne: null, $lte: now },
  });
  for (const booking of expired) {
    try {
      await tripService.releaseSlots(booking.tripId, booking.passengerCount, booking.slotState);
    } catch {
      // slots already adjusted elsewhere; still cancel the hold
    }
    booking.slotState = "released";
    booking.status = "cancelled";
    booking.cancelledAt = now;
    booking.cancelReason = "Hold expired";
    await booking.save();
    await auditService.log({ actor: null, action: "hold_expired", module: "bookings", resourceType: "Booking", resourceId: booking._id });
  }
  return { released: expired.length };
}

/** Sent/viewed quotations past validUntil become expired; their lead drops back to negotiation. */
async function expireQuotations() {
  const now = new Date();
  const items = await Quotation.find({ deletedAt: null, status: { $in: ["sent", "viewed"] }, validUntil: { $ne: null, $lt: now } });
  for (const quotation of items) {
    quotation.status = "expired";
    await quotation.save();
    if (quotation.leadId) {
      await Lead.updateOne({ _id: quotation.leadId, status: "quotation" }, { $set: { status: "negotiation" } });
    }
  }
  return { expired: items.length };
}

module.exports = { releaseExpiredHolds, expireQuotations };
