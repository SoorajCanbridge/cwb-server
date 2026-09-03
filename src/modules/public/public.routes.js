/**
 * Unauthenticated, rate-limited endpoints for customer-facing links
 * (quotation view/accept/payment claim, company payment info).
 */
const express = require("express");
const Joi = require("joi");
const rateLimit = require("express-rate-limit");
const { success, error } = require("../../utils/ApiResponse");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const quotationService = require("../quotations/quotation.service");
const bookingService = require("../bookings/booking.service");
const settingsService = require("../settings/settings.service");
const { objectId } = require("../../utils/moduleHttp");
const { upload, fileUrl } = require("../../utils/uploads");
const ApiError = require("../../utils/ApiError");

const publicLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => error(res, { status: 429, message: "Too many requests, please try again later", code: "RATE_LIMITED" }),
});

const tokenParam = Joi.object({ token: Joi.string().min(8).max(128).required() }).required();

const acceptSchema = Joi.object({
  params: tokenParam,
  body: Joi.object({ name: Joi.string().allow(""), phone: Joi.string().allow("") }),
});

const claimSchema = Joi.object({
  params: tokenParam,
  body: Joi.object({
    amountPaise: Joi.number().integer().min(1).required(),
    method: Joi.string().valid("upi", "bank", "cash", "other").default("upi"),
    reference: Joi.string().allow(""),
    utr: Joi.string().allow(""),
    payerName: Joi.string().allow(""),
    phone: Joi.string().allow(""),
    screenshotUrl: Joi.string().allow(""),
    notes: Joi.string().allow(""),
    stage: Joi.string().valid("advance", "second", "final", "other"),
  }).required(),
});

async function viewQuotation(req, res) {
  return success(res, { message: "Quotation", data: await quotationService.publicView(req.params.token) });
}
async function acceptQuotation(req, res) {
  return success(res, { message: "Quotation accepted", data: await quotationService.publicAccept(req.params.token, req.body || {}, req) });
}
async function claimPayment(req, res) {
  return success(res, { message: "Payment reported. We will verify and confirm shortly.", data: await quotationService.publicPaymentClaim(req.params.token, req.body, req) });
}
async function company(req, res) {
  return success(res, { message: "Company info", data: await settingsService.publicInfo() });
}
async function uploadFile(req, res) {
  if (!req.file) throw ApiError.validation({ file: "File is required" });
  return success(res, { message: "File uploaded", data: { url: fileUrl(req, req.file), name: req.file.originalname }, status: 201 });
}

const ratingParams = Joi.object({ bookingId: objectId.required() }).required();
const ratingSchema = Joi.object({
  params: ratingParams,
  body: Joi.object({ stars: Joi.number().integer().min(1).max(5).required(), comment: Joi.string().max(2000).allow("") }).required(),
});
async function ratingInfo(req, res) {
  return success(res, { message: "Rating link", data: await bookingService.publicRatingInfo(req.params.bookingId) });
}
async function submitRating(req, res) {
  return success(res, { message: "Thank you for your feedback!", data: await bookingService.publicRate(req.params.bookingId, req.body, req), status: 201 });
}

const router = express.Router();
router.use(publicLimiter);
router.get("/company", catchAsync(company));
router.get("/quotations/:token", validate(Joi.object({ params: tokenParam })), catchAsync(viewQuotation));
router.post("/quotations/:token/accept", validate(acceptSchema), catchAsync(acceptQuotation));
router.post("/quotations/:token/payment-claim", validate(claimSchema), catchAsync(claimPayment));
router.post("/quotations/:token/uploads", validate(Joi.object({ params: tokenParam })), upload.single("file"), catchAsync(uploadFile));
router.get("/ratings/:bookingId", validate(Joi.object({ params: ratingParams })), catchAsync(ratingInfo));
router.post("/ratings/:bookingId", validate(ratingSchema), catchAsync(submitRating));

module.exports = router;
