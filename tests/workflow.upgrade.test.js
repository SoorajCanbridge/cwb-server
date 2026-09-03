const request = require("supertest");
const { setupDb, teardownDb, login } = require("./helpers");
const env = require("../src/config/env");
const Destination = require("../src/models/Destination");
const Trip = require("../src/models/Trip");
const Booking = require("../src/models/Booking");
const User = require("../src/models/User");
const Role = require("../src/models/Role");
const { hashPassword } = require("../src/utils/hash");
const { boardingSummary } = require("../src/modules/captain/captain.workflow");
const bookingService = require("../src/modules/bookings/booking.service");

beforeAll(setupDb);
afterAll(teardownDb);

const HOUR = 3600000;

function auth(agent, method, url, body) {
  const req = agent[method](url).set("Origin", "http://localhost:3000").set("X-Requested-With", "XMLHttpRequest");
  return body ? req.send(body) : req;
}

async function adminAgent() {
  const { agent } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
  return agent;
}

async function createCaptain(suffix) {
  const role = await Role.findOne({ slug: "captain" });
  const captain = await User.create({
    name: `Captain ${suffix}`,
    email: `captain-${suffix}-${Date.now()}@example.com`,
    passwordHash: await hashPassword("Captain123"),
    status: "active",
    emailVerifiedAt: new Date(),
    roleIds: [role._id],
  });
  const app = require("../src/app").createApp();
  const loginRes = await request(app).post("/api/v1/auth/mobile/login").set("X-Requested-With", "XMLHttpRequest").send({ email: captain.email, password: "Captain123" });
  expect(loginRes.status).toBe(200);
  const authz = { Authorization: `Bearer ${loginRes.body.data.token}`, "X-Requested-With": "XMLHttpRequest" };
  return { captain, app, authz };
}

describe("multi-pickup roll call", () => {
  const items = [
    { _id: "pk1", id: "pk1", label: "Pickup at Majestic", kind: "pickup", status: "pending" },
    { _id: "pk2", id: "pk2", label: "Pickup at Silk Board", kind: "pickup", status: "pending" },
    { _id: "d1", id: "d1", label: "Arrive Wayanad", kind: "destination", status: "pending" },
    { _id: "dr1", id: "dr1", label: "Drop-off at Majestic", kind: "dropoff", status: "pending" },
  ];
  const passenger = (id, pickupStopId) => ({ id, name: id, attendanceStatus: "pending", pickupStopId, boardingChecks: [] });

  it("expects only the passengers assigned to that pickup stop", () => {
    const people = [passenger("a", "pk1"), passenger("b", "pk1"), passenger("c", "pk2")];
    const majestic = boardingSummary(people, items[0], "pickup", items);
    const silkBoard = boardingSummary(people, items[1], "pickup", items);
    expect(majestic.expected).toBe(2);
    expect(majestic.missing.map((row) => row.id).sort()).toEqual(["a", "b"]);
    expect(silkBoard.expected).toBe(1);
    expect(silkBoard.missing[0].id).toBe("c");
  });

  it("falls back to the first pickup for passengers without an assigned stop", () => {
    const people = [passenger("a", null), passenger("c", "pk2")];
    expect(boardingSummary(people, items[0], "pickup", items).expected).toBe(1);
    expect(boardingSummary(people, items[1], "pickup", items).expected).toBe(1);
  });

  it("expects everyone at a single pickup point regardless of assignment", () => {
    const single = [items[0], items[2], items[3]];
    const people = [passenger("a", null), passenger("b", "pk1"), passenger("c", "pk2")];
    expect(boardingSummary(people, single[0], "pickup", single).expected).toBe(3);
  });
});

describe("captain preparation gate", () => {
  it("blocks ready until the prep window opens and the checklist is complete", async () => {
    const { captain, app, authz } = await createCaptain("prep");
    const destination = await Destination.create({ name: "Gokarna", slug: `gokarna-${Date.now()}`, status: "published" });
    const trip = await Trip.create({
      code: `CWB-TRP-P${Date.now()}`,
      name: "Prep Gate",
      destinationId: destination._id,
      startAt: new Date(Date.now() + 72 * HOUR),
      endAt: new Date(Date.now() + 96 * HOUR),
      prepOpensAt: new Date(Date.now() + 48 * HOUR),
      capacity: 10,
      status: "assigned",
      captainId: captain._id,
      checklist: [{ label: "Pickup", kind: "pickup", expectedLat: 12.97, expectedLng: 77.57, radiusMeters: 400, requiresBoarding: true }],
    });

    const tooEarly = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "ready" });
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.message).toMatch(/Preparation opens/);

    // Window open, checklist untouched
    await Trip.updateOne({ _id: trip._id }, { prepOpensAt: new Date(Date.now() - HOUR) });
    const incomplete = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "ready" });
    expect(incomplete.status).toBe(409);
    expect(incomplete.body.message).toMatch(/preparation checklist/i);

    const detail = await request(app).get(`/api/v1/captain/trips/${trip._id}`).set(authz);
    expect(detail.status).toBe(200);
    expect(detail.body.data.prep.open).toBe(true);
    expect(detail.body.data.prep.complete).toBe(false);

    expect(detail.body.data.trip.prepChecklist.length).toBeGreaterThan(0);
    for (const item of detail.body.data.trip.prepChecklist) {
      const marked = await request(app).post(`/api/v1/captain/trips/${trip._id}/prep/${item.id}`).set(authz).send({ done: true });
      expect(marked.status).toBe(200);
    }
    const after = await request(app).get(`/api/v1/captain/trips/${trip._id}`).set(authz);
    expect(after.body.data.prep.complete).toBe(true);

    const ready = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "ready" });
    expect(ready.status).toBe(200);
    expect(ready.body.data.trip.status).toBe("ready");
  });

  it("ignores the override flag for captains without trips.override_prep", async () => {
    const { captain, app, authz } = await createCaptain("override");
    const destination = await Destination.create({ name: "Dandeli", slug: `dandeli-${Date.now()}`, status: "published" });
    const trip = await Trip.create({
      code: `CWB-TRP-O${Date.now()}`,
      name: "Override Gate",
      destinationId: destination._id,
      startAt: new Date(Date.now() + 72 * HOUR),
      endAt: new Date(Date.now() + 96 * HOUR),
      prepOpensAt: new Date(Date.now() + 48 * HOUR),
      capacity: 10,
      status: "assigned",
      captainId: captain._id,
    });
    const res = await request(app).post(`/api/v1/captain/trips/${trip._id}/status`).set(authz).send({ status: "ready", overridePrep: true });
    expect(res.status).toBe(409);
  });
});

describe("payment verification", () => {
  async function bookingWithTrip(agent, phone) {
    const destination = await Destination.create({ name: "Ooty", slug: `ooty-${Date.now()}-${phone}`, status: "published" });
    const tripRes = await auth(agent, "post", "/api/v1/trips", {
      name: "Ooty Escape",
      destinationId: String(destination._id),
      startAt: new Date(Date.now() + 5 * 86400000).toISOString(),
      endAt: new Date(Date.now() + 6 * 86400000).toISOString(),
      capacity: 10,
    });
    expect(tripRes.status).toBe(201);
    const customerRes = await auth(agent, "post", "/api/v1/customers", { name: "Verify Customer", phone });
    const bookingRes = await auth(agent, "post", "/api/v1/bookings", {
      customerId: customerRes.body.data.customer.id,
      tripId: tripRes.body.data.trip.id,
      passengerCount: 2,
      passengers: [{ name: "A" }, { name: "B" }],
      pricePaise: 400000,
    });
    expect(bookingRes.status).toBe(201);
    return { bookingId: bookingRes.body.data.booking.id, tripId: tripRes.body.data.trip.id };
  }

  it("counts only succeeded payments and books slots on verification", async () => {
    const agent = await adminAgent();
    const { bookingId, tripId } = await bookingWithTrip(agent, "9111100001");

    const claimed = await bookingService.addPayment(bookingId, { amountPaise: 100000, stage: "advance", method: "upi", status: "pending", source: "customer", reference: "UTR1", payerName: "A" });
    expect(claimed.payments[0].status).toBe("pending");
    expect(claimed.paidPaise).toBe(0);
    expect(claimed.balancePaise).toBe(400000);
    expect(claimed.status).toBe("tentative");
    expect(claimed.slotState).toBe("reserved");

    const paymentId = String(claimed.payments[0].id || claimed.payments[0]._id);
    const verified = await auth(agent, "post", `/api/v1/bookings/${bookingId}/payments/${paymentId}/verify`, { notes: "Matched in bank statement" });
    expect(verified.status).toBe(200);
    const booking = verified.body.data.booking;
    expect(booking.paidPaise).toBe(100000);
    expect(booking.balancePaise).toBe(300000);
    expect(booking.status).toBe("partially_paid");
    expect(booking.slotState).toBe("booked");
    expect(booking.payments[0].status).toBe("succeeded");

    const trip = await Trip.findById(tripId);
    expect(trip.bookedSlots).toBe(2);
    expect(trip.reservedSlots).toBe(0);

    const again = await auth(agent, "post", `/api/v1/bookings/${bookingId}/payments/${paymentId}/verify`, {});
    expect(again.status).toBe(409);
  });

  it("rejecting a claim marks it failed without touching totals", async () => {
    const agent = await adminAgent();
    const { bookingId } = await bookingWithTrip(agent, "9111100002");
    const claimed = await bookingService.addPayment(bookingId, { amountPaise: 250000, stage: "advance", method: "upi", status: "pending", source: "customer", reference: "UTR2" });
    const paymentId = String(claimed.payments[0].id || claimed.payments[0]._id);

    const rejected = await auth(agent, "post", `/api/v1/bookings/${bookingId}/payments/${paymentId}/reject`, { reason: "UTR not found" });
    expect(rejected.status).toBe(200);
    const booking = rejected.body.data.booking;
    expect(booking.payments[0].status).toBe("failed");
    expect(booking.payments[0].rejectReason).toBe("UTR not found");
    expect(booking.paidPaise).toBe(0);
    expect(booking.balancePaise).toBe(400000);
    expect(booking.status).toBe("tentative");

    const stored = await Booking.findById(bookingId);
    expect(stored.slotState).toBe("reserved");
  });

  it("opens public rating only after the booking is completed and accepts one rating", async () => {
    const agent = await adminAgent();
    const { bookingId } = await bookingWithTrip(agent, "9111100004");
    const app = require("../src/app").createApp();
    const rate = (body) => request(app).post(`/api/v1/public/ratings/${bookingId}`).set("X-Requested-With", "XMLHttpRequest").send(body);

    const before = await request(app).get(`/api/v1/public/ratings/${bookingId}`);
    expect(before.status).toBe(200);
    expect(before.body.data.canRate).toBe(false);
    const tooEarly = await rate({ stars: 5 });
    expect(tooEarly.status).toBe(409);

    await Booking.updateOne({ _id: bookingId }, { status: "completed", completedAt: new Date() });
    const rated = await rate({ stars: 4, comment: "Great captain" });
    expect(rated.status).toBe(201);
    expect(rated.body.data.rated.stars).toBe(4);
    expect(rated.body.data.canRate).toBe(false);

    const twice = await rate({ stars: 1 });
    expect(twice.status).toBe(409);
  });

  it("refuses to verify a claim larger than the remaining balance without override", async () => {
    const agent = await adminAgent();
    const { bookingId } = await bookingWithTrip(agent, "9111100003");
    const claimed = await bookingService.addPayment(bookingId, { amountPaise: 500000, stage: "advance", method: "upi", status: "pending", source: "customer", override: true });
    const paymentId = String(claimed.payments[0].id || claimed.payments[0]._id);
    const blocked = await auth(agent, "post", `/api/v1/bookings/${bookingId}/payments/${paymentId}/verify`, {});
    expect(blocked.status).toBe(422);
    const allowed = await auth(agent, "post", `/api/v1/bookings/${bookingId}/payments/${paymentId}/verify`, { override: true });
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.booking.status).toBe("fully_paid");
  });
});
