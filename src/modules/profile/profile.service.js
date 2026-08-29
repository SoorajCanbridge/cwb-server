const User = require("../../models/User");
const { serializeUser } = require("../../utils/userSerializer");
const auditService = require("../audit/audit.service");

async function get(user) {
  const fresh = await User.findById(user._id).populate("roleIds").lean();
  return serializeUser(fresh);
}

async function update(user, payload, req) {
  const fresh = await User.findById(user._id);
  if (payload.name) fresh.name = payload.name;
  if (payload.avatarUrl !== undefined) fresh.avatarUrl = payload.avatarUrl;
  if (payload.notifyInApp !== undefined) fresh.notifyInApp = payload.notifyInApp;
  await fresh.save();
  await auditService.log({
    actor: fresh,
    action: "update_profile",
    module: "profile",
    resourceType: "User",
    resourceId: fresh._id,
    req,
  });
  return get(fresh);
}

module.exports = { get, update };
