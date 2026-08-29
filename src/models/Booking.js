const mongoose = require("mongoose");

const passengerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    age: { type: Number, default: null },
    gender: { type: String, enum: ["male", "female", "other", "unspecified"], default: "unspecified" },
    phone: { type: String, default: "" },
    emergencyContact: { type: String, default: "" },
    pickupLocation: { type: String, default: "" },
    specialRequirements: { type: String, default: "" },
    attendanceStatus: {
      type: String,
      enum: ["pending", "present", "absent", "late", "cancelled", "replaced"],
      default: "pending",
    },
    attendanceAt: { type: Date, default: null },
    attendanceMethod: { type: String, default: "" },
    attendanceBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    attendanceLat: { type: Number, default: null },
    attendanceLng: { type: Number, default: null },
  },
  { _id: true }
);

const paymentSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    stage: { type: String, enum: ["advance", "second", "final", "other"], default: "other" },
    amountPaise: { type: Number, required: true, min: 1 },
    method: { type: String, enum: ["cash", "upi", "card", "bank", "gateway", "other"], default: "cash" },
    reference: { type: String, default: "" },
    status: { type: String, enum: ["pending", "succeeded", "failed", "refunded"], default: "succeeded" },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    paidAt: { type: Date, default: Date.now },
    notes: { type: String, default: "" },
  },
  { _id: true, timestamps: true }
);

const bookingSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true },
    packageId: { type: mongoose.Schema.Types.ObjectId, ref: "Package", default: null },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null },
    salespersonId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    passengerCount: { type: Number, required: true, min: 1 },
    passengers: [passengerSchema],
    pricePaise: { type: Number, default: 0, min: 0 },
    discountPaise: { type: Number, default: 0, min: 0 },
    taxPaise: { type: Number, default: 0, min: 0 },
    totalPaise: { type: Number, default: 0, min: 0 },
    paidPaise: { type: Number, default: 0, min: 0 },
    balancePaise: { type: Number, default: 0, min: 0 },
    refundedPaise: { type: Number, default: 0, min: 0 },
    completedAt: { type: Date, default: null },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    payments: [paymentSchema],
    status: {
      type: String,
      enum: ["enquiry", "tentative", "confirmed", "partially_paid", "fully_paid", "cancelled", "completed", "refunded"],
      default: "tentative",
    },
    slotState: { type: String, enum: ["reserved", "booked", "released"], default: "reserved" },
    notes: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    cancelReason: { type: String, default: "" },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

bookingSchema.index({ tripId: 1, status: 1 });
bookingSchema.index({ customerId: 1, createdAt: -1 });
bookingSchema.index({ salespersonId: 1 });
bookingSchema.index({ "payments.code": 1 });

module.exports = mongoose.model("Booking", bookingSchema);
