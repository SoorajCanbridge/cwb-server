const { setupDb, teardownDb, login } = require("./helpers");
const env = require("../src/config/env");
const Destination = require("../src/models/Destination");
const User = require("../src/models/User");
const Commission = require("../src/models/Commission");
const Booking = require("../src/models/Booking");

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

async function seedTrip(agent, suffix) {
  const destination = await Destination.create({
    name: `V2 Dest ${suffix}`,
    slug: `v2-dest-${suffix}`,
    status: "published",
  });
  const tripRes = await auth(agent, "post", "/api/v1/trips", {
    name: `V2 Trip ${suffix}`,
    destinationId: String(destination._id),
    startAt: new Date(Date.now() + 86400000).toISOString(),
    endAt: new Date(Date.now() + 2 * 86400000).toISOString(),
    capacity: 20,
  });
  const customerRes = await auth(agent, "post", "/api/v1/customers", {
    name: `V2 Customer ${suffix}`,
    phone: `9${String(suffix).replace(/\D/g, "").slice(-9).padStart(9, "0")}`,
  });
  return { tripId: tripRes.body.data.trip.id, customerId: customerRes.body.data.customer.id };
}

describe("version 2 finance and people", () => {
  it("rejects refunds over paid amount and processes paidPaise once", async () => {
    const agent = await adminAgent();
    const { tripId, customerId } = await seedTrip(agent, Date.now());
    const bookingRes = await auth(agent, "post", "/api/v1/bookings", {
      customerId,
      tripId,
      passengerCount: 1,
      passengers: [{ name: "Refund Guest" }],
      pricePaise: 100000,
    });
    const bookingId = bookingRes.body.data.booking.id;
    await auth(agent, "post", `/api/v1/bookings/${bookingId}/payments`, {
      amountPaise: 50000,
      stage: "advance",
      method: "upi",
    });

    const over = await auth(agent, "post", `/api/v1/bookings/${bookingId}/refunds`, {
      amountPaise: 60000,
      reason: "Too much",
      method: "upi",
    });
    expect(over.status).toBe(422);

    const requested = await auth(agent, "post", `/api/v1/bookings/${bookingId}/refunds`, {
      amountPaise: 20000,
      reason: "Guest dropped a seat",
      method: "upi",
    });
    expect(requested.status).toBe(201);
    const refundId = requested.body.data.refund.id;

    await auth(agent, "post", `/api/v1/refunds/${refundId}/approve`, {});
    const processed = await auth(agent, "post", `/api/v1/refunds/${refundId}/process`, {});
    expect(processed.status).toBe(200);

    const after = await auth(agent, "get", `/api/v1/bookings/${bookingId}`);
    expect(after.body.data.booking.paidPaise).toBe(30000);
    expect(after.body.data.booking.refundedPaise).toBe(20000);

    const again = await auth(agent, "post", `/api/v1/refunds/${refundId}/process`, {});
    expect(again.status).toBe(409);
    const once = await auth(agent, "get", `/api/v1/bookings/${bookingId}`);
    expect(once.body.data.booking.paidPaise).toBe(30000);
  });

  it("blocks overlapping trips that share a catalog vehicle", async () => {
    const agent = await adminAgent();
    const stamp = Date.now();
    const destination = await Destination.create({
      name: `Clash Dest ${stamp}`,
      slug: `clash-dest-${stamp}`,
      status: "published",
    });
    const vehicle = await auth(agent, "post", "/api/v1/vehicles", {
      number: `KA01V${String(stamp).slice(-4)}`,
      type: "tempo",
      seatingCapacity: 12,
    });
    expect(vehicle.status).toBe(201);
    const vehicleId = vehicle.body.data.vehicle.id;
    const startAt = new Date(Date.now() + 3 * 86400000).toISOString();
    const endAt = new Date(Date.now() + 5 * 86400000).toISOString();
    const first = await auth(agent, "post", "/api/v1/trips", {
      name: "First vehicle trip",
      destinationId: String(destination._id),
      startAt,
      endAt,
      capacity: 10,
      vehicleId,
    });
    expect(first.status).toBe(201);
    const clash = await auth(agent, "post", "/api/v1/trips", {
      name: "Clashing vehicle trip",
      destinationId: String(destination._id),
      startAt,
      endAt,
      capacity: 10,
      vehicleId,
    });
    expect(clash.status).toBe(409);
  });

  it("locks payroll lines and still accepts adjustments", async () => {
    const agent = await adminAgent();
    const stamp = Date.now();
    const employee = await auth(agent, "post", "/api/v1/employees", {
      name: `Payroll Emp ${stamp}`,
      kind: "office",
      baseSalaryPaise: 5000000,
    });
    expect(employee.status).toBe(201);
    const generated = await auth(agent, "post", "/api/v1/payroll/periods", { year: 2091, month: 1 });
    expect(generated.status).toBe(201);
    const periodId = generated.body.data.period.id;
    const lineId = generated.body.data.period.lines[0].id;
    await auth(agent, "post", `/api/v1/payroll/periods/${periodId}/approve`, {});
    const locked = await auth(agent, "post", `/api/v1/payroll/periods/${periodId}/lock`, {});
    expect(locked.status).toBe(200);
    expect(locked.body.data.period.status).toBe("locked");

    const patched = await auth(agent, "patch", `/api/v1/payroll/periods/${periodId}/lines/${lineId}`, {
      basePaise: 1,
    });
    expect(patched.status).toBe(409);

    const adjusted = await auth(agent, "post", `/api/v1/payroll/periods/${periodId}/adjustments`, {
      employeeId: generated.body.data.period.lines[0].employeeId,
      amountPaise: -10000,
      reason: "Advance recovered",
    });
    expect(adjusted.status).toBe(200);
    const line = adjusted.body.data.period.lines.find((item) => item.id === lineId);
    expect(line.netPaise).toBe(4990000);
  });

  it("creates commissions once per booking", async () => {
    const agent = await adminAgent();
    const stamp = Date.now();
    const admin = await User.findOne({ email: env.SUPERADMIN_EMAIL });
    await auth(agent, "post", "/api/v1/employees", {
      name: "Sales Person",
      kind: "office",
      userId: String(admin._id),
      baseSalaryPaise: 100000,
    });
    const { tripId, customerId } = await seedTrip(agent, stamp);
    const bookingRes = await auth(agent, "post", "/api/v1/bookings", {
      customerId,
      tripId,
      passengerCount: 1,
      passengers: [{ name: "Commission Guest" }],
      pricePaise: 100000,
    });
    const bookingId = bookingRes.body.data.booking.id;
    await auth(agent, "post", `/api/v1/bookings/${bookingId}/payments`, {
      amountPaise: 100000,
      stage: "final",
      method: "upi",
    });
    expect(await Commission.countDocuments({ bookingId })).toBe(1);
    await auth(agent, "post", `/api/v1/bookings/${bookingId}/complete`, {});
    expect(await Commission.countDocuments({ bookingId })).toBe(1);
    await auth(agent, "post", "/api/v1/payroll/periods", { year: 2091, month: 2 });
    expect(await Commission.countDocuments({ bookingId })).toBe(1);
  });

  it("rejects ratings until the booking is completed", async () => {
    const agent = await adminAgent();
    const { tripId, customerId } = await seedTrip(agent, `${Date.now()}9`);
    const bookingRes = await auth(agent, "post", "/api/v1/bookings", {
      customerId,
      tripId,
      passengerCount: 1,
      passengers: [{ name: "Rater" }],
      pricePaise: 80000,
    });
    const bookingId = bookingRes.body.data.booking.id;
    const tooSoon = await auth(agent, "post", `/api/v1/bookings/${bookingId}/rating`, { stars: 5, comment: "Great" });
    expect(tooSoon.status).toBe(422);
    await auth(agent, "post", `/api/v1/bookings/${bookingId}/complete`, {});
    const ok = await auth(agent, "post", `/api/v1/bookings/${bookingId}/rating`, { stars: 5, comment: "Great" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.booking.rating.stars).toBe(5);
  });

  it("matches receivables to open booking balances", async () => {
    const agent = await adminAgent();
    const stamp = Date.now();
    const { tripId, customerId } = await seedTrip(agent, `${stamp}r`);
    const first = await auth(agent, "post", "/api/v1/bookings", {
      customerId,
      tripId,
      passengerCount: 1,
      passengers: [{ name: "Open 1" }],
      pricePaise: 40000,
    });
    const second = await auth(agent, "post", "/api/v1/bookings", {
      customerId,
      tripId,
      passengerCount: 1,
      passengers: [{ name: "Open 2" }],
      pricePaise: 25000,
    });
    await auth(agent, "post", `/api/v1/bookings/${first.body.data.booking.id}/payments`, {
      amountPaise: 10000,
      stage: "advance",
      method: "cash",
    });
    const report = await auth(agent, "get", "/api/v1/reports/receivables");
    expect(report.status).toBe(200);
    const open = await Booking.find({
      _id: { $in: [first.body.data.booking.id, second.body.data.booking.id] },
    }).lean();
    const expected = open.reduce((sum, booking) => sum + (booking.balancePaise || 0), 0);
    const row = report.body.data.items.find((item) => item.customerId === customerId);
    expect(row.balancePaise).toBe(expected);
    expect(expected).toBe(55000);
  });
});
