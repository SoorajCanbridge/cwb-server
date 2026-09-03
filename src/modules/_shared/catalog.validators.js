const Joi = require("joi");
const { objectId } = require("../../utils/moduleHttp");

const listQuery = {
  search: Joi.string().allow(""),
  status: Joi.string().allow(""),
  sort: Joi.string().allow(""),
  page: Joi.number(),
  limit: Joi.number(),
};

const branchCreate = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).max(120).required(),
    code: Joi.string().allow(""),
    city: Joi.string().allow(""),
    address: Joi.string().allow(""),
    phone: Joi.string().allow(""),
    status: Joi.string().valid("active", "inactive"),
  }).required(),
});

const branchUpdate = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: branchCreate.extract("body").fork(["name"], (schema) => schema.optional()),
});

const leadCreate = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    phone: Joi.string().trim().required(),
    email: Joi.string().email().allow(""),
    location: Joi.string().allow(""),
    travelRequirement: Joi.string().allow(""),
    destination: Joi.string().allow(""),
    travelDate: Joi.date().allow(null),
    peopleCount: Joi.number().integer().min(1),
    budgetPaise: Joi.number().integer().min(0),
    source: Joi.string(),
    status: Joi.string(),
    assignedTo: objectId.allow(null, ""),
    notes: Joi.string().allow(""),
    branchId: objectId.allow(null, ""),
  }).required(),
});

const leadUpdate = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: leadCreate.extract("body").fork(["name", "phone"], (schema) => schema.optional()),
});

const customerCreate = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    phone: Joi.string().trim().required(),
    email: Joi.string().email().allow(""),
    location: Joi.string().allow(""),
    gstin: Joi.string().allow(""),
    notes: Joi.string().allow(""),
    source: Joi.string().allow(""),
    branchId: objectId.allow(null, ""),
  }).required(),
});

const customerUpdate = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: customerCreate.extract("body").fork(["name", "phone"], (schema) => schema.optional()),
});

const destinationCreate = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    slug: Joi.string().allow(""),
    kind: Joi.string(),
    region: Joi.string().allow(""),
    city: Joi.string().allow(""),
    state: Joi.string().allow(""),
    country: Joi.string().allow(""),
    address: Joi.string().allow(""),
    description: Joi.string().allow(""),
    lat: Joi.number().allow(null),
    lng: Joi.number().allow(null),
    radiusMeters: Joi.number().min(10),
    typicalArrivalTime: Joi.string().allow(""),
    typicalDepartureTime: Joi.string().allow(""),
    typicalDurationMinutes: Joi.number().allow(null),
    phone: Joi.string().allow(""),
    status: Joi.string().valid("draft", "published", "archived"),
  }).required(),
});

const destinationUpdate = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: destinationCreate.extract("body").fork(["name"], (schema) => schema.optional()),
});

const packageCreate = Joi.object({
  body: Joi.object({
    name: Joi.string().trim().min(2).required(),
    destinationId: objectId.allow(null, ""),
    description: Joi.string().allow(""),
    durationDays: Joi.number().integer().min(1),
    basePricePaise: Joi.number().integer().min(0),
    inclusions: Joi.array().items(Joi.string()),
    exclusions: Joi.array().items(Joi.string()),
    status: Joi.string().valid("draft", "published", "archived"),
  }).required(),
});

const packageUpdate = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: packageCreate.extract("body").fork(["name"], (schema) => schema.optional()),
});

module.exports = {
  listQuery,
  branchCreate,
  branchUpdate,
  leadCreate,
  leadUpdate,
  customerCreate,
  customerUpdate,
  destinationCreate,
  destinationUpdate,
  packageCreate,
  packageUpdate,
};
