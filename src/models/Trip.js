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

const checklistItemSchema = new mongoose.Schema(
  {
    label: { type: String, required: true },
    sortOrder: { type: Number, default: 0 },
    expectedLat: { type: Number, default: null },
    expectedLng: { type: Number, default: null },
    radiusMeters: { type: Number, default: 250 },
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
    captainId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", default: null },
    vehicle: { type: vehicleSchema, default: () => ({}) },
    itinerary: [itineraryDaySchema],
    checklist: [checklistItemSchema],
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

tripSchema.index({ startAt: 1, status: 1 });
tripSchema.index({ captainId: 1, startAt: 1 });
tripSchema.index({ driverId: 1, startAt: 1 });
tripSchema.index({ vehicleId: 1, startAt: 1 });
tripSchema.index({ "vehicle.number": 1, startAt: 1 });

tripSchema.virtual("availableSlots").get(function availableSlots() {
  return Math.max(0, this.capacity - this.reservedSlots - this.bookedSlots - this.blockedSlots);
});

module.exports = mongoose.model("Trip", tripSchema);
