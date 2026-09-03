const mongoose = require("mongoose");

const boardingCheckSchema = new mongoose.Schema(
  {
    checklistItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    phase: { type: String, enum: ["pickup", "reboard", "dropoff"], required: true },
    status: {
      type: String,
      enum: ["pending", "present", "absent", "late", "replaced"],
      default: "pending",
    },
    at: { type: Date, default: Date.now },
    method: { type: String, default: "manual" },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    notes: { type: String, default: "" },
  },
  { _id: true }
);

const passengerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    age: { type: Number, default: null },
    gender: { type: String, enum: ["male", "female", "other", "unspecified"], default: "unspecified" },
    phone: { type: String, default: "" },
    emergencyContact: { type: String, default: "" },
    pickupLocation: { type: String, default: "" },
    dropLocation: { type: String, default: "" },
    // References to Trip.checklist items of kind pickup / dropoff (multi-point pickup plans)
    pickupStopId: { type: mongoose.Schema.Types.ObjectId, default: null },
    dropStopId: { type: mongoose.Schema.Types.ObjectId, default: null },
    contactedAt: { type: Date, default: null },
    contactedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    specialRequirements: { type: String, default: "" },
    attendanceStatus: {
      type: String,
      enum: ["pending", "present", "absent", "late", "cancelled", "replaced"],
      default: "pending",
    },
    attendanceAt: { type: Date, default: null },
    attendanceMethod: {
      type: String,
      enum: ["", "manual", "qr", "otp", "biometric"],
      default: "",
    },
    attendanceBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    attendanceLat: { type: Number, default: null },
    attendanceLng: { type: Number, default: null },
    attendanceDeviceInfo: { type: String, default: "" },
    attendanceOtpHash: { type: String, default: "" },
    attendanceOtpExpiresAt: { type: Date, default: null },
    boardingChecks: [boardingCheckSchema],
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
    // Where the payment was recorded: office desk, captain in the field, or customer self-claim via public link
    source: { type: String, enum: ["office", "captain", "customer"], default: "office" },
    payerName: { type: String, default: "" },
    screenshotUrl: { type: String, default: "" },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    verifiedAt: { type: Date, default: null },
    rejectReason: { type: String, default: "" },
    paidAt: { type: Date, default: Date.now },
    notes: { type: String, default: "" },
  },
  { _id: true, timestamps: true }
);

const chargeSchema = new mongoose.Schema(
  {
    code: { type: String, default: "" },
    label: { type: String, required: true },
    amountPaise: { type: Number, required: true, min: 1 },
    reason: { type: String, default: "" },
    imageUrl: { type: String, default: "" },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    addedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ["active", "waived"], default: "active" },
  },
  { _id: true }
);

const bookingSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true },
    packageId: { type: mongoose.Schema.Types.ObjectId, ref: "Package", default: null },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    quotationId: { type: mongoose.Schema.Types.ObjectId, ref: "Quotation", default: null },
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
    // Extra charges added during the trip (damage, extra activity, upgrades)
    charges: [chargeSchema],
    chargesPaise: { type: Number, default: 0, min: 0 },
    // Tentative bookings release their slots after this instant if not confirmed
    holdExpiresAt: { type: Date, default: null },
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
bookingSchema.index({ "payments.status": 1 });
bookingSchema.index({ holdExpiresAt: 1, status: 1 });

module.exports = mongoose.model("Booking", bookingSchema);
