const mongoose = require("mongoose");

const leadSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    phoneNormalized: { type: String, default: "" },
    email: { type: String, trim: true, lowercase: true, default: "" },
    location: { type: String, trim: true, default: "" },
    travelRequirement: { type: String, trim: true, default: "" },
    destination: { type: String, trim: true, default: "" },
    destinationId: { type: mongoose.Schema.Types.ObjectId, ref: "Destination", default: null },
    packageId: { type: mongoose.Schema.Types.ObjectId, ref: "Package", default: null },
    preferredTripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: "LeadCategory", default: null },
    kind: { type: String, enum: ["enquiry", "opportunity"], default: "enquiry" },
    travelDate: { type: Date, default: null },
    peopleCount: { type: Number, default: 1, min: 1 },
    budgetPaise: { type: Number, default: 0, min: 0 },
    source: {
      type: String,
      enum: ["website", "whatsapp", "phone", "facebook", "instagram", "referral", "walkin", "manual", "existing_customer", "other"],
      default: "manual",
    },
    status: {
      type: String,
      enum: ["new", "contacted", "qualified", "quotation", "negotiation", "booked", "lost"],
      default: "new",
    },
    priority: { type: String, enum: ["low", "normal", "high"], default: "normal" },
    tags: [{ type: String, trim: true }],
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    assignedAt: { type: Date, default: null },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    nextFollowUpAt: { type: Date, default: null },
    lastContactedAt: { type: Date, default: null },
    lostReason: {
      type: String,
      enum: ["", "price", "dates", "competitor", "no_response", "not_interested", "other"],
      default: "",
    },
    lostNotes: { type: String, default: "" },
    notes: { type: String, default: "" },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

leadSchema.index({ phoneNormalized: 1, deletedAt: 1 });
leadSchema.index({ status: 1, assignedTo: 1, nextFollowUpAt: 1 });
leadSchema.index({ categoryId: 1, status: 1 });
leadSchema.index({ customerId: 1, status: 1 });
leadSchema.index({ kind: 1, createdAt: -1 });

module.exports = mongoose.model("Lead", leadSchema);
