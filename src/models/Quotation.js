const mongoose = require("mongoose");

const QUOTATION_STATUSES = ["draft", "sent", "viewed", "accepted", "rejected", "expired", "superseded", "converted"];

const quotationItemSchema = new mongoose.Schema(
  {
    label: { type: String, required: true },
    description: { type: String, default: "" },
    quantity: { type: Number, default: 1, min: 0 },
    unitPaise: { type: Number, default: 0, min: 0 },
    amountPaise: { type: Number, default: 0, min: 0 },
  },
  { _id: true }
);

const scheduleItemSchema = new mongoose.Schema(
  {
    stage: { type: String, enum: ["advance", "second", "final", "other"], default: "advance" },
    label: { type: String, default: "" },
    amountPaise: { type: Number, required: true, min: 0 },
    dueAt: { type: Date, default: null },
  },
  { _id: true }
);

const quotationSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    version: { type: Number, default: 1 },
    rootId: { type: mongoose.Schema.Types.ObjectId, ref: "Quotation", default: null },
    previousId: { type: mongoose.Schema.Types.ObjectId, ref: "Quotation", default: null },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
    packageId: { type: mongoose.Schema.Types.ObjectId, ref: "Package", default: null },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null },
    salespersonId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    title: { type: String, default: "" },
    // Snapshot of the recipient so the public page works even if the lead changes
    recipient: {
      name: { type: String, default: "" },
      phone: { type: String, default: "" },
      email: { type: String, default: "" },
    },
    travelDate: { type: Date, default: null },
    peopleCount: { type: Number, default: 1, min: 1 },
    items: [quotationItemSchema],
    subtotalPaise: { type: Number, default: 0, min: 0 },
    discountPaise: { type: Number, default: 0, min: 0 },
    taxPaise: { type: Number, default: 0, min: 0 },
    totalPaise: { type: Number, default: 0, min: 0 },
    paymentSchedule: [scheduleItemSchema],
    inclusions: { type: [String], default: [] },
    exclusions: { type: [String], default: [] },
    terms: { type: String, default: "" },
    notes: { type: String, default: "" },
    validUntil: { type: Date, default: null },
    status: { type: String, enum: QUOTATION_STATUSES, default: "draft" },
    publicToken: { type: String, default: "", index: true },
    sentAt: { type: Date, default: null },
    sentVia: { type: [String], default: [] },
    viewedAt: { type: Date, default: null },
    viewCount: { type: Number, default: 0 },
    acceptedAt: { type: Date, default: null },
    acceptedBy: {
      name: { type: String, default: "" },
      phone: { type: String, default: "" },
      ip: { type: String, default: "" },
      source: { type: String, enum: ["", "public", "office"], default: "" },
    },
    rejectedAt: { type: Date, default: null },
    rejectReason: { type: String, default: "" },
    convertedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

quotationSchema.index({ leadId: 1, createdAt: -1 });
quotationSchema.index({ customerId: 1, createdAt: -1 });
quotationSchema.index({ status: 1, validUntil: 1 });

module.exports = mongoose.model("Quotation", quotationSchema);
module.exports.QUOTATION_STATUSES = QUOTATION_STATUSES;
