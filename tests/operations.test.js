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

  it("exposes captain dashboard counts, status transitions, advances, and KPI", async () => {
    const captainRole = await Role.findOne({ slug: "captain" });
    const captain = await User.create({
      name: "Ops Captain",
      email: `ops-captain-${Date.now()}@example.com`,
      passwordHash: await hashPassword("Captain123"),
      status: "active",
      emailVerifiedAt: new Date(),
      roleIds: [captainRole._id],
    });
    const destination = await Destination.create({ name: "Wayanad", slug: `wayanad-${Date.now()}`, status: "published" });
    const trip = await Trip.create({
      code: `CWB-TRP-D${Date.now()}`,
      name: "Wayanad Adventure",
      destinationId: destination._id,
      startAt: new Date(Date.now() - 3600000),
      endAt: new Date(Date.now() + 86400000),
      capacity: 20,
      status: "assigned",
      captainId: captain._id,
      checklist: [{ label: "Pickup completed", expectedLat: 11.685, expectedLng: 76.132, radiusMeters: 400 }],
    });
    const admin = await adminAgent();
    const customerRes = await auth(admin, "post", "/api/v1/customers", { name: "Field Guest", phone: "9000000099" });
    const bookingRes = await auth(admin, "post", "/api/v1/bookings", {
      customerId: customerRes.body.data.customer.id,
      tripId: String(trip._id),
      passengerCount: 2,
      passengers: [{ name: "Asha" }, { name: "Rohan" }],
      pricePaise: 200000,
    });
    expect(bookingRes.status).toBe(201);

    const request = require("supertest");
    const app = require("../src/app").createApp();
    const loginRes = await request(app)
      .post("/api/v1/auth/mobile/login")
      .set("X-Requested-With", "XMLHttpRequest")
      .send({ email: captain.email, password: "Captain123" });
    const token = loginRes.body.data.token;
    const authz = { Authorization: `Bearer ${token}`, "X-Requested-With": "XMLHttpRequest" };

    const dashboard = await request(app).get("/api/v1/captain/dashboard").set(authz);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.passengerCount).toBe(2);
    expect(dashboard.body.data.pendingAttendance).toBe(2);
    expect(dashboard.body.data.pendingDestinationVerification).toBeGreaterThanOrEqual(1);

    const detail = await request(app).get(`/api/v1/captain/trips/${trip._id}`).set(authz);
    expect(detail.status).toBe(200);
    expect(detail.body.data.passengers[0].paymentStatus).toBeTruthy();
    expect(detail.body.data.passengers[0]).not.toHaveProperty("paidPaise");

    // The preparation gate requires the checklist to be complete before the captain can go "ready".
    for (const item of detail.body.data.trip.prepChecklist) {
      const marked = await request(app).post(`/api/v1/captain/trips/${trip._id}/prep/${item.id}`).set(authz).send({ done: true });
      expect(marked.status).toBe(200);
    }
    const ready = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "ready" });
    expect(ready.status).toBe(200);
    expect(ready.body.data.trip.status).toBe("ready");
    const started = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "started" });
    expect(started.status).toBe(200);
    const cancelled = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "cancelled" });
    expect(cancelled.status).toBe(422);

    const passenger = detail.body.data.passengers[0];
    const otp = await request(app)
      .post(`/api/v1/captain/trips/${trip._id}/attendance/otp`)
      .set(authz)
      .send({ bookingId: passenger.bookingId, passengerId: passenger.id });
    expect(otp.status).toBe(200);
    expect(otp.body.data.otp).toMatch(/^\d{6}$/);
    const marked = await request(app)
      .post(`/api/v1/captain/trips/${trip._id}/attendance`)
      .set(authz)
      .send({
        bookingId: passenger.bookingId,
        passengerId: passenger.id,
        status: "present",
        method: "otp",
        otp: otp.body.data.otp,
      });
    expect(marked.status).toBe(200);

    const advance = await request(app)
      .post(`/api/v1/captain/trips/${trip._id}/advance/request`)
      .set(authz)
      .send({ requestedPaise: 2000000, notes: "Trip float" });
    expect(advance.status).toBe(201);
    const advanceId = advance.body.data.advance.id;
    const approved = await auth(admin, "post", `/api/v1/advances/${advanceId}/approve`, { status: "approved", approvedPaise: 2000000 });
    expect(approved.status).toBe(200);
    const paid = await auth(admin, "post", `/api/v1/advances/${advanceId}/pay`);
    expect(paid.status).toBe(200);
    expect(paid.body.data.advance.status).toBe("paid");

    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );
    const uploaded = await request(app).post("/api/v1/captain/uploads").set(authz).attach("file", png, { filename: "spot.png", contentType: "image/png" });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.data.url).toMatch(/\/uploads\/|amazonaws\.com/);

    const kpi = await request(app).get("/api/v1/captain/kpi").set(authz);
    expect(kpi.status).toBe(200);
    expect(kpi.body.data.metrics).toBeTruthy();
    expect(typeof kpi.body.data.score).toBe("number");

    const docs = await request(app).get(`/api/v1/captain/trips/${trip._id}/documents`).set(authz);
    expect(docs.status).toBe(200);
    expect(docs.body.data.items.some((item) => item.type === "passenger_manifest")).toBe(true);
  });

  it("stores drop locations and gates boarding workflow", async () => {
    const captainRole = await Role.findOne({ slug: "captain" });
    const captain = await User.create({
      name: "Board Captain",
      email: `board-captain-${Date.now()}@example.com`,
      passwordHash: await hashPassword("Captain123"),
      status: "active",
      emailVerifiedAt: new Date(),
      roleIds: [captainRole._id],
    });
    const destination = await Destination.create({ name: "Coorg Field", slug: `coorg-field-${Date.now()}`, status: "published" });
    const trip = await Trip.create({
      code: `CWB-TRP-B${Date.now()}`,
      name: "Boarding Flow",
      destinationId: destination._id,
      startAt: new Date(Date.now() - 3600000),
      endAt: new Date(Date.now() + 86400000),
      capacity: 12,
      status: "ready",
      captainId: captain._id,
      checklist: [
        { label: "Pickup completed", kind: "pickup", sortOrder: 1, expectedLat: 12.97, expectedLng: 77.57, radiusMeters: 400, requiresBoarding: true },
        { label: "Destination reached", kind: "destination", sortOrder: 2, expectedLat: 11.68, expectedLng: 76.13, radiusMeters: 400, requiresBoarding: true },
        { label: "Drop-off completed", kind: "dropoff", sortOrder: 3, expectedLat: 12.97, expectedLng: 77.57, radiusMeters: 400, requiresBoarding: true },
      ],
    });
    const admin = await adminAgent();
    const customerRes = await auth(admin, "post", "/api/v1/customers", { name: "Board Guest", phone: `91${Date.now().toString().slice(-8)}` });
    const bookingRes = await auth(admin, "post", "/api/v1/bookings", {
      customerId: customerRes.body.data.customer.id,
      tripId: String(trip._id),
      passengerCount: 2,
      passengers: [
        { name: "Asha", pickupLocation: "Majestic", dropLocation: "Electronic City" },
        { name: "Rohan", pickupLocation: "Silk Board", dropLocation: "Majestic" },
      ],
      pricePaise: 200000,
    });
    expect(bookingRes.status).toBe(201);
    expect(bookingRes.body.data.booking.passengers[0].dropLocation).toBe("Electronic City");

    const request = require("supertest");
    const app = require("../src/app").createApp();
    const loginRes = await request(app)
      .post("/api/v1/auth/mobile/login")
      .set("X-Requested-With", "XMLHttpRequest")
      .send({ email: captain.email, password: "Captain123" });
    const token = loginRes.body.data.token;
    const authz = { Authorization: `Bearer ${token}`, "X-Requested-With": "XMLHttpRequest" };

    const started = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "started" });
    expect(started.status).toBe(200);

    const detail = await request(app).get(`/api/v1/captain/trips/${trip._id}`).set(authz);
    expect(detail.status).toBe(200);
    expect(detail.body.data.workflow.step).toBe("boarding");
    expect(detail.body.data.passengers.map((row) => row.dropLocation).sort()).toEqual(["Electronic City", "Majestic"]);

    const inProgress = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "in_progress" });
    expect(inProgress.status).toBe(409);

    const pickupId = detail.body.data.workflow.checklistItem.id;
    const bulk = await request(app)
      .post(`/api/v1/captain/trips/${trip._id}/attendance/bulk`)
      .set(authz)
      .send({
        checklistItemId: pickupId,
        phase: "pickup",
        passengers: detail.body.data.passengers.map((passenger) => ({
          bookingId: passenger.bookingId,
          passengerId: passenger.id,
          status: "present",
        })),
      });
    expect(bulk.status).toBe(200);

    const afterPickup = await request(app).get(`/api/v1/captain/trips/${trip._id}/workflow`).set(authz);
    expect(afterPickup.body.data.step).toBe("verify");

    const verified = await request(app)
      .post(`/api/v1/captain/trips/${trip._id}/checklist/${pickupId}/verify`)
      .set(authz)
      .send({ lat: 12.97, lng: 77.57, accuracy: 8 });
    expect(verified.status).toBe(200);

    const completedEarly = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "completed" });
    expect(completedEarly.status).toBe(409);
  });

  it("saves destination kinds, contacts, and checklist timing", async () => {
    const agent = await adminAgent();
    const created = await auth(agent, "post", "/api/v1/destinations", {
      name: "Camp Kitchen",
      kind: "food",
      city: "Wayanad",
      typicalArrivalTime: "19:30",
      typicalDepartureTime: "20:30",
      typicalDurationMinutes: 60,
      contacts: [{ name: "Chef", role: "Kitchen", phone: "9990001111" }],
      food: { cuisine: "Kerala", mealType: "dinner", vegFriendly: true },
    });
    expect(created.status).toBe(201);
    expect(created.body.data.destination.kind).toBe("food");
    expect(created.body.data.destination.contacts[0].name).toBe("Chef");
    expect(created.body.data.destination.typicalDurationMinutes).toBe(60);

    const hub = await Destination.create({ name: "Stay Hub", slug: `stay-hub-${Date.now()}`, kind: "stay", status: "published" });
    const tripRes = await auth(agent, "post", "/api/v1/trips", {
      name: "Stop Times",
      destinationId: String(hub._id),
      startAt: new Date(Date.now() + 86400000).toISOString(),
      endAt: new Date(Date.now() + 2 * 86400000).toISOString(),
      capacity: 10,
      checklist: [
        {
          label: "Camp dinner",
          kind: "food",
          plannedArrivalTime: "19:30",
          plannedDepartureTime: "20:30",
          plannedDurationMinutes: 60,
          phone: "9990001111",
          contactName: "Chef",
        },
      ],
    });
    expect(tripRes.status).toBe(201);
    expect(tripRes.body.data.trip.checklist[0].kind).toBe("food");
    expect(tripRes.body.data.trip.checklist[0].plannedArrivalTime).toBe("19:30");
    expect(tripRes.body.data.trip.checklist[0].contactName).toBe("Chef");
  });

  it("keeps member role blocked from admin users list", async () => {
    await createMember({ email: "member2@example.com" });
    const { agent } = await login("member2@example.com", "Password123");
    const res = await auth(agent, "get", "/api/v1/users");
    expect(res.status).toBe(403);
  });
});
