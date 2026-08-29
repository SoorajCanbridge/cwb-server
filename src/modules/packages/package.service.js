const Package = require("../../models/Package");
const { createCrudService } = require("../../utils/crudFactory");
const { serializePackage } = require("../../utils/erpSerializers");

module.exports = createCrudService({
  Model: Package,
  resourceName: "Package",
  moduleName: "packages",
  serialize: serializePackage,
  searchFields: ["name", "code", "description"],
  sortFields: ["createdAt", "name"],
  populate: ["destinationId"],
  codePrefix: "CWB-PKG",
});
