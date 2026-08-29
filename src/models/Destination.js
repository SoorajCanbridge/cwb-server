const mongoose = require("mongoose");

const destinationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    region: { type: String, trim: true, default: "" },
    description: { type: String, default: "" },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    radiusMeters: { type: Number, default: 250 },
    status: { type: String, enum: ["draft", "published", "archived"], default: "published" },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

destinationSchema.index({ name: 1 });
destinationSchema.index({ status: 1 });

module.exports = mongoose.model("Destination", destinationSchema);
