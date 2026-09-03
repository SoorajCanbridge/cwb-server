const cron = require("node-cron");
const logger = require("../config/logger");
const env = require("../config/env");

const tasks = [];
let started = false;

function safe(name, fn) {
  return async () => {
    try {
      const result = await fn();
      if (result && (result.count || result.sent || result.released || result.expired)) {
        logger.info({ job: name, result }, "Scheduled job ran");
      }
    } catch (error) {
      logger.error({ job: name, err: error }, "Scheduled job failed");
    }
  };
}

function register(name, expression, fn) {
  const task = cron.schedule(expression, safe(name, fn), { scheduled: false });
  tasks.push({ name, task });
}

function startScheduler() {
  if (started || env.NODE_ENV === "test") return;
  started = true;

  // Lazily required so model/module load order does not matter.
  const appointmentService = require("../modules/appointments/appointment.service");
  const tripJobs = require("./tripJobs");
  const salesJobs = require("./salesJobs");

  register("appointment-reminders", "* * * * *", () => appointmentService.flushReminders());
  register("trip-prep-window", "*/5 * * * *", () => tripJobs.openPrepWindows());
  register("trip-customer-reminders", "*/15 * * * *", () => tripJobs.sendCustomerReminders());
  register("trip-stale-location", "*/5 * * * *", () => tripJobs.flagStaleLocations());
  register("booking-hold-expiry", "*/10 * * * *", () => salesJobs.releaseExpiredHolds());
  register("quotation-expiry", "0 * * * *", () => salesJobs.expireQuotations());

  tasks.forEach(({ task }) => task.start());
  logger.info({ jobs: tasks.map((entry) => entry.name) }, "Scheduler started");
}

function stopScheduler() {
  tasks.forEach(({ task }) => task.stop());
  started = false;
}

module.exports = { startScheduler, stopScheduler };
