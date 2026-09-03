const {
  buildWorkflow,
  boardingSummary,
  assertPickupComplete,
  assertDropoffComplete,
} = require("../src/modules/captain/captain.workflow");

function passenger(overrides = {}) {
  return {
    id: overrides.id || "p1",
    name: "Asha",
    attendanceStatus: "pending",
    pickupLocation: "Majestic",
    dropLocation: "Electronic City",
    boardingChecks: [],
    ...overrides,
  };
}

function trip(status, checklist) {
  return { status, checklist };
}

describe("captain boarding workflow", () => {
  const items = [
    { _id: "c1", id: "c1", label: "Pickup completed", status: "pending" },
    { _id: "c2", id: "c2", label: "Destination reached", status: "pending" },
    { _id: "c3", id: "c3", label: "Drop-off completed", status: "pending" },
  ];

  it("asks to start before any boarding", () => {
    const workflow = buildWorkflow(trip("ready", items), [passenger()]);
    expect(workflow.step).toBe("start_trip");
    expect(workflow.nextLabel).toBe("Start trip");
  });

  it("requires pickup roll call after start", () => {
    const workflow = buildWorkflow(trip("started", items), [passenger()]);
    expect(workflow.step).toBe("boarding");
    expect(workflow.boarding.complete).toBe(false);
    expect(workflow.progress.missing).toBe(1);
  });

  it("moves to pickup GPS after everyone is accounted", () => {
    const boarded = passenger({
      attendanceStatus: "present",
      boardingChecks: [{ checklistItemId: "c1", phase: "pickup", status: "present" }],
    });
    const workflow = buildWorkflow(trip("started", items), [boarded]);
    expect(workflow.step).toBe("verify");
    expect(workflow.checklistItem.kind).toBe("pickup");
  });

  it("requires reboard after destination GPS", () => {
    const people = [
      passenger({
        attendanceStatus: "present",
        boardingChecks: [{ checklistItemId: "c1", phase: "pickup", status: "present" }],
      }),
    ];
    const done = items.map((item, index) => ({ ...item, status: index < 2 ? "completed" : "pending" }));
    const workflow = buildWorkflow(trip("in_progress", done), people);
    expect(workflow.step).toBe("boarding");
    expect(workflow.nextLabel).toMatch(/roll call/i);
    expect(workflow.checklistItem.kind).toBe("destination");
  });

  it("skips pickup no-shows on later roll calls", () => {
    const missing = passenger({ id: "p2", name: "Rohan", attendanceStatus: "absent" });
    const present = passenger({
      attendanceStatus: "present",
      boardingChecks: [{ checklistItemId: "c1", phase: "pickup", status: "present" }],
    });
    const summary = boardingSummary([present, missing], "c2", "reboard");
    expect(summary.expected).toBe(1);
    expect(summary.missing[0].id).toBe("p1");
  });

  it("blocks in-progress and complete until roll calls finish", () => {
    const people = [passenger()];
    expect(() => assertPickupComplete(trip("started", items), people)).toThrow("Pickup roll call is incomplete");
    expect(() => assertDropoffComplete(trip("in_progress", items), people)).toThrow("Destination checklist is incomplete");
  });
});
