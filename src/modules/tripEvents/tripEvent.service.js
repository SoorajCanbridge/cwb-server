const TripEvent = require("../../models/TripEvent");
const { idOf, pickUser } = require("../../utils/serialize");
const realtime = require("../../realtime");

function serializeTripEvent(doc) {
  return {
    id: idOf(doc),
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    type: doc.type,
    title: doc.title || "",
    body: doc.body || "",
    checklistItemId: doc.checklistItemId ? String(doc.checklistItemId) : "",
    bookingId: doc.bookingId ? idOf(doc.bookingId) : "",
    passengerId: doc.passengerId ? String(doc.passengerId) : "",
    expenseId: doc.expenseId ? idOf(doc.expenseId) : "",
    ticketId: doc.ticketId ? idOf(doc.ticketId) : "",
    actor: pickUser(doc.actorId),
    at: doc.at,
    lat: doc.lat,
    lng: doc.lng,
    accuracy: doc.accuracy,
    severity: doc.severity || "info",
    payload: doc.payload || {},
    attachments: doc.attachments || [],
    createdAt: doc.createdAt,
  };
}

/**
 * Persist a trip event and push it to realtime subscribers.
 * Never throws: an event write failure must not break the primary action.
 */
async function record(tripId, event, actor) {
  try {
    const doc = await TripEvent.create({
      tripId,
      type: event.type,
      title: event.title || "",
      body: event.body || "",
      checklistItemId: event.checklistItemId || null,
      bookingId: event.bookingId || null,
      passengerId: event.passengerId || null,
      expenseId: event.expenseId || null,
      ticketId: event.ticketId || null,
      actorId: actor?._id || actor || null,
      at: event.at || new Date(),
      lat: event.lat ?? null,
      lng: event.lng ?? null,
      accuracy: event.accuracy ?? null,
      severity: event.severity || "info",
      payload: event.payload || {},
      attachments: event.attachments || [],
    });
    const serialized = serializeTripEvent({ ...doc.toObject(), actorId: actor && actor.name ? actor : doc.actorId });
    realtime.emitTripEvent(tripId, { event: serialized });
    return serialized;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("tripEvent.record failed", error.message);
    return null;
  }
}

async function list(tripId, query = {}) {
  const filter = { tripId };
  if (query.type) filter.type = query.type;
  if (query.since) filter.at = { $gt: new Date(query.since) };
  const limit = Math.min(Number(query.limit) || 200, 500);
  const items = await TripEvent.find(filter).populate("actorId").sort({ at: -1 }).limit(limit).lean();
  return { items: items.map(serializeTripEvent) };
}

async function recent(query = {}) {
  const filter = {};
  if (query.tripIds?.length) filter.tripId = { $in: query.tripIds };
  if (query.since) filter.at = { $gt: new Date(query.since) };
  if (query.severity) filter.severity = query.severity;
  const limit = Math.min(Number(query.limit) || 100, 300);
  const items = await TripEvent.find(filter).populate(["actorId", "tripId"]).sort({ at: -1 }).limit(limit).lean();
  return {
    items: items.map((item) => ({
      ...serializeTripEvent(item),
      trip: item.tripId && item.tripId.name ? { id: idOf(item.tripId), name: item.tripId.name, code: item.tripId.code } : null,
    })),
  };
}

module.exports = { record, list, recent, serializeTripEvent };
