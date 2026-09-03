const Joi = require("joi");
const { createController, crudRoutes, objectId } = require("../../utils/moduleHttp");
const { DESTINATION_KINDS } = require("../../constants/destinations");
const service = require("./destination.service");

const contact = Joi.object({
  name: Joi.string().allow(""),
  role: Joi.string().allow(""),
  phone: Joi.string().allow(""),
  email: Joi.string().allow(""),
  notes: Joi.string().allow(""),
});

const destinationBody = {
  name: Joi.string().trim().min(2),
  slug: Joi.string().allow(""),
  kind: Joi.string().valid(...DESTINATION_KINDS),
  region: Joi.string().allow(""),
  city: Joi.string().allow(""),
  state: Joi.string().allow(""),
  country: Joi.string().allow(""),
  address: Joi.string().allow(""),
  description: Joi.string().allow(""),
  highlights: Joi.array().items(Joi.string()),
  lat: Joi.number().allow(null),
  lng: Joi.number().allow(null),
  radiusMeters: Joi.number().min(10),
  mapUrl: Joi.string().allow(""),
  typicalArrivalTime: Joi.string().allow(""),
  typicalDepartureTime: Joi.string().allow(""),
  typicalDurationMinutes: Joi.number().integer().min(0).allow(null),
  openingHours: Joi.string().allow(""),
  bestTimeToVisit: Joi.string().allow(""),
  closedDays: Joi.string().allow(""),
  phone: Joi.string().allow(""),
  email: Joi.string().allow(""),
  website: Joi.string().allow(""),
  emergencyPhone: Joi.string().allow(""),
  contacts: Joi.array().items(contact),
  amenities: Joi.array().items(Joi.string()),
  entryFeePaise: Joi.number().integer().min(0),
  costNotes: Joi.string().allow(""),
  parkingNotes: Joi.string().allow(""),
  instructions: Joi.string().allow(""),
  stay: Joi.object({
    propertyType: Joi.string().allow(""),
    checkInTime: Joi.string().allow(""),
    checkOutTime: Joi.string().allow(""),
    roomType: Joi.string().allow(""),
    mealPlan: Joi.string().allow(""),
  }),
  food: Joi.object({
    cuisine: Joi.string().allow(""),
    mealType: Joi.string().allow(""),
    vegFriendly: Joi.boolean(),
  }),
  activity: Joi.object({
    difficulty: Joi.string().allow(""),
    durationMinutes: Joi.number().integer().min(0).allow(null),
    minAge: Joi.number().integer().min(0).allow(null),
    gearRequired: Joi.string().allow(""),
  }),
  status: Joi.string().valid("draft", "published", "archived"),
};

const createSchema = Joi.object({
  body: Joi.object({ ...destinationBody, name: destinationBody.name.required() }).required(),
});

const updateSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }).required(),
  body: Joi.object(destinationBody).required(),
});

module.exports = crudRoutes({
  permissions: {
    view: "destinations.view",
    create: "destinations.create",
    update: "destinations.update",
    delete: "destinations.delete",
  },
  controller: createController(service, {
    list: "Destinations fetched",
    get: "Destination fetched",
    create: "Destination created",
    update: "Destination updated",
    remove: "Destination deleted",
    key: "destination",
  }),
  createSchema,
  updateSchema,
});
