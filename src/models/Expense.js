const mongoose = require("mongoose");

const expenseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    kind: { type: String, enum: ["trip", "operational"], default: "trip" },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    checklistItemId: { type: mongoose.Schema.Types.ObjectId, default: null },
    category: {
      type: String,
      enum: [
        "fuel",
        "food",
        "parking",
        "toll",
        "accommodation",
        "entry_fee",
        "activity",
        "maintenance",
        "emergency",
        "office_rent",
        "electricity",
        "internet",
        "marketing",
        "software",
        "salary",
        "transportation",
        "miscellaneous",
      ],
      default: "miscellaneous",
    },
    amountPaise: { type: Number, required: true, min: 1 },
    date: { type: Date, default: Date.now },
    description: { type: String, default: "" },
    paymentMethod: { type: String, enum: ["cash", "upi", "card", "bank", "other"], default: "cash" },
    vendor: { type: String, default: "" },
    receiptUrl: { type: String, default: "" },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    department: { type: String, default: "" },
    status: {
      type: String,
      enum: ["created", "submitted", "reviewed", "approved", "rejected"],
      default: "created",
    },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewNotes: { type: String, default: "" },
    payableStatus: { type: String, enum: ["unpaid", "paid"], default: "unpaid" },
    paidAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

expenseSchema.index({ tripId: 1, status: 1 });
expenseSchema.index({ submittedBy: 1, createdAt: -1 });

module.exports = mongoose.model("Expense", expenseSchema);
