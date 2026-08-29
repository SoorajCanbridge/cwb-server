const Joi = require("joi");
const { createController, crudRoutes, objectId, idParamSchema } = require("../../utils/moduleHttp");
const { success } = require("../../utils/ApiResponse");
const catchAsync = require("../../utils/catchAsync");
const validate = require("../../middleware/validate");
const { requirePermission } = require("../../middleware/requirePermission");
const service = require("./customer.service");

const objectIdOrEmpty = objectId.allow("", null);

const customerFields = {
  name: Joi.string().trim().min(2),
  phone: Joi.string().trim(),
  altPhone: Joi.string().allow(""),
  whatsappPhone: Joi.string().allow(""),
  email: Joi.string().email().allow(""),
  location: Joi.string().allow(""),
  address: Joi.string().allow(""),
  city: Joi.string().allow(""),
  state: Joi.string().allow(""),
  pincode: Joi.string().allow(""),
  gstin: Joi.string().allow(""),
  dateOfBirth: Joi.date().allow(null, ""),
  gender: Joi.string().valid("male", "female", "other", "unspecified"),
  tags: Joi.array().items(Joi.string()),
  preferences: Joi.string().allow(""),
  emergencyName: Joi.string().allow(""),
  emergencyPhone: Joi.string().allow(""),
  notes: Joi.string().allow(""),
  source: Joi.string().allow(""),
  status: Joi.string().valid("active", "inactive", "blocked"),
  ownerId: objectIdOrEmpty,
  branchId: objectIdOrEmpty,
  force: Joi.boolean(),
};

const createSchema = Joi.object({
  body: Joi.object({ ...customerFields, name: customerFields.name.required(), phone: customerFields.phone.required() }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object(customerFields).required(),
});

const controller = createController(service, {
  list: "Customers fetched",
  get: "Customer fetched",
  create: "Customer created",
  update: "Customer updated",
  remove: "Customer deleted",
  key: "customer",
});

const opportunitySchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    categoryId: objectIdOrEmpty,
    destinationId: objectIdOrEmpty,
    packageId: objectIdOrEmpty,
    preferredTripId: objectIdOrEmpty,
    destination: Joi.string().allow(""),
    travelDate: Joi.date().allow(null, ""),
    peopleCount: Joi.number().integer().min(1),
    budgetPaise: Joi.number().integer().min(0),
    notes: Joi.string().allow(""),
  }).required(),
});

const contactSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    phone: Joi.string().allow(""),
    email: Joi.string().email().allow(""),
    relation: Joi.string().allow(""),
    isPrimary: Joi.boolean(),
  }).required(),
});

const contactUpdateSchema = Joi.object({
  params: Joi.object({ id: objectId.required(), contactId: objectId.required() }).required(),
  body: Joi.object({
    name: Joi.string().trim().min(2),
    phone: Joi.string().allow(""),
    email: Joi.string().email().allow(""),
    relation: Joi.string().allow(""),
    isPrimary: Joi.boolean(),
  }).required(),
});

const mergeSchema = Joi.object({
  body: Joi.object({
    sourceId: objectId.required(),
    targetId: objectId.required(),
  }).required(),
});

const noteSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object({
    body: Joi.string().required(),
    channel: Joi.string(),
    type: Joi.string(),
    direction: Joi.string(),
    subject: Joi.string().allow(""),
  }).required(),
});

module.exports = crudRoutes({
  permissions: { view: "customers.view", create: "customers.create", update: "customers.update", delete: "customers.delete" },
  controller,
  createSchema,
  updateSchema,
  extra(router) {
    router.post("/merge", requirePermission("customers.update"), validate(mergeSchema), catchAsync(async (req, res) => {
      const customer = await service.merge(req.body, req.user, req);
      return success(res, { message: "Customers merged", data: { customer } });
    }));
    router.post("/:id/opportunities", requirePermission("leads.create"), validate(opportunitySchema), catchAsync(async (req, res) => {
      const data = await service.createOpportunity(req.params.id, req.body, req.user, req);
      return success(res, { message: "Opportunity created", data, status: 201 });
    }));
    router.get("/:id/contacts", requirePermission("customers.view"), validate(idParamSchema()), catchAsync(async (req, res) => {
      const data = await service.listContacts(req.params.id);
      return success(res, { message: "Contacts fetched", data });
    }));
    router.post("/:id/contacts", requirePermission("customers.update"), validate(contactSchema), catchAsync(async (req, res) => {
      const contact = await service.addContact(req.params.id, req.body, req.user, req);
      return success(res, { message: "Contact added", data: { contact }, status: 201 });
    }));
    router.patch("/:id/contacts/:contactId", requirePermission("customers.update"), validate(contactUpdateSchema), catchAsync(async (req, res) => {
      const contact = await service.updateContact(req.params.id, req.params.contactId, req.body, req.user, req);
      return success(res, { message: "Contact updated", data: { contact } });
    }));
    router.delete("/:id/contacts/:contactId", requirePermission("customers.update"), catchAsync(async (req, res) => {
      const data = await service.removeContact(req.params.id, req.params.contactId, req.user, req);
      return success(res, { message: "Contact removed", data });
    }));
    router.post("/:id/communications", requirePermission("customers.update"), validate(noteSchema), catchAsync(async (req, res) => {
      const item = await service.addNote(req.params.id, req.body, req.user);
      return success(res, { message: "Note added", data: { communication: item }, status: 201 });
    }));
  },
});
