const request = require("supertest");
const { setupDb, teardownDb, login, createMember, createCaptain, mobileLogin, bearer, app } = require("./helpers");
const env = require("../src/config/env");

beforeAll(setupDb);
afterAll(teardownDb);

describe("authorization", () => {
  it("returns 401 for protected APIs without a session", async () => {
    const res = await request(app())
      .get("/api/v1/users")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(res.status).toBe(401);
  });

  it("blocks members from listing users", async () => {
    await createMember();
    const { agent } = await login("member@example.com", "Password123");
    const res = await agent
      .get("/api/v1/users")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("allows super admin to list users", async () => {
    const { agent } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
    const res = await agent
      .get("/api/v1/users")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(res.status).toBe(200);
    expect(res.body.data.items.length).toBeGreaterThan(0);
  });

  it("blocks members from captain APIs and allows captains", async () => {
    await createMember({ email: "member-authz@example.com" });
    const { agent } = await login("member-authz@example.com", "Password123");
    const memberDenied = await agent
      .get("/api/v1/captain/dashboard")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(memberDenied.status).toBe(403);

    await createCaptain({ email: "captain-authz@example.com" });
    const loginRes = await mobileLogin("captain-authz@example.com", "Captain123");
    const token = loginRes.body.data.token;

    const allowed = await request(app()).get("/api/v1/captain/dashboard").set(bearer(token));
    expect(allowed.status).toBe(200);

    const usersDenied = await request(app()).get("/api/v1/users").set(bearer(token));
    expect(usersDenied.status).toBe(403);
  });

  it("blocks pending-verification users from permissioned APIs", async () => {
    const member = await createMember({ email: "pending-authz@example.com" });
    member.status = "pending_verification";
    await member.save();
    const { agent } = await login("pending-authz@example.com", "Password123");
    const res = await agent
      .get("/api/v1/users")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(res.status).toBe(403);
  });
});
