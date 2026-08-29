const { setupDb, teardownDb, login } = require("./helpers");
const env = require("../src/config/env");
const Destination = require("../src/models/Destination");
const Lead = require("../src/models/Lead");
const LeadCategory = require("../src/models/LeadCategory");
const Customer = require("../src/models/Customer");
const Appointment = require("../src/models/Appointment");
const Notification = require("../src/models/Notification");
const User = require("../src/models/User");
const Role = require("../src/models/Role");
const { hashPassword } = require("../src/utils/hash");
const { sendMail } = require("../src/utils/mailer");

beforeAll(setupDb);
afterAll(teardownDb);

async function adminAgent() {
  const { agent } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
  return agent;
}

function auth(agent, method, url, body) {
  const req = agent[method](url).set("Origin", "http://localhost:3000").set("X-Requested-With", "XMLHttpRequest");
  return body !== undefined ? req.send(body) : req;
}

async function createBookingUser() {
  const role = await Role.findOne({ slug: "booking" });
  return User.create({
    name: "Booking Tester",
    email: `booking-crm-${Date.now()}@example.com`,
    passwordHash: await hashPassword("Booking123"),
    status: "active",
    emailVerifiedAt: new Date(),
    roleIds: [role._id],
  });
}

describe("CRM leads and customers", () => {
  it("rejects duplicate phone with 409 and creates when force is true", async () => {
    const agent = await adminAgent();
    const first = await auth(agent, "post", "/api/v1/leads", {
      name: "Rahul",
      phone: "9876500001",
    });
    expect(first.status).toBe(201);

    const dup = await auth(agent, "post", "/api/v1/leads", { name: "Rahul Two", phone: "+91 98765 00001" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.fields.matches.leads.length).toBeGreaterThan(0);

    const forced = await auth(agent, "post", "/api/v1/leads", { name: "Rahul Forced", phone: "9876500001", force: true });
    expect(forced.status).toBe(201);
  });

  it("requires lost reason and customer before booked", async () => {
    const agent = await adminAgent();
    const created = await auth(agent, "post", "/api/v1/leads", { name: "Lost Lead", phone: "9876500002" });
    const id = created.body.data.lead.id;

    const lost = await auth(agent, "post", `/api/v1/leads/${id}/status`, { status: "lost" });
    expect(lost.status).toBe(422);

    const booked = await auth(agent, "post", `/api/v1/leads/${id}/status`, { status: "booked" });
    expect(booked.status).toBe(422);

    const okLost = await auth(agent, "post", `/api/v1/leads/${id}/status`, { status: "lost", lostReason: "price" });
    expect(okLost.status).toBe(200);
    expect(okLost.body.data.lead.status).toBe("lost");
  });

  it("convert links an existing customer instead of duplicating", async () => {
    const agent = await adminAgent();
    const customer = await auth(agent, "post", "/api/v1/customers", { name: "Existing Cus", phone: "9876500003" });
    expect(customer.status).toBe(201);
    const customerId = customer.body.data.customer.id;

    const lead = await auth(agent, "post", "/api/v1/leads", { name: "Existing Cus", phone: "9876500003", force: true });
    const converted = await auth(agent, "post", `/api/v1/leads/${lead.body.data.lead.id}/convert`, {});
    expect(converted.status).toBe(200);
    expect(converted.body.data.created).toBe(false);
    expect(converted.body.data.customer.id).toBe(customerId);
    expect(converted.body.data.lead.customerId).toBe(customerId);
    expect(await Customer.countDocuments({ phoneNormalized: "9876500003", deletedAt: null })).toBe(1);
  });

  it("creates an opportunity from a customer without a second convert", async () => {
    const agent = await adminAgent();
    const destination = await Destination.create({ name: "Wayanad CRM", slug: `wayanad-crm-${Date.now()}`, status: "published" });
    const customer = await auth(agent, "post", "/api/v1/customers", { name: "Repeat Guest", phone: "9876500004" });
    const customerId = customer.body.data.customer.id;

    const first = await auth(agent, "post", `/api/v1/customers/${customerId}/opportunities`, {
      destinationId: String(destination._id),
      peopleCount: 4,
    });
    expect(first.status).toBe(201);
    expect(first.body.data.lead.kind).toBe("opportunity");
    expect(first.body.data.lead.customerId).toBe(customerId);
    expect(first.body.data.lead.status).toBe("qualified");
    expect(first.body.data.warnings || []).toHaveLength(0);

    const second = await auth(agent, "post", `/api/v1/customers/${customerId}/opportunities`, {
      destinationId: String(destination._id),
    });
    expect(second.status).toBe(201);
    expect(second.body.data.warnings[0].code).toBe("open_opportunity");
  });

  it("merge re-points leads including opportunities", async () => {
    const agent = await adminAgent();
    const source = await auth(agent, "post", "/api/v1/customers", { name: "Merge Source", phone: "9876500005" });
    const target = await auth(agent, "post", "/api/v1/customers", { name: "Merge Target", phone: "9876500006" });
    const opp = await auth(agent, "post", `/api/v1/customers/${source.body.data.customer.id}/opportunities`, { notes: "next trip" });
    const leadId = opp.body.data.lead.id;

    const merged = await auth(agent, "post", "/api/v1/customers/merge", {
      sourceId: source.body.data.customer.id,
      targetId: target.body.data.customer.id,
    });
    expect(merged.status).toBe(200);
    const lead = await Lead.findById(leadId);
    expect(String(lead.customerId)).toBe(target.body.data.customer.id);
    const sourceDoc = await Customer.findById(source.body.data.customer.id);
    expect(sourceDoc.deletedAt).not.toBeNull();
  });

  it("flush-reminders creates one notification and is idempotent", async () => {
    const agent = await adminAgent();
    const me = await auth(agent, "get", "/api/v1/profile");
    const userId = me.body.data.user.id;
    const startAt = new Date(Date.now() + 20 * 60 * 1000);
    const lead = await auth(agent, "post", "/api/v1/leads", { name: "Remind Me", phone: "9876500007" });
    const created = await auth(agent, "post", "/api/v1/appointments", {
      leadId: lead.body.data.lead.id,
      type: "follow_up",
      startAt: startAt.toISOString(),
      reminderMinutes: 60,
    });
    expect(created.status).toBe(201);
    await Appointment.updateOne({ _id: created.body.data.appointment.id }, { reminderAt: new Date(Date.now() - 1000), remindedAt: null });

    const first = await auth(agent, "post", "/api/v1/appointments/flush-reminders", {});
    expect(first.status).toBe(200);
    expect(first.body.data.sent).toBe(1);
    expect(await Notification.countDocuments({ userId, type: "appointment_reminder" })).toBe(1);
    expect(sendMail).toHaveBeenCalled();

    const second = await auth(agent, "post", "/api/v1/appointments/flush-reminders", {});
    expect(second.body.data.sent).toBe(0);
  });

  it("mine=1 scopes leads and appointments to the assignee", async () => {
    const agent = await adminAgent();
    const bookingUser = await createBookingUser();
    const { agent: bookingAgent } = await login(bookingUser.email, "Booking123");

    const mineLead = await auth(bookingAgent, "post", "/api/v1/leads", { name: "Mine Lead", phone: "9876500008" });
    await auth(agent, "post", "/api/v1/leads", { name: "Other Lead", phone: "9876500009" });

    const mineList = await auth(bookingAgent, "get", "/api/v1/leads?mine=1");
    expect(mineList.body.data.items.every((item) => item.assignedTo?.id === String(bookingUser._id))).toBe(true);
    expect(mineList.body.data.items.some((item) => item.id === mineLead.body.data.lead.id)).toBe(true);

    const appt = await auth(bookingAgent, "post", "/api/v1/appointments", {
      leadId: mineLead.body.data.lead.id,
      startAt: new Date(Date.now() + 3600000).toISOString(),
      type: "call",
    });
    await auth(agent, "post", "/api/v1/appointments", {
      leadId: mineLead.body.data.lead.id,
      startAt: new Date(Date.now() + 7200000).toISOString(),
      type: "video",
      assignedTo: (await auth(agent, "get", "/api/v1/profile")).body.data.user.id,
    });

    const mineAppts = await auth(bookingAgent, "get", "/api/v1/appointments?mine=1");
    expect(mineAppts.body.data.items.every((item) => item.assignedTo?.id === String(bookingUser._id))).toBe(true);
    expect(mineAppts.body.data.items.some((item) => item.id === appt.body.data.appointment.id)).toBe(true);
  });

  it("lists seeded lead categories", async () => {
    const agent = await adminAgent();
    const res = await auth(agent, "get", "/api/v1/lead-categories");
    expect(res.status).toBe(200);
    expect(res.body.data.items.length).toBeGreaterThanOrEqual(8);
    expect(await LeadCategory.countDocuments({ slug: "family" })).toBe(1);
  });
});
