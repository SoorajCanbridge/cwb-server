const env = require("../../config/env");
const { success } = require("../../utils/ApiResponse");
const { sessionCookieOptions, clearCookieOptions } = require("../../config/cookie");
const authService = require("./auth.service");

function setSession(res, rawToken) {
  res.cookie(env.COOKIE_NAME, rawToken, sessionCookieOptions());
}

function clearSession(res) {
  res.clearCookie(env.COOKIE_NAME, clearCookieOptions());
}

async function signup(req, res) {
  const data = await authService.signup(req.body, req);
  return success(res, { message: "Account created. Check your email to verify.", data, status: 201 });
}

async function login(req, res) {
  const { user, rawToken } = await authService.login(req.body, req);
  setSession(res, rawToken);
  return success(res, { message: "Logged in", data: { user } });
}

async function mobileLogin(req, res) {
  const { user, rawToken } = await authService.mobileLogin(req.body, req);
  return success(res, { message: "Logged in", data: { user, token: rawToken } });
}

async function logout(req, res) {
  await authService.logout(req.sessionDoc?._id);
  clearSession(res);
  return success(res, { message: "Logged out", data: null });
}

async function me(req, res) {
  const user = await authService.me(req.user);
  return success(res, { message: "OK", data: { user } });
}

async function verifyEmail(req, res) {
  const { user, rawToken } = await authService.verifyEmail(req.body.token, req);
  setSession(res, rawToken);
  return success(res, { message: "Email verified", data: { user } });
}

async function resendVerification(req, res) {
  await authService.resendVerification(req.body.email);
  return success(res, { message: "If an account exists, a verification email was sent", data: null });
}

async function forgotPassword(req, res) {
  await authService.forgotPassword(req.body.email, req);
  return success(res, { message: "If an account exists, a reset email was sent", data: null });
}

async function resetPassword(req, res) {
  await authService.resetPassword(req.body, req);
  clearSession(res);
  return success(res, { message: "Password reset. You can log in now.", data: null });
}

async function changePassword(req, res) {
  const { rawToken } = await authService.changePassword(req.user, req.body, req);
  setSession(res, rawToken);
  return success(res, { message: "Password changed", data: null });
}

module.exports = {
  signup,
  login,
  mobileLogin,
  logout,
  me,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
  changePassword,
};
