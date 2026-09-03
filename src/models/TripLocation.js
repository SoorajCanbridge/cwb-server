const mongoose = require("mongoose");

const tripLocationSchema = new mongoose.Schema(
  {
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    accuracy: { type: Number, default: null },
    speed: { type: Number, default: null },
    heading: { type: Number, default: null },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

tripLocationSchema.index({ tripId: 1, at: -1 });
// Keep raw pings for 30 days; Trip.lastLocation retains the latest fix indefinitely.
tripLocationSchema.index({ at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

module.exports = mongoose.model("TripLocation", tripLocationSchema);
