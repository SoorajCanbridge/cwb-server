const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const cookieParser = require("cookie-parser");
const pinoHttp = require("pino-http");
const env = require("./config/env");
const logger = require("./config/logger");
const { corsOptions } = require("./config/cors");
const requestId = require("./middleware/requestId");
const csrfProtection = require("./middleware/csrf");
const { globalLimiter } = require("./middleware/rateLimit");
const notFound = require("./middleware/notFound");
const errorHandler = require("./middleware/errorHandler");
const authRoutes = require("./modules/auth/auth.routes");
const userRoutes = require("./modules/users/user.routes");
const roleRoutes = require("./modules/roles/role.routes");
const permissionRoutes = require("./modules/permissions/permission.routes");
const notificationRoutes = require("./modules/notifications/notification.routes");
const profileRoutes = require("./modules/profile/profile.routes");
const settingsRoutes = require("./modules/settings/settings.routes");
const sessionRoutes = require("./modules/sessions/session.routes");
const auditRoutes = require("./modules/audit/audit.routes");
const branchRoutes = require("./modules/branches/branch.routes");
const leadRoutes = require("./modules/leads/lead.routes");
const customerRoutes = require("./modules/customers/customer.routes");
const destinationRoutes = require("./modules/destinations/destination.routes");
const packageRoutes = require("./modules/packages/package.routes");
const tripRoutes = require("./modules/trips/trip.routes");
const bookingRoutes = require("./modules/bookings/booking.routes");
const invoiceRoutes = require("./modules/invoices/invoice.routes");
const expenseRoutes = require("./modules/expenses/expense.routes");
const ticketRoutes = require("./modules/tickets/ticket.routes");
const reportRoutes = require("./modules/reports/report.routes");
const captainRoutes = require("./modules/captain/captain.routes");
const advanceRoutes = require("./modules/advances/advance.routes");
const leadCategoryRoutes = require("./modules/leads/leadCategory.routes");
const appointmentRoutes = require("./modules/appointments/appointment.routes");
const refundRoutes = require("./modules/refunds/refund.routes");
const vehicleRoutes = require("./modules/vehicles/vehicle.routes");
const employeeRoutes = require("./modules/employees/employee.routes");
const attendanceRoutes = require("./modules/attendance/attendance.routes");
const payrollRoutes = require("./modules/payroll/payroll.routes");
const quotationRoutes = require("./modules/quotations/quotation.routes");
const publicRoutes = require("./modules/public/public.routes");
const liveRoutes = require("./modules/live/live.routes");
const searchRoutes = require("./modules/search/search.routes");

function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.requestId,
      customLogLevel: (req, res, err) => {
        if (res.statusCode >= 500 || err) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
    })
  );
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(compression());
  app.use(cors(corsOptions()));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser(env.COOKIE_SECRET));
  app.use("/uploads", express.static(env.UPLOAD_DIR));
  app.use(globalLimiter);
  app.use(csrfProtection);

  app.get("/health", (req, res) => {
    res.json({
      success: true,
      message: "OK",
      data: { status: "ok", uptime: process.uptime() },
    });
  });

  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/users", userRoutes);
  app.use("/api/v1/roles", roleRoutes);
  app.use("/api/v1/permissions", permissionRoutes);
  app.use("/api/v1/notifications", notificationRoutes);
  app.use("/api/v1/profile", profileRoutes);
  app.use("/api/v1/settings", settingsRoutes);
  app.use("/api/v1/sessions", sessionRoutes);
  app.use("/api/v1/audit-logs", auditRoutes);
  app.use("/api/v1/branches", branchRoutes);
  app.use("/api/v1/leads", leadRoutes);
  app.use("/api/v1/lead-categories", leadCategoryRoutes);
  app.use("/api/v1/customers", customerRoutes);
  app.use("/api/v1/appointments", appointmentRoutes);
  app.use("/api/v1/destinations", destinationRoutes);
  app.use("/api/v1/packages", packageRoutes);
  app.use("/api/v1/trips", tripRoutes);
  app.use("/api/v1/bookings", bookingRoutes);
  app.use("/api/v1/invoices", invoiceRoutes);
  app.use("/api/v1/expenses", expenseRoutes);
  app.use("/api/v1/tickets", ticketRoutes);
  app.use("/api/v1/reports", reportRoutes);
  app.use("/api/v1/captain", captainRoutes);
  app.use("/api/v1/advances", advanceRoutes);
  app.use("/api/v1/refunds", refundRoutes);
  app.use("/api/v1/vehicles", vehicleRoutes);
  app.use("/api/v1/employees", employeeRoutes);
  app.use("/api/v1/attendance", attendanceRoutes);
  app.use("/api/v1/payroll", payrollRoutes);
  app.use("/api/v1/quotations", quotationRoutes);
  app.use("/api/v1/public", publicRoutes);
  app.use("/api/v1/live", liveRoutes);
  app.use("/api/v1/search", searchRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
