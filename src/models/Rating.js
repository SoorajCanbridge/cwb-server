const mongoose = require("mongoose");

const ratingSchema = new mongoose.Schema(
  {
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, unique: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    stars: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

ratingSchema.index({ tripId: 1 });
ratingSchema.index({ customerId: 1 });

module.exports = mongoose.model("Rating", ratingSchema);
