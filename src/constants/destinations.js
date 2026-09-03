const DESTINATION_KINDS = [
  "destination",
  "attraction",
  "activity",
  "stay",
  "food",
  "viewpoint",
  "pickup",
  "dropoff",
  "medical",
  "fuel",
  "other",
];

const CHECKLIST_KINDS = ["pickup", "destination", "attraction", "activity", "stay", "food", "return", "dropoff"];

const OPTIONAL_BOARDING_KINDS = ["activity", "stay", "food", "attraction"];

function stopKindFromDestination(kind) {
  if (kind === "pickup") return "pickup";
  if (kind === "dropoff") return "dropoff";
  if (kind === "stay") return "stay";
  if (kind === "food") return "food";
  if (kind === "activity" || kind === "attraction" || kind === "viewpoint") return kind === "attraction" ? "attraction" : "activity";
  return "destination";
}

module.exports = {
  DESTINATION_KINDS,
  CHECKLIST_KINDS,
  OPTIONAL_BOARDING_KINDS,
  stopKindFromDestination,
};
