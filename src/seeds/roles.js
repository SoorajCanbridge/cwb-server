const Role = require("../models/Role");

function names(permissions, list) {
  const set = new Set(list);
  return permissions.filter((permission) => set.has(permission.name)).map((permission) => permission._id);
}

async function seedRoles(permissions) {
  const allIds = permissions.map((permission) => permission._id);

  const operations = names(permissions, [
    "trips.view",
    "trips.create",
    "trips.update",
    "trips.delete",
    "trips.assign",
    "destinations.view",
    "packages.view",
    "bookings.view",
    "customers.view",
    "expenses.view",
    "expenses.create",
    "expenses.update",
    "expenses.approve",
    "tickets.view",
    "tickets.create",
    "tickets.update",
    "reports.view",
    "vehicles.view",
    "vehicles.create",
    "vehicles.update",
    "employees.view",
    "live.view",
    "trips.override_prep",
    "trips.settle",
    "quotations.view",
  ]);

  const booking = names(permissions, [
    "quotations.view",
    "quotations.create",
    "quotations.update",
    "quotations.delete",
    "payments.verify",
    "live.view",
    "leads.view",
    "leads.create",
    "leads.update",
    "leads.delete",
    "customers.view",
    "customers.create",
    "customers.update",
    "customers.delete",
    "destinations.view",
    "packages.view",
    "trips.view",
    "bookings.view",
    "bookings.create",
    "bookings.update",
    "bookings.cancel",
    "payments.view",
    "payments.create",
    "invoices.view",
    "invoices.create",
    "reports.view",
    "refunds.view",
    "refunds.create",
    "ratings.view",
    "ratings.create",
  ]);

  const finance = names(permissions, [
    "customers.view",
    "bookings.view",
    "quotations.view",
    "payments.view",
    "payments.create",
    "payments.override",
    "payments.verify",
    "trips.settle",
    "invoices.view",
    "invoices.create",
    "invoices.cancel",
    "expenses.view",
    "expenses.create",
    "expenses.update",
    "expenses.approve",
    "reports.view",
    "refunds.view",
    "refunds.create",
    "refunds.approve",
    "refunds.process",
  ]);

  const hr = names(permissions, [
    "users.view",
    "users.create",
    "users.update",
    "reports.view",
    "employees.view",
    "employees.create",
    "employees.update",
    "attendance.view",
    "attendance.update",
    "payroll.view",
    "payroll.create",
    "payroll.lock",
    "payroll.adjust",
  ]);

  const captain = names(permissions, ["captain.trips", "expenses.create", "tickets.create"]);
  const driver = names(permissions, ["captain.trips", "expenses.create", "tickets.create"]);

  const roles = [
    {
      name: "Super Admin",
      slug: "super-admin",
      description: "Full access, bypasses permission checks",
      permissionIds: allIds,
      isSystem: true,
      isSuperAdmin: true,
    },
    {
      name: "Admin",
      slug: "admin",
      description: "Office administrator with full operational access",
      permissionIds: allIds,
      isSystem: true,
      isSuperAdmin: false,
    },
    {
      name: "Operations",
      slug: "operations",
      description: "Manages trips, assignments, passengers, and field issues",
      permissionIds: operations,
      isSystem: true,
      isSuperAdmin: false,
    },
    {
      name: "Booking",
      slug: "booking",
      description: "Manages leads, customers, bookings, and collections",
      permissionIds: booking,
      isSystem: true,
      isSuperAdmin: false,
    },
    {
      name: "Finance",
      slug: "finance",
      description: "Manages invoices, payments, expenses, and financial reports",
      permissionIds: finance,
      isSystem: true,
      isSuperAdmin: false,
    },
    {
      name: "HR",
      slug: "hr",
      description: "Manages employees and office users",
      permissionIds: hr,
      isSystem: true,
      isSuperAdmin: false,
    },
    {
      name: "Captain",
      slug: "captain",
      description: "Field captain / guide mobile access",
      permissionIds: captain,
      isSystem: true,
      isSuperAdmin: false,
    },
    {
      name: "Driver",
      slug: "driver",
      description: "Driver access on the captain app",
      permissionIds: driver,
      isSystem: true,
      isSuperAdmin: false,
    },
    {
      name: "Member",
      slug: "member",
      description: "Legacy role with no operational permissions",
      permissionIds: [],
      isSystem: true,
      isSuperAdmin: false,
    },
  ];

  const saved = [];
  for (const role of roles) {
    const doc = await Role.findOneAndUpdate(
      { slug: role.slug },
      { $set: { ...role, deletedAt: null } },
      { upsert: true, new: true }
    );
    saved.push(doc);
  }
  return saved;
}

module.exports = { seedRoles };
