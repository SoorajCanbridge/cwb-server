const { setupDb, teardownDb, login, createMember } = require("./helpers");
const env = require("../src/config/env");
const Destination = require("../src/models/Destination");
const Trip = require("../src/models/Trip");
const User = require("../src/models/User");
const Role = require("../src/models/Role");
const { hashPassword } = require("../src/utils/hash");

beforeAll(setupDb);
afterAll(teardownDb);

async function adminAgent() {
  const { agent } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
  return agent;
}

function auth(agent, method, url, body) {
  const req = agent[method](url).set("Origin", "http://localhost:3000").set("X-Requested-With", "XMLHttpRequest");
  return body ? req.send(body) : req;
}

describe("travel operations", () => {
  it("prevents overbooking", async () => {
    const agent = await adminAgent();
    const destination = await Destination.create({ name: "Coorg", slug: `coorg-${Date.now()}`, status: "published" });
    const tripRes = await auth(agent, "post", "/api/v1/trips", {
      name: "Coorg Weekend",
      destinationId: String(destination._id),
      startAt: new Date(Date.now() + 86400000).toISOString(),
      endAt: new Date(Date.now() + 2 * 86400000).toISOString(),
      capacity: 2,
    });
    expect(tripRes.status).toBe(201);
    const tripId = tripRes.body.data.trip.id;
    const customerRes = await auth(agent, "post", "/api/v1/customers", { name: "Test Customer", phone: "9000000001" });
    const customerId = customerRes.body.data.customer.id;

    const first = await auth(agent, "post", "/api/v1/bookings", {
      customerId,
      tripId,
      passengerCount: 2,
      passengers: [{ name: "A" }, { name: "B" }],
      pricePaise: 100000,
    });
    expect(first.status).toBe(201);

    const second = await auth(agent, "post", "/api/v1/bookings", {
      customerId,
      tripId,
      passengerCount: 1,
      passengers: [{ name: "C" }],
      pricePaise: 50000,
    });
    expect(second.status).toBe(409);
  });

  it("rejects payment above remaining balance", async () => {
    const agent = await adminAgent();
    const destination = await Destination.create({ name: "Chikmagalur", slug: `chik-${Date.now()}`, status: "published" });
    const tripRes = await auth(agent, "post", "/api/v1/trips", {
      name: "Coffee Hills",
      destinationId: String(destination._id),
      startAt: new Date(Date.now() + 3 * 86400000).toISOString(),
      endAt: new Date(Date.now() + 4 * 86400000).toISOString(),
      capacity: 10,
    });
    const customerRes = await auth(agent, "post", "/api/v1/customers", { name: "Pay Customer", phone: "9000000002" });
    const booking = await auth(agent, "post", "/api/v1/bookings", {
      customerId: customerRes.body.data.customer.id,
      tripId: tripRes.body.data.trip.id,
      passengerCount: 1,
      passengers: [{ name: "Solo" }],
      pricePaise: 100000,
    });
    const pay = await auth(agent, "post", `/api/v1/bookings/${booking.body.data.booking.id}/payments`, {
      amountPaise: 150000,
      stage: "advance",
      method: "upi",
    });
    expect(pay.status).toBe(422);
  });

  it("cancels invoices without deleting them", async () => {
    const agent = await adminAgent();
    const customerRes = await auth(agent, "post", "/api/v1/customers", { name: "Invoice Customer", phone: "9000000003" });
    const created = await auth(agent, "post", "/api/v1/invoices", {
      customerId: customerRes.body.data.customer.id,
      type: "tax_invoice",
      items: [{ description: "Trip fee", quantity: 1, amountPaise: 250000 }],
    });
    expect(created.status).toBe(201);
    const id = created.body.data.invoice.id;
    const cancelled = await auth(agent, "post", `/api/v1/invoices/${id}/cancel`, { reason: "Customer requested cancellation" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.invoice.status).toBe("cancelled");
    const fetched = await auth(agent, "get", `/api/v1/invoices/${id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.invoice.status).toBe("cancelled");
  });

  it("blocks captains from unassigned trips and supports sync idempotency", async () => {
    const captainRole = await Role.findOne({ slug: "captain" });
    const captain = await User.create({
      name: "Field Captain",
      email: "field-captain@example.com",
      passwordHash: await hashPassword("Captain123"),
      status: "active",
      emailVerifiedAt: new Date(),
      roleIds: [captainRole._id],
    });
    const destination = await Destination.create({ name: "Hampi", slug: `hampi-${Date.now()}`, status: "published" });
    const assigned = await Trip.create({
      code: `CWB-TRP-T${Date.now()}`,
      name: "Assigned Hampi",
      destinationId: destination._id,
      startAt: new Date(Date.now() + 86400000),
      endAt: new Date(Date.now() + 2 * 86400000),
      capacity: 12,
      captainId: captain._id,
      checklist: [{ label: "Pickup completed", expectedLat: 15.335, expectedLng: 76.46, radiusMeters: 500 }],
    });
    const other = await Trip.create({
      code: `CWB-TRP-U${Date.now()}`,
      name: "Unassigned Hampi",
      destinationId: destination._id,
      startAt: new Date(Date.now() + 86400000),
      endAt: new Date(Date.now() + 2 * 86400000),
      capacity: 12,
    });

    const loginRes = await auth(require("supertest")(require("../src/app").createApp()), "post", "/api/v1/auth/mobile/login", {
      email: "field-captain@example.com",
      password: "Captain123",
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.data.token;
    const request = require("supertest");
    const app = require("../src/app").createApp();

    const forbidden = await request(app)
      .get(`/api/v1/captain/trips/${other._id}`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Requested-With", "XMLHttpRequest");
    expect(forbidden.status).toBe(403);

    const allowed = await request(app)
      .get(`/api/v1/captain/trips/${assigned._id}`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Requested-With", "XMLHttpRequest");
    expect(allowed.status).toBe(200);

    const itemId = allowed.body.data.trip.checklist[0].id;
    const payload = {
      items: [
        {
          key: "sync-1",
          type: "checklist",
          tripId: String(assigned._id),
          payload: { itemId, lat: 15.335, lng: 76.46, accuracy: 8 },
        },
      ],
    };
    const first = await request(app).post("/api/v1/captain/sync").set("Authorization", `Bearer ${token}`).send(payload);
    const second = await request(app).post("/api/v1/captain/sync").set("Authorization", `Bearer ${token}`).send(payload);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data.items[0].duplicate).toBe(true);
  });

  it("keeps member role blocked from admin users list", async () => {
    await createMember({ email: "member2@example.com" });
    const { agent } = await login("member2@example.com", "Password123");
    const res = await auth(agent, "get", "/api/v1/users");
    expect(res.status).toBe(403);
  });
});
