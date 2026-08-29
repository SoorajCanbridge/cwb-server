const Appointment = require("../../models/Appointment");
const Lead = require("../../models/Lead");
const Customer = require("../../models/Customer");
const User = require("../../models/User");
const { parsePagination, paginationMeta } = require("../../utils/pagination");
const { nextCode } = require("../../utils/codes");
const { serializeAppointment } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const auditService = require("../audit/audit.service");
const communicationService = require("../communications/communication.service");
const notificationService = require("../notifications/notification.service");
const { sendMail } = require("../../utils/mailer");
const ApiError = require("../../utils/ApiError");

const POPULATE = ["assignedTo", "leadId", "customerId"];

function emptyToNull(value) {
  return value === "" || value === undefined ? null : value;
}

function defaultEndAt(startAt, endAt) {
  if (endAt) return new Date(endAt);
  return new Date(new Date(startAt).getTime() + 30 * 60 * 1000);
}

function defaultReminderAt(startAt, reminderAt, reminderMinutes) {
  if (reminderAt === null) return null;
  if (reminderAt) return new Date(reminderAt);
  const minutes = reminderMinutes === undefined || reminderMinutes === "" ? 30 : Number(reminderMinutes);
  if (!Number.isFinite(minutes) || minutes < 0) return null;
  return new Date(new Date(startAt).getTime() - minutes * 60 * 1000);
}

async function syncLeadFollowUp(leadId, startAt) {
  if (!leadId) return;
  const lead = await Lead.findOne(notDeleted({ _id: leadId }));
  if (!lead) return;
  lead.nextFollowUpAt = startAt;
  await lead.save();
}

async function list(query, actor) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.type) filter.type = query.type;
  if (query.leadId) filter.leadId = query.leadId;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.mine === "1" && actor?._id) filter.assignedTo = actor._id;
  else if (query.assignedTo) filter.assignedTo = query.assignedTo;
  if (query.from || query.to) {
    filter.startAt = {};
    if (query.from) filter.startAt.$gte = new Date(query.from);
    if (query.to) filter.startAt.$lte = new Date(query.to);
  }
  const [items, total] = await Promise.all([
    Appointment.find(filter).populate(POPULATE).sort({ startAt: 1 }).skip(skip).limit(limit).lean(),
    Appointment.countDocuments(filter),
  ]);
  return { items: items.map(serializeAppointment), pagination: paginationMeta({ page, limit, total }) };
}

async function due(query, actor) {
  const now = new Date();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const mine = query.mine === "1" && actor?._id ? { assignedTo: actor._id } : {};
  const base = { status: "scheduled", ...mine };
  const [overdue, today] = await Promise.all([
    Appointment.find({ ...base, startAt: { $lt: start } }).populate(POPULATE).sort({ startAt: 1 }).limit(50).lean(),
    Appointment.find({ ...base, startAt: { $gte: start, $lte: end } }).populate(POPULATE).sort({ startAt: 1 }).limit(50).lean(),
  ]);
  return {
    overdueCount: overdue.length,
    todayCount: today.length,
    overdue: overdue.map(serializeAppointment),
    today: today.map(serializeAppointment),
  };
}

async function getById(id) {
  const item = await Appointment.findById(id).populate(POPULATE).lean();
  if (!item) throw ApiError.notFound("Appointment not found");
  return serializeAppointment(item);
}

async function create(payload, actor, req) {
  if (!payload.leadId && !payload.customerId) {
    throw ApiError.validation({ leadId: "Lead or customer is required" });
  }
  let assignedTo = emptyToNull(payload.assignedTo) || actor?._id || null;
  let customerId = emptyToNull(payload.customerId);
  let title = payload.title;
  if (payload.leadId) {
    const lead = await Lead.findOne(notDeleted({ _id: payload.leadId }));
    if (!lead) throw ApiError.notFound("Lead not found");
    if (!assignedTo) assignedTo = lead.assignedTo;
    if (!customerId) customerId = lead.customerId;
    if (!title) title = `${payload.type === "follow_up" ? "Follow-up" : "Appointment"} with ${lead.name}`;
  }
  if (customerId && !title) {
    const customer = await Customer.findOne(notDeleted({ _id: customerId }));
    if (customer) title = `${payload.type === "follow_up" ? "Follow-up" : "Appointment"} with ${customer.name}`;
  }
  const startAt = new Date(payload.startAt);
  const appointment = await Appointment.create({
    code: await nextCode("CWB-APT"),
    leadId: emptyToNull(payload.leadId),
    customerId,
    title: title || "Appointment",
    type: payload.type || "follow_up",
    startAt,
    endAt: defaultEndAt(startAt, payload.endAt),
    assignedTo,
    location: payload.location || "",
    notes: payload.notes || "",
    reminderAt: defaultReminderAt(startAt, payload.reminderAt, payload.reminderMinutes),
    createdBy: actor?._id || null,
  });
  if (appointment.type === "follow_up" && appointment.leadId) {
    await syncLeadFollowUp(appointment.leadId, appointment.startAt);
  }
  await communicationService.create(
    {
      type: "appointment",
      body: `${appointment.type.replace("_", " ")} scheduled: ${appointment.title}`,
      leadId: appointment.leadId,
      customerId: appointment.customerId,
    },
    actor
  );
  await auditService.log({ actor, action: "create", module: "leads", resourceType: "Appointment", resourceId: appointment._id, req });
  return getById(appointment._id);
}

async function update(id, payload, actor, req) {
  const appointment = await Appointment.findById(id);
  if (!appointment) throw ApiError.notFound("Appointment not found");
  ["title", "type", "location", "notes", "outcome"].forEach((field) => {
    if (payload[field] !== undefined) appointment[field] = payload[field];
  });
  if (payload.startAt) appointment.startAt = new Date(payload.startAt);
  if (payload.endAt !== undefined) appointment.endAt = payload.endAt ? new Date(payload.endAt) : defaultEndAt(appointment.startAt);
  if (payload.assignedTo !== undefined) appointment.assignedTo = emptyToNull(payload.assignedTo);
  if (payload.reminderAt !== undefined || payload.reminderMinutes !== undefined) {
    appointment.reminderAt = defaultReminderAt(appointment.startAt, payload.reminderAt, payload.reminderMinutes);
    if (appointment.reminderAt && appointment.reminderAt > new Date()) appointment.remindedAt = null;
  }
  if (payload.status) appointment.status = payload.status;
  await appointment.save();
  if (appointment.type === "follow_up" && appointment.leadId && appointment.status === "scheduled") {
    await syncLeadFollowUp(appointment.leadId, appointment.startAt);
  }
  await auditService.log({ actor, action: "update", module: "leads", resourceType: "Appointment", resourceId: appointment._id, req, metadata: payload });
  return getById(appointment._id);
}

async function complete(id, payload, actor, req) {
  const appointment = await Appointment.findById(id);
  if (!appointment) throw ApiError.notFound("Appointment not found");
  appointment.status = payload.status === "no_show" ? "no_show" : "completed";
  appointment.completedAt = new Date();
  appointment.outcome = payload.outcome || "";
  await appointment.save();
  if (appointment.leadId) {
    const lead = await Lead.findOne(notDeleted({ _id: appointment.leadId }));
    if (lead) {
      lead.lastContactedAt = new Date();
      if (lead.status === "new") lead.status = "contacted";
      await lead.save();
    }
  }
  await communicationService.create(
    {
      type: "appointment",
      body: payload.outcome || `${appointment.title} marked ${appointment.status}`,
      leadId: appointment.leadId,
      customerId: appointment.customerId,
    },
    actor
  );
  await auditService.log({ actor, action: "complete", module: "leads", resourceType: "Appointment", resourceId: appointment._id, req });
  return getById(appointment._id);
}

async function cancel(id, payload, actor, req) {
  const appointment = await Appointment.findById(id);
  if (!appointment) throw ApiError.notFound("Appointment not found");
  appointment.status = "cancelled";
  if (payload?.notes) appointment.notes = payload.notes;
  await appointment.save();
  await communicationService.create(
    {
      type: "appointment",
      body: `Appointment cancelled: ${appointment.title}`,
      leadId: appointment.leadId,
      customerId: appointment.customerId,
    },
    actor
  );
  await auditService.log({ actor, action: "cancel", module: "leads", resourceType: "Appointment", resourceId: appointment._id, req });
  return getById(appointment._id);
}

function minutesUntil(startAt) {
  return Math.max(0, Math.round((new Date(startAt).getTime() - Date.now()) / 60000));
}

async function flushReminders() {
  const dueItems = await Appointment.find({
    status: "scheduled",
    remindedAt: null,
    reminderAt: { $ne: null, $lte: new Date() },
  }).populate(["assignedTo", "leadId", "customerId"]);

  let sent = 0;
  for (const appointment of dueItems) {
    const person = appointment.leadId?.name || appointment.customerId?.name || "contact";
    const mins = minutesUntil(appointment.startAt);
    const title = mins > 0 ? `Follow-up with ${person} in ${mins} min` : `Follow-up with ${person} now`;
    const assigneeId = appointment.assignedTo?._id || appointment.assignedTo;
    if (assigneeId) {
      await notificationService.create({
        userId: assigneeId,
        type: "appointment_reminder",
        title,
        body: appointment.title,
        data: {
          appointmentId: String(appointment._id),
          leadId: appointment.leadId ? String(appointment.leadId._id || appointment.leadId) : "",
          customerId: appointment.customerId ? String(appointment.customerId._id || appointment.customerId) : "",
        },
      });
      const user = appointment.assignedTo?.email
        ? appointment.assignedTo
        : await User.findById(assigneeId).select("email name").lean();
      if (user?.email) {
        try {
          await sendMail({
            to: user.email,
            subject: title,
            text: `${appointment.title}\nStarts at ${appointment.startAt.toISOString()}`,
            html: `<p>${appointment.title}</p><p>Starts at ${appointment.startAt.toISOString()}</p>`,
          });
        } catch {
          // In-app reminder still counts if SMTP is not configured.
        }
      }
    }
    appointment.remindedAt = new Date();
    await appointment.save();
    sent += 1;
  }
  return { sent, skipped: 0 };
}

module.exports = {
  list,
  due,
  getById,
  create,
  update,
  complete,
  cancel,
  flushReminders,
};
