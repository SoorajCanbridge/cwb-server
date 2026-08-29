const ApiError = require("./ApiError");
const { parsePagination, paginationMeta, parseSort } = require("./pagination");
const { nextCode } = require("./codes");
const auditService = require("../modules/audit/audit.service");

function notDeleted(extra = {}) {
  return { deletedAt: null, ...extra };
}

function createCrudService({
  Model,
  resourceName,
  moduleName,
  serialize,
  searchFields = ["name"],
  sortFields = ["createdAt", "name"],
  populate = [],
  codePrefix,
  beforeCreate,
}) {
  async function list(query) {
    const { page, limit, skip } = parsePagination(query);
    const sort = parseSort(query.sort, sortFields);
    const filter = notDeleted();
    if (query.status) filter.status = query.status;
    if (query.search && searchFields.length) {
      filter.$or = searchFields.map((field) => ({ [field]: { $regex: query.search, $options: "i" } }));
    }
    if (query.assignedTo) filter.assignedTo = query.assignedTo;
    if (query.customerId) filter.customerId = query.customerId;
    if (query.tripId) filter.tripId = query.tripId;
    if (query.kind) filter.kind = query.kind;
    if (query.source) filter.source = query.source;

    let finder = Model.find(filter).sort(sort).skip(skip).limit(limit);
    populate.forEach((path) => {
      finder = finder.populate(path);
    });
    const [items, total] = await Promise.all([finder.lean(), Model.countDocuments(filter)]);
    return { items: items.map(serialize), pagination: paginationMeta({ page, limit, total }) };
  }

  async function getById(id) {
    let finder = Model.findOne(notDeleted({ _id: id }));
    populate.forEach((path) => {
      finder = finder.populate(path);
    });
    const doc = await finder.lean();
    if (!doc) throw ApiError.notFound(`${resourceName} not found`);
    return serialize(doc);
  }

  async function create(payload, actor, req) {
    const data = { ...payload };
    if (codePrefix && !data.code) data.code = await nextCode(codePrefix);
    if (typeof beforeCreate === "function") Object.assign(data, await beforeCreate(data, actor));
    const created = await Model.create(data);
    await auditService.log({
      actor,
      action: "create",
      module: moduleName,
      resourceType: resourceName,
      resourceId: created._id,
      req,
    });
    return getById(created._id);
  }

  async function update(id, payload, actor, req) {
    const doc = await Model.findOne(notDeleted({ _id: id }));
    if (!doc) throw ApiError.notFound(`${resourceName} not found`);
    Object.assign(doc, payload);
    await doc.save();
    await auditService.log({
      actor,
      action: "update",
      module: moduleName,
      resourceType: resourceName,
      resourceId: doc._id,
      req,
      metadata: payload,
    });
    return getById(doc._id);
  }

  async function remove(id, actor, req) {
    const doc = await Model.findOne(notDeleted({ _id: id }));
    if (!doc) throw ApiError.notFound(`${resourceName} not found`);
    doc.deletedAt = new Date();
    await doc.save();
    await auditService.log({
      actor,
      action: "delete",
      module: moduleName,
      resourceType: resourceName,
      resourceId: doc._id,
      req,
    });
    return { id: String(doc._id) };
  }

  return { list, getById, create, update, remove, notDeleted };
}

module.exports = { createCrudService, notDeleted };
