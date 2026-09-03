const express = require("express");
const Joi = require("joi");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const controller = require("./notification.controller");

const broadcastSchema = Joi.object({
  body: Joi.object({
    title: Joi.string().trim().min(3).required(),
    body: Joi.string().allow(""),
  }).required(),
});

const router = express.Router();

router.use(authenticate);
router.get("/", catchAsync(controller.list));
router.post("/mark-all-read", catchAsync(controller.markAllRead));
router.post("/broadcast", requirePermission("trips.update"), validate(broadcastSchema), catchAsync(controller.broadcast));
router.patch("/:id/read", catchAsync(controller.markRead));

module.exports = router;
