const Branch = require("../../models/Branch");
const { createCrudService } = require("../../utils/crudFactory");
const { serializeBranch } = require("../../utils/erpSerializers");

module.exports = createCrudService({
  Model: Branch,
  resourceName: "Branch",
  moduleName: "branches",
  serialize: serializeBranch,
  searchFields: ["name", "city", "code"],
  sortFields: ["createdAt", "name", "city"],
});
