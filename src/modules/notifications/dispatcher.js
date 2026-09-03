/**
 * Central notification dispatcher.
 *
 * Every business event is expressed once (notify(eventName, context)) and fanned out to:
 *  - in-app notifications (Notification model + realtime push to the user's socket room)
 *  - email (SMTP, best-effort)
 *  - WhatsApp / SMS through a pluggable provider adapter (see ./providers)
 *
 * Failures in any channel are logged and swallowed so the originating action never fails because
 * a message could not be delivered.
 */
const Notification = require("../../models/Notification");
const Role = require("../../models/Role");
const User = require("../../models/User");
const Settings = require("../../models/Settings");
const logger = require("../../config/logger");
const env = require("../../config/env");
const { sendMail } = require("../../utils/mailer");
const realtime = require("../../realtime");
const providers = require("./providers");

const OPS_ROLE_SLUGS = ["super-admin", "admin", "operations"];
const SALES_ROLE_SLUGS = ["super-admin", "admin", "booking"];
const FINANCE_ROLE_SLUGS = ["super-admin", "admin", "finance", "booking"];

async function usersWithRoles(slugs) {
  const roles = await Role.find({ slug: { $in: slugs } }).select("_id").lean();
  if (!roles.length) return [];
  return User.find({ roleIds: { $in: roles.map((role) => role._id) }, deletedAt: null, status: "active" })
    .select("_id name email phone notifyPreferences")
    .lean();
}

async function inApp(userIds, { type, title, body = "", data = {} }) {
  const ids = [...new Set(userIds.filter(Boolean).map(String))];
  if (!ids.length) return [];
  const docs = await Notification.insertMany(ids.map((userId) => ({ userId, type, title, body, data, channels: ["in_app"] })));
  docs.forEach((doc) => {
    realtime.emitToUser(doc.userId, "notification", {
      id: String(doc._id),
      type: doc.type,
      title: doc.title,
      body: doc.body,
      data: doc.data,
      createdAt: doc.createdAt,
    });
  });
  return docs;
}

async function email(to, { subject, text, html }) {
  if (!to) return;
  try {
    await sendMail({ to, subject, text, html: html || `<p>${text.replace(/\n/g, "<br/>")}</p>` });
  } catch {
    // mailer already logs
  }
}

async function message(phone, text, { channel = "whatsapp" } = {}) {
  if (!phone || !text) return { ok: false, skipped: true };
  try {
    const settings = await Settings.findOne({ key: "app" }).lean();
    return await providers.send({ channel, phone, text, settings });
  } catch (error) {
    logger.warn({ err: error, channel, phone }, "Outbound message failed");
    return { ok: false, error: error.message };
  }
}

function money(paise) {
  return `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

const handlers = {
  async "quotation.sent"({ quotation, link }) {
    const text = `Hi ${quotation.recipient?.name || "there"}, your quotation ${quotation.code} for ${money(quotation.totalPaise)} is ready. View & accept: ${link}`;
    await Promise.all([
      message(quotation.recipient?.phone, text),
      email(quotation.recipient?.email, { subject: `Quotation ${quotation.code}`, text }),
    ]);
  },

  async "quotation.accepted"({ quotation }) {
    const sales = quotation.salespersonId ? [quotation.salespersonId] : (await usersWithRoles(SALES_ROLE_SLUGS)).map((user) => user._id);
    await inApp(sales, {
      type: "quotation_accepted",
      title: `Quotation ${quotation.code} accepted`,
      body: `${quotation.recipient?.name || "Customer"} accepted ${money(quotation.totalPaise)}. Convert it to a booking.`,
      data: { quotationId: String(quotation._id), leadId: quotation.leadId ? String(quotation.leadId) : "" },
    });
  },

  async "payment.claimed"({ booking, payment }) {
    const finance = await usersWithRoles(FINANCE_ROLE_SLUGS);
    await inApp(finance.map((user) => user._id), {
      type: "payment_claim",
      title: `Payment claim ${money(payment.amountPaise)} on ${booking.code}`,
      body: `${payment.payerName || "Customer"} reported a ${payment.method.toUpperCase()} payment (ref ${payment.reference || "n/a"}). Verify it.`,
      data: { bookingId: String(booking._id), paymentId: String(payment._id) },
    });
  },

  async "payment.verified"({ booking, payment, customer }) {
    const text = `Payment of ${money(payment.amountPaise)} received for booking ${booking.code}. Balance: ${money(booking.balancePaise)}. Thank you!`;
    await Promise.all([message(customer?.whatsappPhone || customer?.phone, text), email(customer?.email, { subject: `Payment received - ${booking.code}`, text })]);
  },

  async "payment.rejected"({ booking, payment, customer }) {
    const text = `We could not verify the payment of ${money(payment.amountPaise)} (ref ${payment.reference || "n/a"}) for booking ${booking.code}. ${payment.rejectReason || "Please contact us."}`;
    await message(customer?.whatsappPhone || customer?.phone, text);
  },

  async "payment.collected"({ booking, payment, trip }) {
    const finance = await usersWithRoles(FINANCE_ROLE_SLUGS);
    await inApp(finance.map((user) => user._id), {
      type: "payment_collected",
      title: `${payment.method === "cash" ? "Cash" : "UPI"} ${money(payment.amountPaise)} collected on ${booking.code}`,
      body: `Collected by captain during ${trip?.name || "trip"}${payment.status === "pending" ? " - pending verification" : ""}.`,
      data: { bookingId: String(booking._id), paymentId: String(payment._id), tripId: trip ? String(trip._id) : "" },
    });
  },

  async "booking.confirmed"({ booking, customer, trip }) {
    const text = `Your booking ${booking.code} for ${trip?.name || "your trip"} is confirmed for ${booking.passengerCount} traveller(s). Paid ${money(booking.paidPaise)}, balance ${money(booking.balancePaise)}.`;
    await Promise.all([message(customer?.whatsappPhone || customer?.phone, text), email(customer?.email, { subject: `Booking confirmed - ${booking.code}`, text })]);
  },

  async "trip.prep_open"({ trip }) {
    const targets = [trip.captainId, trip.driverId].filter(Boolean);
    await inApp(targets, {
      type: "trip_prep_open",
      title: `Preparation open: ${trip.name}`,
      body: `Trip starts ${new Date(trip.startAt).toLocaleString("en-IN")}. Complete the preparation checklist and contact passengers.`,
      data: { tripId: String(trip._id) },
    });
  },

  async "trip.customer_reminder"({ trip, booking, customer, captain }) {
    const text = `Reminder: ${trip.name} starts ${new Date(trip.startAt).toLocaleString("en-IN")}. Reporting ${trip.reportingTime || "as shared"} at ${trip.pickupPoint || "your pickup point"}. Captain: ${captain?.name || "TBA"}${captain?.phone ? ` (${captain.phone})` : ""}. Booking ${booking.code}.`;
    await message(customer?.whatsappPhone || customer?.phone, text);
  },

  async "trip.status"({ trip, status, actor }) {
    const ops = await usersWithRoles(OPS_ROLE_SLUGS);
    await inApp(ops.map((user) => user._id), {
      type: "trip_status",
      title: `${trip.name}: ${status.replace("_", " ")}`,
      body: actor?.name ? `Updated by ${actor.name}` : "",
      data: { tripId: String(trip._id), status },
    });
    realtime.emitTripStatus(trip._id, status, { name: trip.name, code: trip.code });
  },

  async "trip.emergency"({ trip, ticket, actor }) {
    const ops = await usersWithRoles(OPS_ROLE_SLUGS);
    const body = `${ticket?.title || "Emergency"}: ${ticket?.description || ""} (${actor?.name || "captain"})`;
    await inApp(ops.map((user) => user._id), {
      type: "emergency",
      title: `EMERGENCY on ${trip.name}`,
      body,
      data: { tripId: String(trip._id), ticketId: ticket ? String(ticket._id) : "" },
    });
    realtime.emitToOps("alert", { kind: "emergency", tripId: String(trip._id), tripName: trip.name, ticketId: ticket ? String(ticket._id) : "", at: new Date() });
    // Emergencies also go out by email/SMS so they reach ops staff who are not looking at the dashboard.
    const link = `${env.APP_URL}/trips/${trip._id}`;
    await Promise.all(
      ops.map((user) => Promise.all([email(user.email, { subject: `EMERGENCY on ${trip.name}`, text: `${body}\n\n${link}` }), user.phone ? message(user.phone, `EMERGENCY on ${trip.name}: ${body}. ${link}`, { channel: "sms" }) : null]))
    );
  },

  async "trip.alert"({ trip, kind, message: body }) {
    const ops = await usersWithRoles(OPS_ROLE_SLUGS);
    await inApp(ops.map((user) => user._id), {
      type: "trip_alert",
      title: `${trip.name}: ${kind.replace(/_/g, " ")}`,
      body: body || "",
      data: { tripId: String(trip._id), kind },
    });
    realtime.emitToOps("alert", { kind, tripId: String(trip._id), tripName: trip.name, message: body || "", at: new Date() });
  },

  async "trip.completed"({ trip }) {
    const targets = (await usersWithRoles([...OPS_ROLE_SLUGS, "finance"])).map((user) => user._id);
    await inApp(targets, {
      type: "trip_completed",
      title: `${trip.name} completed`,
      body: "Settle advances, expenses and cash collected.",
      data: { tripId: String(trip._id) },
    });
    realtime.emitTripStatus(trip._id, "completed", { name: trip.name, code: trip.code });
  },

  async "booking.rating_request"({ booking, customer, trip, link }) {
    const text = `Thanks for travelling with us on ${trip?.name || "your trip"}! We'd love your feedback: ${link || env.APP_URL}`;
    await message(customer?.whatsappPhone || customer?.phone, text);
  },

  async "advance.requested"({ advance, trip, captain }) {
    const finance = await usersWithRoles(FINANCE_ROLE_SLUGS);
    await inApp(finance.map((user) => user._id), {
      type: "advance_requested",
      title: `Advance request ${money(advance.requestedPaise)} - ${trip?.name || ""}`,
      body: `${captain?.name || "Captain"} requested a trip advance.`,
      data: { advanceId: String(advance._id), tripId: trip ? String(trip._id) : "" },
    });
  },
};

async function notify(eventName, context = {}) {
  const handler = handlers[eventName];
  if (!handler) {
    logger.warn({ eventName }, "No notification handler registered");
    return;
  }
  try {
    await handler(context);
  } catch (error) {
    logger.error({ err: error, eventName }, "Notification dispatch failed");
  }
}

module.exports = { notify, inApp, message, email, usersWithRoles };
