const mongoose = require("mongoose");

const packageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true },
    destinationId: { type: mongoose.Schema.Types.ObjectId, ref: "Destination", default: null },
    description: { type: String, default: "" },
    durationDays: { type: Number, default: 1, min: 1 },
    basePricePaise: { type: Number, default: 0, min: 0 },
    inclusions: [{ type: String }],
    exclusions: [{ type: String }],
    status: { type: String, enum: ["draft", "published", "archived"], default: "published" },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

packageSchema.index({ name: 1 });
packageSchema.index({ destinationId: 1 });

module.exports = mongoose.model("Package", packageSchema);
