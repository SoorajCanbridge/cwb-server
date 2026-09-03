const Destination = require("../../models/Destination");
const { createCrudService } = require("../../utils/crudFactory");
const { serializeDestination } = require("../../utils/erpSerializers");

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

module.exports = createCrudService({
  Model: Destination,
  resourceName: "Destination",
  moduleName: "destinations",
  serialize: serializeDestination,
  searchFields: ["name", "region", "city", "address", "slug", "kind"],
  sortFields: ["createdAt", "name"],
  beforeCreate: async (data) => ({ slug: data.slug || `${slugify(data.name)}-${Date.now().toString(36)}` }),
});
