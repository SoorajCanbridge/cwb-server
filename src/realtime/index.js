const { Server } = require("socket.io");
const env = require("../config/env");
const logger = require("../config/logger");
const Session = require("../models/Session");
const User = require("../models/User");
const Trip = require("../models/Trip");
const { hashToken } = require("../utils/hash");
const { parseOrigins } = require("../config/cors");
const { resolveAccess } = require("../modules/auth/auth.access");

let io = null;

function readSocketToken(socket) {
  const auth = socket.handshake.auth || {};
  if (auth.token) return String(auth.token);
  const header = socket.handshake.headers?.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  const raw = socket.handshake.headers?.cookie;
  if (!raw) return null;
  const pair = raw
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${env.COOKIE_NAME}=`));
  if (!pair) return null;
  return decodeURIComponent(pair.slice(env.COOKIE_NAME.length + 1));
}

async function authenticateSocket(socket) {
  const raw = readSocketToken(socket);
  if (!raw) throw new Error("Unauthorized");
  const session = await Session.findOne({ tokenHash: hashToken(raw) });
  if (!session || session.expiresAt <= new Date()) throw new Error("Session expired");
  const user = await User.findOne({ _id: session.userId, deletedAt: null, status: { $ne: "disabled" } }).populate("roleIds");
  if (!user) throw new Error("Unauthorized");
  const access = await resolveAccess(user);
  return { user, permissions: access.permissions, isSuperAdmin: access.isSuperAdmin };
}

function can(socket, permission) {
  return socket.data.isSuperAdmin || (socket.data.permissions || []).includes(permission);
}

function initRealtime(httpServer) {
  io = new Server(httpServer, {
    path: "/socket.io",
    cors: {
      origin: parseOrigins(),
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const auth = await authenticateSocket(socket);
      socket.data.userId = String(auth.user._id);
      socket.data.permissions = auth.permissions;
      socket.data.isSuperAdmin = auth.isSuperAdmin;
      next();
    } catch (error) {
      next(error);
    }
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.data.userId}`);
    if (can(socket, "live.view") || can(socket, "trips.view")) socket.join("ops");

    socket.on("trip:subscribe", async (tripId, ack) => {
      try {
        if (!tripId) throw new Error("tripId required");
        const allowedOps = can(socket, "live.view") || can(socket, "trips.view");
        if (!allowedOps) {
          const trip = await Trip.findOne({ _id: tripId, deletedAt: null }).select("captainId driverId").lean();
          const uid = socket.data.userId;
          const assigned = trip && (String(trip.captainId || "") === uid || String(trip.driverId || "") === uid);
          if (!assigned) throw new Error("Forbidden");
        }
        socket.join(`trip:${tripId}`);
        if (typeof ack === "function") ack({ ok: true });
      } catch (error) {
        if (typeof ack === "function") ack({ ok: false, error: error.message });
      }
    });

    socket.on("trip:unsubscribe", (tripId) => {
      if (tripId) socket.leave(`trip:${tripId}`);
    });
  });

  logger.info("Realtime (socket.io) initialised");
  return io;
}

function getIo() {
  return io;
}

function emitTripEvent(tripId, event) {
  if (!io || !tripId) return;
  const payload = { tripId: String(tripId), ...event };
  io.to("ops").to(`trip:${tripId}`).emit("trip:event", payload);
}

function emitTripLocation(tripId, location) {
  if (!io || !tripId) return;
  io.to("ops").to(`trip:${tripId}`).emit("trip:location", { tripId: String(tripId), ...location });
}

function emitTripStatus(tripId, status, extra = {}) {
  if (!io || !tripId) return;
  io.to("ops").to(`trip:${tripId}`).emit("trip:status", { tripId: String(tripId), status, ...extra });
}

function emitToUser(userId, eventName, payload) {
  if (!io || !userId) return;
  io.to(`user:${userId}`).emit(eventName, payload);
}

function emitToOps(eventName, payload) {
  if (!io) return;
  io.to("ops").emit(eventName, payload);
}

module.exports = { initRealtime, getIo, emitTripEvent, emitTripLocation, emitTripStatus, emitToUser, emitToOps };
