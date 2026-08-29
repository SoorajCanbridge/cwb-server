const mongoose = require("mongoose");

const syncEventSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    result: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SyncEvent", syncEventSchema);
