const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { authenticate } = require("../../middleware/authenticate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./live.service");
const tripEvents = require("../tripEvents/tripEvent.service");

async function board(req, res) {
  return success(res, { message: "Live board", data: await service.board(req.query) });
}
async function tripDetail(req, res) {
  return success(res, { message: "Live trip", data: await service.tripDetail(req.params.id) });
}
async function track(req, res) {
  return success(res, { message: "Trip track", data: await service.track(req.params.id, req.query) });
}
async function events(req, res) {
  return success(res, { message: "Recent events", data: await tripEvents.recent(req.query) });
}

const router = express.Router();
router.use(authenticate);
router.get("/board", requirePermission("live.view"), catchAsync(board));
router.get("/events", requirePermission("live.view"), catchAsync(events));
router.get("/trips/:id", requirePermission("live.view"), validate(idParamSchema()), catchAsync(tripDetail));
router.get(
  "/trips/:id/track",
  requirePermission("live.view"),
  validate(Joi.object({ params: Joi.object({ id: objectId.required() }).required(), query: Joi.object({ since: Joi.date() }) })),
  catchAsync(track)
);

module.exports = router;
