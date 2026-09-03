const Lead = require("../../models/Lead");
const Customer = require("../../models/Customer");
const Booking = require("../../models/Booking");
const Trip = require("../../models/Trip");
const Expense = require("../../models/Expense");
const Ticket = require("../../models/Ticket");
const Invoice = require("../../models/Invoice");
const Refund = require("../../models/Refund");
const PayrollPeriod = require("../../models/PayrollPeriod");
const PayrollLine = require("../../models/PayrollLine");
const PayrollAdjustment = require("../../models/PayrollAdjustment");
const Rating = require("../../models/Rating");
const { notDeleted } = require("../../utils/crudFactory");

function startOfDay(date = new Date()) {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  return value;
}

function endOfDay(date = new Date()) {
  const value = new Date(date);
  value.setHours(23, 59, 59, 999);
  return value;
}

async function dashboard() {
  const todayStart = startOfDay();
  const todayEnd = endOfDay();
  const monthStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);

  const [
    newLeads,
    customers,
    bookings,
    confirmedBookings,
    todaysTrips,
    upcomingTrips,
    activeTrips,
    completedTrips,
    cancelledTrips,
    outstanding,
    expenses,
    openTickets,
    emergencies,
  ] = await Promise.all([
    Lead.countDocuments(notDeleted({ createdAt: { $gte: monthStart } })),
    Customer.countDocuments(notDeleted()),
    Booking.countDocuments(notDeleted()),
    Booking.countDocuments(notDeleted({ status: { $in: ["confirmed", "partially_paid", "fully_paid", "completed"] } })),
    Trip.countDocuments(notDeleted({ startAt: { $lte: todayEnd }, endAt: { $gte: todayStart }, status: { $ne: "cancelled" } })),
    Trip.countDocuments(notDeleted({ startAt: { $gt: todayEnd }, status: { $nin: ["cancelled", "completed"] } })),
    Trip.countDocuments(notDeleted({ status: { $in: ["started", "in_progress", "ready", "emergency"] } })),
    Trip.countDocuments(notDeleted({ status: "completed" })),
    Trip.countDocuments(notDeleted({ status: "cancelled" })),
    Booking.aggregate([
      { $match: { deletedAt: null, status: { $nin: ["cancelled", "refunded"] } } },
      { $group: { _id: null, balance: { $sum: "$balancePaise" }, revenue: { $sum: "$paidPaise" } } },
    ]),
    Expense.aggregate([
      { $match: { deletedAt: null, status: "approved" } },
      { $group: { _id: null, total: { $sum: "$amountPaise" } } },
    ]),
    Ticket.countDocuments({ status: { $nin: ["resolved", "closed"] } }),
    Ticket.countDocuments({ kind: "emergency", status: { $nin: ["resolved", "closed"] } }),
  ]);

  const money = outstanding[0] || { balance: 0, revenue: 0 };
  const expenseTotal = expenses[0]?.total || 0;
  const conversionRate = newLeads ? Math.round((confirmedBookings / Math.max(newLeads, 1)) * 1000) / 10 : 0;

  const sixMonthsAgo = new Date(todayStart.getFullYear(), todayStart.getMonth() - 5, 1);
  const [funnelRows, revenueRows, expenseRows, todayTripDocs, pendingRows, receivableRows] = await Promise.all([
    Lead.aggregate([{ $match: { deletedAt: null, createdAt: { $gte: sixMonthsAgo } } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    Booking.aggregate([
      { $match: { deletedAt: null } },
      { $unwind: "$payments" },
      { $match: { "payments.status": "succeeded", "payments.paidAt": { $gte: sixMonthsAgo } } },
      { $group: { _id: { y: { $year: "$payments.paidAt" }, m: { $month: "$payments.paidAt" } }, total: { $sum: "$payments.amountPaise" } } },
    ]),
    Expense.aggregate([
      { $match: { deletedAt: null, status: { $in: ["approved", "submitted", "reviewed"] }, date: { $gte: sixMonthsAgo } } },
      { $group: { _id: { y: { $year: "$date" }, m: { $month: "$date" } }, total: { $sum: "$amountPaise" } } },
    ]),
    Trip.find(notDeleted({ startAt: { $lte: todayEnd }, endAt: { $gte: todayStart }, status: { $ne: "cancelled" } }))
      .populate(["captainId", "vehicleId"])
      .sort({ startAt: 1 })
      .limit(12)
      .lean(),
    Booking.aggregate([
      { $match: { deletedAt: null } },
      { $unwind: "$payments" },
      { $match: { "payments.status": "pending" } },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$payments.amountPaise" } } },
    ]),
    Booking.aggregate([
      { $match: { deletedAt: null, balancePaise: { $gt: 0 }, status: { $nin: ["cancelled", "refunded", "enquiry"] } } },
      { $lookup: { from: "trips", localField: "tripId", foreignField: "_id", as: "trip" } },
      { $unwind: { path: "$trip", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: {
            $switch: {
              branches: [
                { case: { $lt: ["$trip.startAt", todayStart] }, then: "overdue" },
                { case: { $lt: ["$trip.startAt", new Date(todayStart.getTime() + 7 * 86400000)] }, then: "due_this_week" },
              ],
              default: "later",
            },
          },
          count: { $sum: 1 },
          total: { $sum: "$balancePaise" },
        },
      },
    ]),
  ]);

  const funnelOrder = ["new", "contacted", "qualified", "quotation", "negotiation", "booked", "lost"];
  const funnel = funnelOrder.map((status) => ({ status, count: funnelRows.find((row) => row._id === status)?.count || 0 }));
  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    const date = new Date(todayStart.getFullYear(), todayStart.getMonth() - i, 1);
    const key = { y: date.getFullYear(), m: date.getMonth() + 1 };
    const find = (rows) => rows.find((row) => row._id.y === key.y && row._id.m === key.m)?.total || 0;
    months.push({ month: date.toLocaleString("en-IN", { month: "short", year: "2-digit" }), revenuePaise: find(revenueRows), expensesPaise: find(expenseRows) });
  }
  const receivables = { overdue: { count: 0, totalPaise: 0 }, due_this_week: { count: 0, totalPaise: 0 }, later: { count: 0, totalPaise: 0 } };
  receivableRows.forEach((row) => {
    receivables[row._id] = { count: row.count, totalPaise: row.total };
  });

  return {
    sales: { newLeads, quotations: await Lead.countDocuments(notDeleted({ status: "quotation" })), confirmedBookings, conversionRate },
    operations: { todaysTrips, upcomingTrips, activeTrips, completedTrips, cancelledTrips },
    finance: {
      totalRevenuePaise: money.revenue,
      outstandingPaise: money.balance,
      expensesPaise: expenseTotal,
      profitPaise: money.revenue - expenseTotal,
    },
    support: { openTickets, emergencies },
    customers,
    bookings,
    charts: { funnel, months },
    todayTrips: todayTripDocs.map((trip) => ({
      id: String(trip._id),
      code: trip.code,
      name: trip.name,
      status: trip.status,
      startAt: trip.startAt,
      reportingTime: trip.reportingTime || "",
      bookedSlots: trip.bookedSlots || 0,
      capacity: trip.capacity || 0,
      captain: trip.captainId ? { id: String(trip.captainId._id), name: trip.captainId.name } : null,
      vehicle: trip.vehicleId ? { id: String(trip.vehicleId._id), number: trip.vehicleId.number || trip.vehicleId.registrationNumber || "" } : null,
      lastLocationAt: trip.lastLocation?.at || null,
    })),
    pendingVerifications: { count: pendingRows[0]?.count || 0, totalPaise: pendingRows[0]?.total || 0 },
    receivables,
  };
}

async function bookingsReport(query = {}) {
  const filter = notDeleted();
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(query.from);
    if (query.to) filter.createdAt.$lte = new Date(query.to);
  }
  const items = await Booking.find(filter).populate(["customerId", "tripId", "salespersonId"]).sort({ createdAt: -1 }).limit(200).lean();
  const totals = items.reduce(
    (acc, item) => {
      acc.totalPaise += item.totalPaise || 0;
      acc.paidPaise += item.paidPaise || 0;
      acc.balancePaise += item.balancePaise || 0;
      return acc;
    },
    { totalPaise: 0, paidPaise: 0, balancePaise: 0 }
  );
  return { items: items.map((item) => ({ id: String(item._id), code: item.code, status: item.status, customer: item.customerId?.name, trip: item.tripId?.name, salesperson: item.salespersonId?.name, totalPaise: item.totalPaise, paidPaise: item.paidPaise, balancePaise: item.balancePaise, createdAt: item.createdAt })), totals };
}

async function tripsReport(query = {}) {
  const filter = notDeleted();
  if (query.status) filter.status = query.status;
  const items = await Trip.find(filter).populate(["destinationId", "captainId"]).sort({ startAt: 1 }).limit(200).lean();
  return {
    items: items.map((item) => ({
      id: String(item._id),
      code: item.code,
      name: item.name,
      status: item.status,
      startAt: item.startAt,
      capacity: item.capacity,
      bookedSlots: item.bookedSlots,
      reservedSlots: item.reservedSlots,
      availableSlots: Math.max(0, item.capacity - item.bookedSlots - item.reservedSlots - item.blockedSlots),
      captain: item.captainId?.name || "",
      destination: item.destinationId?.name || "",
    })),
  };
}

async function financeReport() {
  const [payments, expenses, invoices] = await Promise.all([
    Booking.aggregate([
      { $match: { deletedAt: null } },
      { $group: { _id: "$status", revenue: { $sum: "$paidPaise" }, outstanding: { $sum: "$balancePaise" }, count: { $sum: 1 } } },
    ]),
    Expense.aggregate([
      { $match: { deletedAt: null } },
      { $group: { _id: "$status", total: { $sum: "$amountPaise" }, count: { $sum: 1 } } },
    ]),
    Invoice.aggregate([{ $group: { _id: "$status", total: { $sum: "$totalPaise" }, count: { $sum: 1 } } }]),
  ]);
  return { payments, expenses, invoices };
}

function agingBucket(createdAt, now = new Date()) {
  const days = Math.floor((now - new Date(createdAt)) / 86400000);
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  return "61+";
}

async function receivablesReport() {
  const bookings = await Booking.find(
    notDeleted({ status: { $nin: ["cancelled", "refunded"] }, balancePaise: { $gt: 0 } })
  )
    .populate("customerId")
    .lean();
  const byCustomer = {};
  const aging = { "0-30": 0, "31-60": 0, "61+": 0 };
  let totalPaise = 0;
  bookings.forEach((booking) => {
    const customerId = String(booking.customerId?._id || booking.customerId);
    if (!byCustomer[customerId]) {
      byCustomer[customerId] = {
        customerId,
        customer: booking.customerId?.name || "",
        code: booking.customerId?.code || "",
        balancePaise: 0,
        bookings: 0,
      };
    }
    byCustomer[customerId].balancePaise += booking.balancePaise || 0;
    byCustomer[customerId].bookings += 1;
    const bucket = agingBucket(booking.createdAt);
    aging[bucket] += booking.balancePaise || 0;
    totalPaise += booking.balancePaise || 0;
  });
  return { items: Object.values(byCustomer), aging, totalPaise };
}

async function payablesReport() {
  const [expenses, unlockedPeriods] = await Promise.all([
    Expense.find(notDeleted({ status: "approved", payableStatus: { $ne: "paid" } }))
      .populate("tripId")
      .lean(),
    PayrollPeriod.find({ status: { $in: ["draft", "approved"] } }).lean(),
  ]);
  const expenseItems = expenses.map((item) => ({
    id: String(item._id),
    kind: "expense",
    code: item.code,
    description: item.description || item.category,
    amountPaise: item.amountPaise,
    date: item.date,
  }));
  const expenseTotal = expenses.reduce((sum, item) => sum + (item.amountPaise || 0), 0);

  const payrollItems = [];
  let payrollTotal = 0;
  for (const period of unlockedPeriods) {
    const [lines, adjustments] = await Promise.all([
      PayrollLine.find({ periodId: period._id }).lean(),
      PayrollAdjustment.find({ periodId: period._id }).lean(),
    ]);
    const extra = {};
    adjustments.forEach((row) => {
      extra[String(row.employeeId)] = (extra[String(row.employeeId)] || 0) + row.amountPaise;
    });
    const net = lines.reduce((sum, line) => sum + (line.netPaise || 0) + (extra[String(line.employeeId)] || 0), 0);
    payrollItems.push({
      id: String(period._id),
      kind: "payroll",
      code: period.code,
      description: `Payroll ${period.year}-${String(period.month).padStart(2, "0")}`,
      amountPaise: net,
      date: period.endAt,
    });
    payrollTotal += net;
  }

  return {
    expenses: expenseItems,
    payroll: payrollItems,
    items: [...expenseItems, ...payrollItems],
    totalPaise: expenseTotal + payrollTotal,
  };
}

async function profitabilityReport() {
  const trips = await Trip.find(notDeleted()).sort({ startAt: -1 }).limit(200).lean();
  const items = [];
  for (const trip of trips) {
    const [bookings, expenses, ratings] = await Promise.all([
      Booking.find(notDeleted({ tripId: trip._id, status: { $nin: ["cancelled", "enquiry"] } })).lean(),
      Expense.find(notDeleted({ tripId: trip._id, status: "approved" })).lean(),
      Rating.find({ tripId: trip._id }).lean(),
    ]);
    const revenuePaise = bookings
      .filter((booking) => booking.status !== "refunded")
      .reduce((sum, booking) => sum + (booking.paidPaise || 0), 0);
    const refundPaise = bookings.reduce((sum, booking) => sum + (booking.refundedPaise || 0), 0);
    const expensePaise = expenses.reduce((sum, item) => sum + (item.amountPaise || 0), 0);
    const stars = ratings.length ? ratings.reduce((sum, row) => sum + row.stars, 0) / ratings.length : null;
    items.push({
      id: String(trip._id),
      code: trip.code,
      name: trip.name,
      status: trip.status,
      startAt: trip.startAt,
      revenuePaise,
      expensePaise,
      refundPaise,
      profitPaise: revenuePaise - expensePaise,
      averageStars: stars,
      ratings: ratings.length,
    });
  }
  const totals = items.reduce(
    (acc, item) => {
      acc.revenuePaise += item.revenuePaise;
      acc.expensePaise += item.expensePaise;
      acc.refundPaise += item.refundPaise;
      acc.profitPaise += item.profitPaise;
      return acc;
    },
    { revenuePaise: 0, expensePaise: 0, refundPaise: 0, profitPaise: 0 }
  );
  return { items, totals };
}

async function payrollReport() {
  const periods = await PayrollPeriod.find().sort({ year: -1, month: -1 }).limit(24).lean();
  const items = [];
  for (const period of periods) {
    const [lines, adjustments] = await Promise.all([
      PayrollLine.find({ periodId: period._id }).lean(),
      PayrollAdjustment.find({ periodId: period._id }).lean(),
    ]);
    const extra = adjustments.reduce((sum, row) => sum + row.amountPaise, 0);
    const netPaise = lines.reduce((sum, line) => sum + (line.netPaise || 0), 0) + extra;
    items.push({
      id: String(period._id),
      code: period.code,
      year: period.year,
      month: period.month,
      status: period.status,
      employees: lines.length,
      netPaise,
      lockedAt: period.lockedAt,
    });
  }
  return { items, totalPaise: items.reduce((sum, item) => sum + item.netPaise, 0) };
}

module.exports = {
  dashboard,
  bookingsReport,
  tripsReport,
  financeReport,
  receivablesReport,
  payablesReport,
  profitabilityReport,
  payrollReport,
};
