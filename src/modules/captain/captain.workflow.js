const ApiError = require("../../utils/ApiError");
const { idOf } = require("../../utils/serialize");
const { CHECKLIST_KINDS, OPTIONAL_BOARDING_KINDS } = require("../../constants/destinations");

function checklistKind(item) {
  if (item.kind && CHECKLIST_KINDS.includes(item.kind)) return item.kind;
  const label = String(item.label || "").toLowerCase();
  if (label.includes("pickup")) return "pickup";
  if (label.includes("drop")) return "dropoff";
  if (label.includes("return")) return "return";
  if (label.includes("stay") || label.includes("hotel") || label.includes("camp")) return "stay";
  if (label.includes("meal") || label.includes("food") || label.includes("lunch") || label.includes("dinner") || label.includes("breakfast")) return "food";
  if (label.includes("activity") || label.includes("attraction") || label.includes("trek")) return "activity";
  if (label.includes("destination")) return "destination";
  return item.kind || "destination";
}

function itemRequiresBoarding(item) {
  const kind = checklistKind(item);
  if (OPTIONAL_BOARDING_KINDS.includes(kind)) return Boolean(item.requiresBoarding);
  return ["pickup", "destination", "return", "dropoff"].includes(kind);
}

function boardingPhase(item) {
  const kind = checklistKind(item);
  if (kind === "pickup") return "pickup";
  if (kind === "dropoff") return "dropoff";
  return "reboard";
}

function sortedChecklist(trip) {
  return [...(trip.checklist || [])].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
}

function itemDone(item) {
  return item.status === "completed" || item.status === "skipped";
}

function serializeBoarding(check) {
  if (!check) return null;
  return {
    id: idOf(check),
    checklistItemId: String(check.checklistItemId),
    phase: check.phase,
    status: check.status,
    at: check.at,
    method: check.method || "",
    lat: check.lat,
    lng: check.lng,
    notes: check.notes || "",
  };
}

function checkFor(passenger, checklistItemId, phase) {
  return (passenger.boardingChecks || []).find(
    (check) => String(check.checklistItemId) === String(checklistItemId) && check.phase === phase
  );
}

function stopIdOf(item) {
  if (!item) return "";
  if (typeof item === "string") return item;
  return String(item.id || item._id || "");
}

/**
 * Passengers expected at a stop for a given phase.
 * - pickup: passengers assigned to this pickup stop (via pickupStopId); unassigned passengers are
 *   expected at the first pickup stop so single-point trips keep working unchanged.
 * - reboard: everyone who boarded (not cancelled / absent).
 * - dropoff: passengers assigned to this drop stop, unassigned ones at the last drop stop.
 */
function expectedPassengers(passengers, phase, item = null, items = []) {
  const stopId = stopIdOf(item);
  const sameKind = items.filter((entry) => checklistKind(entry) === (phase === "dropoff" ? "dropoff" : "pickup"));
  const fallbackStop = phase === "dropoff" ? sameKind[sameKind.length - 1] : sameKind[0];
  const isFallback = !stopId || !fallbackStop || stopIdOf(fallbackStop) === stopId || sameKind.length <= 1;
  return passengers.filter((passenger) => {
    if (passenger.attendanceStatus === "cancelled") return false;
    if ((phase === "reboard" || phase === "dropoff") && passenger.attendanceStatus === "absent") return false;
    if (phase === "pickup" && stopId && sameKind.length > 1) {
      const assigned = passenger.pickupStopId ? String(passenger.pickupStopId) : "";
      if (assigned) return assigned === stopId;
      return isFallback;
    }
    if (phase === "dropoff" && stopId && sameKind.length > 1) {
      const assigned = passenger.dropStopId ? String(passenger.dropStopId) : "";
      if (assigned) return assigned === stopId;
      return isFallback;
    }
    return true;
  });
}

function boardingSummary(passengers, item, phase, items = []) {
  const checklistItemId = stopIdOf(item);
  const expected = expectedPassengers(passengers, phase, item, items);
  const rows = expected.map((passenger) => {
    const check = checkFor(passenger, checklistItemId, phase);
    const status = check?.status || (phase === "pickup" && passenger.attendanceStatus !== "pending" ? passenger.attendanceStatus : "pending");
    return { passenger, status, check };
  });
  const accounted = rows.filter((row) => row.status && row.status !== "pending");
  const missing = rows.filter((row) => !row.status || row.status === "pending").map((row) => row.passenger);
  return {
    expected: expected.length,
    present: rows.filter((row) => row.status === "present" || row.status === "late").length,
    accounted: accounted.length,
    missing: missing.map((passenger) => ({
      id: passenger.id || String(passenger._id),
      name: passenger.name,
      phone: passenger.phone || "",
      pickupLocation: passenger.pickupLocation || "",
      dropLocation: passenger.dropLocation || "",
    })),
    complete: expected.length > 0 ? accounted.length === expected.length : true,
    phase,
    checklistItemId: String(checklistItemId),
  };
}

function enrichItem(item) {
  const kind = checklistKind(item);
  return {
    ...item,
    id: item.id || idOf(item),
    kind,
    requiresBoarding: itemRequiresBoarding(item),
    boardingPhase: boardingPhase(item),
  };
}

function finalize(result) {
  const items = result.items || [];
  const doneCount = items.filter(itemDone).length;
  const total = items.length;
  const finished = result.step === "done" || result.step === "complete";
  return {
    ...result,
    progress: {
      stop: finished ? total || 1 : Math.min(doneCount + 1, total || 1),
      total,
      boarded: result.boarding?.present ?? 0,
      expected: result.boarding?.expected ?? 0,
      accounted: result.boarding?.accounted ?? 0,
      missing: result.boarding?.missing?.length ?? 0,
    },
  };
}

function buildWorkflow(trip, passengers) {
  const status = trip.status;
  const items = sortedChecklist(trip).map(enrichItem);

  if (["completed", "cancelled"].includes(status)) {
    return finalize({ step: "done", nextLabel: "Trip complete", canProceed: true, checklistItem: null, boarding: null, items });
  }
  if (["scheduled", "assigned", "ready"].includes(status)) {
    return finalize({
      step: "start_trip",
      nextLabel: status === "ready" ? "Start trip" : "Mark ready & start",
      canProceed: true,
      checklistItem: items[0] || null,
      boarding: null,
      items,
    });
  }

  for (const item of items) {
    const phase = boardingPhase(item);
    const boarding = itemRequiresBoarding(item) ? boardingSummary(passengers, item, phase, items) : null;

    if (item.kind === "pickup") {
      if (boarding && !boarding.complete) {
        return finalize({ step: "boarding", nextLabel: "Complete pickup roll call", canProceed: false, checklistItem: item, boarding, items });
      }
      if (!itemDone(item)) {
        return finalize({ step: "verify", nextLabel: "Verify pickup location", canProceed: true, checklistItem: item, boarding, items });
      }
      continue;
    }

    if (item.kind === "dropoff") {
      if (boarding && !boarding.complete) {
        return finalize({ step: "boarding", nextLabel: "Complete drop-off roll call", canProceed: false, checklistItem: item, boarding, items });
      }
      if (!itemDone(item)) {
        return finalize({ step: "verify", nextLabel: "Verify drop-off", canProceed: true, checklistItem: item, boarding, items });
      }
      continue;
    }

    if (!itemDone(item)) {
      return finalize({
        step: "verify",
        nextLabel: item.kind === "destination" ? "Destination reached" : `Complete: ${item.label}`,
        canProceed: true,
        checklistItem: item,
        boarding,
        items,
      });
    }
    if (boarding && !boarding.complete) {
      return finalize({ step: "boarding", nextLabel: "Back to vehicle — roll call", canProceed: false, checklistItem: item, boarding, items });
    }
  }

  return finalize({ step: "complete", nextLabel: "Complete trip", canProceed: true, checklistItem: null, boarding: null, items });
}

function assertPickupComplete(trip, passengers) {
  const items = sortedChecklist(trip).map(enrichItem);
  const pickups = items.filter((item) => item.kind === "pickup");
  if (!pickups.length) return;
  for (const pickup of pickups) {
    const boarding = boardingSummary(passengers, pickup, "pickup", items);
    if (!boarding.complete) {
      throw ApiError.conflict(`Pickup roll call is incomplete at ${pickup.label}`);
    }
  }
}

function assertDropoffComplete(trip, passengers) {
  const items = sortedChecklist(trip).map(enrichItem);
  const unfinished = items.filter((item) => !itemDone(item));
  if (unfinished.length) {
    throw ApiError.conflict("Destination checklist is incomplete");
  }
  const dropoffs = items.filter((item) => item.kind === "dropoff");
  for (const dropoff of dropoffs) {
    const boarding = boardingSummary(passengers, dropoff, "dropoff", items);
    if (!boarding.complete) {
      throw ApiError.conflict(`Drop-off roll call is incomplete at ${dropoff.label}`);
    }
  }
}

/** Per-stop passenger expectations, used by the office manifest and captain pickup plan. */
function pickupPlan(trip, passengers) {
  const items = sortedChecklist(trip).map(enrichItem);
  return items
    .filter((item) => item.kind === "pickup" || item.kind === "dropoff")
    .map((item) => {
      const phase = item.kind === "pickup" ? "pickup" : "dropoff";
      const expected = expectedPassengers(passengers, phase, item, items);
      return {
        stopId: item.id,
        label: item.label,
        kind: item.kind,
        plannedArrivalTime: item.plannedArrivalTime || "",
        address: item.address || "",
        expectedLat: item.expectedLat,
        expectedLng: item.expectedLng,
        status: item.status,
        passengers: expected.map((passenger) => ({
          id: passenger.id || String(passenger._id),
          bookingId: passenger.bookingId,
          name: passenger.name,
          phone: passenger.phone || "",
          attendanceStatus: passenger.attendanceStatus,
          contactedAt: passenger.contactedAt || null,
          assigned: Boolean(phase === "pickup" ? passenger.pickupStopId : passenger.dropStopId),
        })),
      };
    });
}

module.exports = {
  checklistKind,
  itemRequiresBoarding,
  boardingPhase,
  sortedChecklist,
  serializeBoarding,
  checkFor,
  expectedPassengers,
  boardingSummary,
  enrichItem,
  buildWorkflow,
  assertPickupComplete,
  assertDropoffComplete,
  pickupPlan,
  stopIdOf,
};
