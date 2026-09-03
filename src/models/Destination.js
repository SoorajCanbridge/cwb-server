const mongoose = require("mongoose");
const { DESTINATION_KINDS } = require("../constants/destinations");

const contactSchema = new mongoose.Schema(
  {
    name: { type: String, default: "" },
    role: { type: String, default: "" },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
    notes: { type: String, default: "" },
  },
  { _id: true }
);

const destinationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    kind: { type: String, enum: DESTINATION_KINDS, default: "destination" },
    region: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    state: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "India" },
    address: { type: String, default: "" },
    description: { type: String, default: "" },
    highlights: [{ type: String }],
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    radiusMeters: { type: Number, default: 250 },
    mapUrl: { type: String, default: "" },
    typicalArrivalTime: { type: String, default: "" },
    typicalDepartureTime: { type: String, default: "" },
    typicalDurationMinutes: { type: Number, default: null },
    openingHours: { type: String, default: "" },
    bestTimeToVisit: { type: String, default: "" },
    closedDays: { type: String, default: "" },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
    website: { type: String, default: "" },
    emergencyPhone: { type: String, default: "" },
    contacts: [contactSchema],
    amenities: [{ type: String }],
    entryFeePaise: { type: Number, default: 0 },
    costNotes: { type: String, default: "" },
    parkingNotes: { type: String, default: "" },
    instructions: { type: String, default: "" },
    stay: {
      propertyType: { type: String, default: "" },
      checkInTime: { type: String, default: "" },
      checkOutTime: { type: String, default: "" },
      roomType: { type: String, default: "" },
      mealPlan: { type: String, default: "" },
    },
    food: {
      cuisine: { type: String, default: "" },
      mealType: { type: String, default: "" },
      vegFriendly: { type: Boolean, default: false },
    },
    activity: {
      difficulty: { type: String, default: "" },
      durationMinutes: { type: Number, default: null },
      minAge: { type: Number, default: null },
      gearRequired: { type: String, default: "" },
    },
    status: { type: String, enum: ["draft", "published", "archived"], default: "published" },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

destinationSchema.index({ name: 1 });
destinationSchema.index({ status: 1, kind: 1 });
destinationSchema.index({ city: 1, kind: 1 });

module.exports = mongoose.model("Destination", destinationSchema);
