const mongoose = require("mongoose");

const tripDocumentSchema = new mongoose.Schema(
  {
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true },
    type: {
      type: String,
      enum: [
        "invoice",
        "itinerary",
        "passenger_manifest",
        "booking_confirmation",
        "emergency_instructions",
        "driver_instructions",
        "expense_receipt",
        "other",
      ],
      required: true,
    },
    title: { type: String, required: true, trim: true },
    fileUrl: { type: String, default: "" },
    source: { type: String, enum: ["generated", "uploaded"], default: "uploaded" },
    notes: { type: String, default: "" },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

tripDocumentSchema.index({ tripId: 1, type: 1 });

module.exports = mongoose.model("TripDocument", tripDocumentSchema);
