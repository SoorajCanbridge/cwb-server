const env = require("../config/env");
const Session = require("../models/Session");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const { hashToken } = require("../utils/hash");
const { resolveAccess } = require("../modules/auth/auth.access");

function readToken(req) {
  const header = req.get("authorization") || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return req.cookies?.[env.COOKIE_NAME];
}

async function authenticate(req, res, next) {
  try {
    const raw = readToken(req);
    if (!raw) throw ApiError.unauthorized();

    const session = await Session.findOne({ tokenHash: hashToken(raw) });
    if (!session) throw ApiError.unauthorized("Session expired");
    if (session.expiresAt <= new Date()) {
      await session.deleteOne();
      throw ApiError.unauthorized("Session expired");
    }

    const idleMs = env.IDLE_TTL_HOURS * 60 * 60 * 1000;
    if (Date.now() - new Date(session.lastSeenAt).getTime() > idleMs) {
      await session.deleteOne();
      throw ApiError.unauthorized("Session expired");
    }

    const user = await User.findOne({ _id: session.userId, deletedAt: null }).populate("roleIds");
    if (!user) {
      await session.deleteOne();
      throw ApiError.unauthorized();
    }
    if (user.status === "disabled") {
      await Session.deleteMany({ userId: user._id });
      throw ApiError.forbidden("Account is disabled");
    }

    session.lastSeenAt = new Date();
    await session.save();

    const access = await resolveAccess(user);
    req.user = user;
    req.sessionDoc = session;
    req.permissions = access.permissions;
    req.isSuperAdmin = access.isSuperAdmin;

    if (!req.isSuperAdmin) {
      const Settings = require("../models/Settings");
      const settings = await Settings.findOne({ key: "app" }).lean();
      if (settings?.maintenanceMode && !req.path.startsWith("/api/v1/auth")) {
        throw ApiError.maintenance();
      }
    }
    next();
  } catch (error) {
    next(error);
  }
}

function optionalAuthenticate(req, res, next) {
  const raw = readToken(req);
  if (!raw) return next();
  return authenticate(req, res, next);
}

module.exports = { authenticate, optionalAuthenticate };
