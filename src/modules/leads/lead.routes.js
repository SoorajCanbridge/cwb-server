const express = require("express");
const Joi = require("joi");
const { success } = require("../../utils/ApiResponse");
const { createController, crudRoutes, objectId, idParamSchema } = require("../../utils/moduleHttp");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./lead.service");

const objectIdOrEmpty = objectId.allow("", null);

const leadBody = {
  name: Joi.string().trim().min(2),
  phone: Joi.string().trim(),
  email: Joi.string().email().allow(""),
  location: Joi.string().allow(""),
  travelRequirement: Joi.string().allow(""),
  destination: Joi.string().allow(""),
  destinationId: objectIdOrEmpty,
  packageId: objectIdOrEmpty,
  preferredTripId: objectIdOrEmpty,
  categoryId: objectIdOrEmpty,
  kind: Joi.string().valid("enquiry", "opportunity"),
  travelDate: Joi.date().allow(null, ""),
  peopleCount: Joi.number().integer().min(1),
  budgetPaise: Joi.number().integer().min(0),
  source: Joi.string(),
  status: Joi.string().valid("new", "contacted", "qualified", "quotation", "negotiation", "booked", "lost"),
  priority: Joi.string().valid("low", "normal", "high"),
  tags: Joi.array().items(Joi.string()),
  assignedTo: objectIdOrEmpty,
  notes: Joi.string().allow(""),
  branchId: objectIdOrEmpty,
  customerId: objectIdOrEmpty,
  force: Joi.boolean(),
};

const createSchema = Joi.object({
  body: Joi.object({ ...leadBody, name: leadBody.name.required(), phone: leadBody.phone.required() }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object(leadBody).required(),
});

const controller = createController(service, {
  list: "Leads fetched",
  get: "Lead fetched",
  create: "Lead created",
  update: "Lead updated",
  remove: "Lead deleted",
  key: "lead",
});

const statusSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    status: Joi.string().valid("new", "contacted", "qualified", "quotation", "negotiation", "booked", "lost").required(),
    lostReason: Joi.string().valid("price", "dates", "competitor", "no_response", "not_interested", "other", "").allow(""),
    lostNotes: Joi.string().allow(""),
    note: Joi.string().allow(""),
  }).required(),
});

const assignSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({ assignedTo: objectId.allow(null, "") }).required(),
});

const convertSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({ customerId: objectId.allow("", null) }).default({}),
});

const activitySchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    body: Joi.string().required(),
    type: Joi.string(),
    channel: Joi.string(),
    direction: Joi.string(),
    subject: Joi.string().allow(""),
    outcome: Joi.string().allow(""),
    nextFollowUpAt: Joi.date().allow(null, ""),
  }).required(),
});

module.exports = crudRoutes({
  permissions: { view: "leads.view", create: "leads.create", update: "leads.update", delete: "leads.delete" },
  controller,
  createSchema,
  updateSchema,
  extra(router) {
    router.get("/stats", requirePermission("leads.view"), catchAsync(async (req, res) => {
      const data = await service.stats(req.query, req.user);
      return success(res, { message: "Lead stats fetched", data });
    }));
    router.get("/assignees", requirePermission("leads.view"), catchAsync(async (req, res) => {
      const items = await service.listAssignees();
      return success(res, { message: "Assignees fetched", data: { items } });
    }));
    router.post("/:id/status", requirePermission("leads.update"), validate(statusSchema), catchAsync(async (req, res) => {
      const lead = await service.setStatus(req.params.id, req.body, req.user, req);
      return success(res, { message: "Lead status updated", data: { lead } });
    }));
    router.post("/:id/assign", requirePermission("leads.update"), validate(assignSchema), catchAsync(async (req, res) => {
      const lead = await service.assign(req.params.id, req.body, req.user, req);
      return success(res, { message: "Lead assigned", data: { lead } });
    }));
    router.post("/:id/convert", requirePermission("leads.update"), validate(convertSchema), catchAsync(async (req, res) => {
      const data = await service.convert(req.params.id, req.body || {}, req.user, req);
      return success(res, { message: data.created ? "Lead converted to customer" : "Lead linked to existing customer", data });
    }));
    router.get("/:id/communications", requirePermission("leads.view"), validate(idParamSchema()), catchAsync(async (req, res) => {
      const lead = await service.getById(req.params.id);
      return success(res, { message: "Communications fetched", data: { items: lead.communications || [] } });
    }));
    router.post("/:id/communications", requirePermission("leads.update"), validate(activitySchema), catchAsync(async (req, res) => {
      const item = await service.addActivity(req.params.id, req.body, req.user, req);
      return success(res, { message: "Activity added", data: { communication: item }, status: 201 });
    }));
  },
});
