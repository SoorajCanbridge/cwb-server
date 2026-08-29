const Vehicle = require("../../models/Vehicle");
const { createCrudService } = require("../../utils/crudFactory");
const { serializeVehicle } = require("../../utils/erpSerializers");

module.exports = createCrudService({
  Model: Vehicle,
  resourceName: "Vehicle",
  moduleName: "vehicles",
  serialize: serializeVehicle,
  searchFields: ["code", "number", "type"],
  sortFields: ["createdAt", "number", "status"],
  codePrefix: "CWB-VEH",
  beforeCreate: async (data) => ({
    number: String(data.number || "").toUpperCase().trim(),
  }),
});
