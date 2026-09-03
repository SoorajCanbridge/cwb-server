const request = require("supertest");
const {
  setupDb,
  teardownDb,
  api,
  login,
  createMember,
  createCaptain,
  mobileLogin,
  bearer,
  app,
} = require("./helpers");
const env = require("../src/config/env");
const EmailVerificationToken = require("../src/models/EmailVerificationToken");
const Session = require("../src/models/Session");
const Settings = require("../src/models/Settings");
const User = require("../src/models/User");
const { randomToken, hashToken } = require("../src/utils/hash");
const { addHours } = require("../src/utils/tokens");
const { sendVerificationEmail, sendPasswordResetEmail } = require("../src/utils/mailer");

beforeAll(setupDb);
afterAll(teardownDb);

function sidFrom(res) {
  const header = (res.headers["set-cookie"] || []).find((cookie) => cookie.startsWith(`${env.COOKIE_NAME}=`));
  if (!header) return null;
  return decodeURIComponent(header.split(";")[0].slice(env.COOKIE_NAME.length + 1));
}

describe("auth", () => {
  it("signs up and rejects duplicate email", async () => {
    const first = await api().post("/api/v1/auth/signup").send({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "Password123",
    });
    expect(first.status).toBe(201);
    expect(first.body.data.user.email).toBe("ada@example.com");
    expect(first.body.data.user.status).toBe("pending_verification");
    expect(first.headers["set-cookie"]).toBeUndefined();

    const dup = await api().post("/api/v1/auth/signup").send({
      name: "Ada",
      email: "ada@example.com",
      password: "Password123",
    });
    expect(dup.status).toBe(409);
  });

  it("still signs up when the verification email cannot be sent", async () => {
    sendVerificationEmail.mockRejectedValueOnce(new Error("SMTP down"));
    const res = await api().post("/api/v1/auth/signup").send({
      name: "Mail Fail",
      email: "mail-fail@example.com",
      password: "Password123",
    });
    expect(res.status).toBe(201);
    expect(res.body.data.user.email).toBe("mail-fail@example.com");
  });

  it("logs in super admin and returns permissions", async () => {
    const { res } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.data.user.permissions.length).toBeGreaterThan(0);
    expect(res.body.data.token).toBeUndefined();
    expect(res.headers["set-cookie"].some((cookie) => cookie.startsWith("sid="))).toBe(true);
  });

  it("accepts mobile login without Origin and returns a bearer token", async () => {
    const res = await mobileLogin(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.email).toBe(env.SUPERADMIN_EMAIL.toLowerCase());
  });

  it("rejects invalid login", async () => {
    const res = await api().post("/api/v1/auth/login").send({
      email: env.SUPERADMIN_EMAIL,
      password: "wrong-password",
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects mutating login without the CSRF header", async () => {
    const res = await request(app()).post("/api/v1/auth/login").send({
      email: env.SUPERADMIN_EMAIL,
      password: env.SUPERADMIN_PASSWORD,
    });
    expect(res.status).toBe(403);
  });

  it("returns 401 for /auth/me without a session", async () => {
    const me = await api().get("/api/v1/auth/me");
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe("UNAUTHORIZED");
  });

  it("returns current user with cookie (dashboard session refresh)", async () => {
    const { agent, res } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
    expect(res.status).toBe(200);
    const me = await agent
      .get("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(env.SUPERADMIN_EMAIL.toLowerCase());
    expect(me.body.data.user.permissions.length).toBeGreaterThan(0);
  });

  it("slides lastSeenAt when /auth/me is called", async () => {
    const { agent, res } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
    const session = await Session.findOne({ tokenHash: hashToken(sidFrom(res)) });
    session.lastSeenAt = new Date(Date.now() - 60 * 1000);
    await session.save();

    const me = await agent
      .get("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(me.status).toBe(200);

    const fresh = await Session.findById(session._id);
    expect(new Date(fresh.lastSeenAt).getTime()).toBeGreaterThan(Date.now() - 10 * 1000);
  });

  it("verifies email token and starts a dashboard session", async () => {
    const member = await createMember({ email: "verify@example.com" });
    member.status = "pending_verification";
    member.emailVerifiedAt = null;
    await member.save();
    const raw = randomToken();
    await EmailVerificationToken.create({
      userId: member._id,
      tokenHash: hashToken(raw),
      expiresAt: addHours(new Date(), 1),
    });
    const res = await api().post("/api/v1/auth/verify-email").send({ token: raw });
    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"].some((cookie) => cookie.startsWith("sid="))).toBe(true);
    const fresh = await User.findById(member._id);
    expect(fresh.status).toBe("active");
    expect(fresh.emailVerifiedAt).toBeTruthy();
  });

  it("rejects a reused or invalid verification token", async () => {
    const bad = await api().post("/api/v1/auth/verify-email").send({ token: "not-a-real-token" });
    expect(bad.status).toBe(400);

    const member = await createMember({ email: "reuse-verify@example.com" });
    member.status = "pending_verification";
    member.emailVerifiedAt = null;
    await member.save();
    const raw = randomToken();
    await EmailVerificationToken.create({
      userId: member._id,
      tokenHash: hashToken(raw),
      expiresAt: addHours(new Date(), 1),
    });
    const first = await api().post("/api/v1/auth/verify-email").send({ token: raw });
    expect(first.status).toBe(200);
    const second = await api().post("/api/v1/auth/verify-email").send({ token: raw });
    expect(second.status).toBe(400);
  });

  it("completes signup → verify → authenticated /me", async () => {
    sendVerificationEmail.mockClear();
    const signup = await api().post("/api/v1/auth/signup").send({
      name: "Full Flow",
      email: "full-flow@example.com",
      password: "Password123",
    });
    expect(signup.status).toBe(201);
    const token = sendVerificationEmail.mock.calls.at(-1)[0].token;
    expect(token).toBeTruthy();

    const agent = request.agent(app());
    const verified = await agent
      .post("/api/v1/auth/verify-email")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest")
      .send({ token });
    expect(verified.status).toBe(200);

    const me = await agent
      .get("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe("full-flow@example.com");
    expect(me.body.data.user.status).toBe("active");
  });

  it("logs out and invalidates the dashboard cookie", async () => {
    const { agent } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
    const out = await agent
      .post("/api/v1/auth/logout")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(out.status).toBe(200);
    const me = await agent
      .get("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(me.status).toBe(401);
  });

  it("authenticates the captain app with a Bearer token", async () => {
    await createCaptain({ email: "mobile-captain@example.com" });
    const loginRes = await mobileLogin("mobile-captain@example.com", "Captain123");
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.data.token;

    const me = await request(app()).get("/api/v1/auth/me").set(bearer(token));
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe("mobile-captain@example.com");
    expect(me.body.data.user.permissions).toContain("captain.trips");

    const dashboard = await request(app()).get("/api/v1/captain/dashboard").set(bearer(token));
    expect(dashboard.status).toBe(200);
  });

  it("rejects an invalid or expired mobile token", async () => {
    const invalid = await request(app()).get("/api/v1/auth/me").set(bearer("totally-fake-token"));
    expect(invalid.status).toBe(401);

    await createCaptain({ email: "expired-captain@example.com" });
    const loginRes = await mobileLogin("expired-captain@example.com", "Captain123");
    const token = loginRes.body.data.token;
    const session = await Session.findOne({ tokenHash: hashToken(token) });
    session.expiresAt = new Date(Date.now() - 1000);
    await session.save();

    const expired = await request(app()).get("/api/v1/auth/me").set(bearer(token));
    expect(expired.status).toBe(401);
  });

  it("rejects an idle session past IDLE_TTL_HOURS", async () => {
    const { agent, res } = await login(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD);
    const session = await Session.findOne({ tokenHash: hashToken(sidFrom(res)) });
    session.lastSeenAt = new Date(Date.now() - (env.IDLE_TTL_HOURS + 1) * 60 * 60 * 1000);
    await session.save();

    const me = await agent
      .get("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(me.status).toBe(401);
  });

  it("logs out the mobile token so later API calls fail", async () => {
    await createCaptain({ email: "logout-captain@example.com" });
    const loginRes = await mobileLogin("logout-captain@example.com", "Captain123");
    const token = loginRes.body.data.token;

    const out = await request(app()).post("/api/v1/auth/mobile/logout").set(bearer(token));
    expect(out.status).toBe(200);

    const me = await request(app()).get("/api/v1/auth/me").set(bearer(token));
    expect(me.status).toBe(401);
  });

  it("rotates the session cookie when the password is changed", async () => {
    await createMember({ email: "rotate@example.com", password: "Password123" });
    const { agent } = await login("rotate@example.com", "Password123");
    const changed = await agent
      .post("/api/v1/auth/change-password")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest")
      .send({ currentPassword: "Password123", newPassword: "Password456" });
    expect(changed.status).toBe(200);
    expect(changed.headers["set-cookie"].some((cookie) => cookie.startsWith("sid="))).toBe(true);

    const me = await agent
      .get("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(me.status).toBe(200);

    const oldLogin = await api().post("/api/v1/auth/login").send({
      email: "rotate@example.com",
      password: "Password123",
    });
    expect(oldLogin.status).toBe(401);
  });

  it("invalidates every session after a password reset", async () => {
    sendPasswordResetEmail.mockClear();
    await createMember({ email: "reset-flow@example.com", password: "Password123" });
    const { agent } = await login("reset-flow@example.com", "Password123");

    const forgot = await api().post("/api/v1/auth/forgot-password").send({ email: "reset-flow@example.com" });
    expect(forgot.status).toBe(200);
    const token = sendPasswordResetEmail.mock.calls.at(-1)[0].token;

    const reset = await api().post("/api/v1/auth/reset-password").send({
      token,
      password: "Password789",
    });
    expect(reset.status).toBe(200);

    const me = await agent
      .get("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("X-Requested-With", "XMLHttpRequest");
    expect(me.status).toBe(401);

    const nextLogin = await api().post("/api/v1/auth/login").send({
      email: "reset-flow@example.com",
      password: "Password789",
    });
    expect(nextLogin.status).toBe(200);
  });

  it("does not reveal whether a forgot-password email exists", async () => {
    const missing = await api().post("/api/v1/auth/forgot-password").send({
      email: "nobody@example.com",
    });
    expect(missing.status).toBe(200);
  });

  it("blocks disabled accounts from logging in", async () => {
    const user = await createMember({ email: "disabled@example.com" });
    user.status = "disabled";
    await user.save();
    const res = await api().post("/api/v1/auth/login").send({
      email: "disabled@example.com",
      password: "Password123",
    });
    expect(res.status).toBe(403);
  });

  it("blocks signup when it is disabled in settings", async () => {
    await Settings.updateOne({ key: "app" }, { $set: { signupEnabled: false } });
    const res = await api().post("/api/v1/auth/signup").send({
      name: "Closed",
      email: "closed@example.com",
      password: "Password123",
    });
    expect(res.status).toBe(403);
    await Settings.updateOne({ key: "app" }, { $set: { signupEnabled: true } });
  });
});
