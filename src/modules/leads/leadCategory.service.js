const LeadCategory = require("../../models/LeadCategory");
const { serializeLeadCategory } = require("../../utils/erpSerializers");
const { notDeleted } = require("../../utils/crudFactory");
const auditService = require("../audit/audit.service");
const ApiError = require("../../utils/ApiError");
const { seedLeadCategories } = require("../../seeds/leadCategories");

function slugify(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function list(query = {}) {
  if ((await LeadCategory.countDocuments({ deletedAt: null })) === 0) {
    await seedLeadCategories();
  }
  const filter = notDeleted();
  if (query.active === "1") filter.isActive = true;
  const items = await LeadCategory.find(filter).sort({ sortOrder: 1, name: 1 }).lean();
  return { items: items.map(serializeLeadCategory) };
}

async function create(payload, actor, req) {
  const slug = payload.slug || slugify(payload.name);
  const existing = await LeadCategory.findOne({ slug });
  if (existing && !existing.deletedAt) throw ApiError.conflict("Category slug already exists");
  const category = existing
    ? Object.assign(existing, { ...payload, slug, deletedAt: null, isActive: true })
    : await LeadCategory.create({
        name: payload.name,
        slug,
        color: payload.color || "default",
        sortOrder: payload.sortOrder || 0,
        isActive: payload.isActive !== false,
      });
  if (existing) await category.save();
  await auditService.log({ actor, action: "create", module: "leads", resourceType: "LeadCategory", resourceId: category._id, req });
  return serializeLeadCategory(category.toObject ? category.toObject() : category);
}

async function update(id, payload, actor, req) {
  const category = await LeadCategory.findOne(notDeleted({ _id: id }));
  if (!category) throw ApiError.notFound("Category not found");
  if (payload.name) category.name = payload.name;
  if (payload.slug) category.slug = slugify(payload.slug);
  if (payload.color) category.color = payload.color;
  if (payload.sortOrder !== undefined) category.sortOrder = payload.sortOrder;
  if (payload.isActive !== undefined) category.isActive = payload.isActive;
  await category.save();
  await auditService.log({ actor, action: "update", module: "leads", resourceType: "LeadCategory", resourceId: category._id, req, metadata: payload });
  return serializeLeadCategory(category.toObject());
}

module.exports = { list, create, update };
