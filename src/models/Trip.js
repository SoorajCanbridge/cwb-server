const mongoose = require("mongoose");

const activitySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    time: { type: String, default: "" },
    location: { type: String, default: "" },
    notes: { type: String, default: "" },
  },
  { _id: true }
);

const itineraryDaySchema = new mongoose.Schema(
  {
    day: { type: Number, required: true },
    title: { type: String, default: "" },
    description: { type: String, default: "" },
    activities: [activitySchema],
  },
  { _id: true }
);

const stopContactSchema = new mongoose.Schema(
  {
    name: { type: String, default: "" },
    role: { type: String, default: "" },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
    notes: { type: String, default: "" },
  },
  { _id: false }
);

const checklistItemSchema = new mongoose.Schema(
  {
    label: { type: String, required: true },
    sortOrder: { type: Number, default: 0 },
    kind: {
      type: String,
      enum: ["pickup", "destination", "attraction", "activity", "stay", "food", "return", "dropoff"],
      default: "destination",
    },
    destinationId: { type: mongoose.Schema.Types.ObjectId, ref: "Destination", default: null },
    requiresBoarding: { type: Boolean, default: false },
    day: { type: Number, default: null },
    address: { type: String, default: "" },
    phone: { type: String, default: "" },
    contactName: { type: String, default: "" },
    contacts: [stopContactSchema],
    plannedArrivalTime: { type: String, default: "" },
    plannedDepartureTime: { type: String, default: "" },
    plannedDurationMinutes: { type: Number, default: null },
    instructions: { type: String, default: "" },
    expectedLat: { type: Number, default: null },
    expectedLng: { type: Number, default: null },
    radiusMeters: { type: Number, default: 250 },
    arrivedAt: { type: Date, default: null },
    departedAt: { type: Date, default: null },
    timeSpentMinutes: { type: Number, default: null },
    status: {
      type: String,
      enum: ["pending", "completed", "skipped"],
      default: "pending",
    },
    verificationStatus: {
      type: String,
      enum: ["pending", "verified", "within_radius", "outside_radius", "manual_review"],
      default: "pending",
    },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    distanceMeters: { type: Number, default: null },
    gpsAccuracy: { type: Number, default: null },
    imageUrl: { type: String, default: "" },
    notes: { type: String, default: "" },
  },
  { _id: true }
);

const vehicleSchema = new mongoose.Schema(
  {
    number: { type: String, default: "" },
    type: { type: String, default: "" },
    seatingCapacity: { type: Number, default: 0 },
  },
  { _id: false }
);

const prepItemSchema = new mongoose.Schema(
  {
    key: { type: String, default: "" },
    label: { type: String, required: true },
    required: { type: Boolean, default: true },
    done: { type: Boolean, default: false },
    doneAt: { type: Date, default: null },
    doneBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    notes: { type: String, default: "" },
    imageUrl: { type: String, default: "" },
  },
  { _id: true }
);

const lastLocationSchema = new mongoose.Schema(
  {
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    accuracy: { type: Number, default: null },
    speed: { type: Number, default: null },
    heading: { type: Number, default: null },
    at: { type: Date, default: null },
  },
  { _id: false }
);

const settlementSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["pending", "settled"], default: "pending" },
    advancePaidPaise: { type: Number, default: 0 },
    expensePaise: { type: Number, default: 0 },
    cashCollectedPaise: { type: Number, default: 0 },
    upiCollectedPaise: { type: Number, default: 0 },
    pendingClaimsPaise: { type: Number, default: 0 },
    netCashPaise: { type: Number, default: 0 },
    settledAt: { type: Date, default: null },
    settledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    notes: { type: String, default: "" },
  },
  { _id: false }
);

const DEFAULT_PREP_CHECKLIST = [
  { key: "vehicle", label: "Vehicle inspected (fuel, tyres, first-aid kit)" },
  { key: "documents", label: "Trip documents & passenger manifest downloaded" },
  { key: "advance", label: "Trip advance received" },
  { key: "passengers", label: "All passengers contacted with pickup details" },
  { key: "stops", label: "Stops, stay and food vendors confirmed" },
];

const tripSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    packageId: { type: mongoose.Schema.Types.ObjectId, ref: "Package", default: null },
    destinationId: { type: mongoose.Schema.Types.ObjectId, ref: "Destination", default: null },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    reportingTime: { type: String, default: "" },
    startLocation: { type: String, default: "" },
    endLocation: { type: String, default: "" },
    pickupPoint: { type: String, default: "" },
    dropoffPoint: { type: String, default: "" },
    route: { type: String, default: "" },
    specialInstructions: { type: String, default: "" },
    emergencyContacts: { type: String, default: "" },
    officeContact: { type: String, default: "" },
    capacity: { type: Number, required: true, min: 1 },
    reservedSlots: { type: Number, default: 0, min: 0 },
    bookedSlots: { type: Number, default: 0, min: 0 },
    blockedSlots: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["scheduled", "assigned", "ready", "started", "in_progress", "completed", "cancelled", "emergency"],
      default: "scheduled",
    },
    statusBeforeEmergency: { type: String, default: "" },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    captainId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", default: null },
    vehicle: { type: vehicleSchema, default: () => ({}) },
    itinerary: [itineraryDaySchema],
    checklist: [checklistItemSchema],
    // Pickup planning: single point, several fixed points, or door-to-door per passenger.
    pickupMode: { type: String, enum: ["single", "multi", "individual"], default: "single" },
    // Captain preparation window (T-prepWindowHours before startAt)
    prepOpensAt: { type: Date, default: null },
    prepNotifiedAt: { type: Date, default: null },
    prepChecklist: { type: [prepItemSchema], default: () => DEFAULT_PREP_CHECKLIST.map((item) => ({ ...item })) },
    prepCompletedAt: { type: Date, default: null },
    customerReminderSentAt: { type: Date, default: null },
    // Live tracking
    lastLocation: { type: lastLocationSchema, default: () => ({}) },
    trackingStaleNotifiedAt: { type: Date, default: null },
    // Post-trip settlement
    settlement: { type: settlementSchema, default: () => ({}) },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

tripSchema.index({ startAt: 1, status: 1 });
tripSchema.index({ prepOpensAt: 1, prepNotifiedAt: 1 });
tripSchema.index({ captainId: 1, startAt: 1 });
tripSchema.index({ driverId: 1, startAt: 1 });
tripSchema.index({ vehicleId: 1, startAt: 1 });
tripSchema.index({ "vehicle.number": 1, startAt: 1 });

tripSchema.virtual("availableSlots").get(function availableSlots() {
  return Math.max(0, this.capacity - this.reservedSlots - this.bookedSlots - this.blockedSlots);
});

module.exports = mongoose.model("Trip", tripSchema);
module.exports.DEFAULT_PREP_CHECKLIST = DEFAULT_PREP_CHECKLIST;
