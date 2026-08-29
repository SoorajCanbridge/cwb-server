const LeadCategory = require("../models/LeadCategory");

const DEFAULTS = [
  { name: "Family", slug: "family", color: "primary", sortOrder: 1 },
  { name: "Corporate", slug: "corporate", color: "default", sortOrder: 2 },
  { name: "School/College", slug: "school-college", color: "warning", sortOrder: 3 },
  { name: "Honeymoon", slug: "honeymoon", color: "danger", sortOrder: 4 },
  { name: "Friends group", slug: "friends-group", color: "success", sortOrder: 5 },
  { name: "Custom package", slug: "custom-package", color: "primary", sortOrder: 6 },
  { name: "Walk-in", slug: "walk-in", color: "default", sortOrder: 7 },
  { name: "Repeat", slug: "repeat", color: "success", sortOrder: 8 },
];

async function seedLeadCategories() {
  const saved = [];
  for (const category of DEFAULTS) {
    const doc = await LeadCategory.findOneAndUpdate(
      { slug: category.slug },
      { $set: { ...category, deletedAt: null, isActive: true } },
      { upsert: true, new: true }
    );
    saved.push(doc);
  }
  return saved;
}

module.exports = { seedLeadCategories };
