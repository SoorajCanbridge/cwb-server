/**
 * Outbound messaging provider adapters (WhatsApp / SMS).
 *
 * The default provider ("none") only logs; the "webhook" provider POSTs a JSON payload
 * `{ channel, phone, text }` to a configurable URL so any gateway (Twilio, Gupshup, Interakt,
 * MSG91, a self-hosted WhatsApp bridge, ...) can be wired without code changes.
 */
const logger = require("../../config/logger");

async function sendViaWebhook(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Webhook responded ${response.status}`);
  return { ok: true, provider: "webhook" };
}

async function send({ channel, phone, text, settings = {} }) {
  const provider = channel === "sms" ? settings.smsProvider : settings.whatsappProvider;
  const url = channel === "sms" ? settings.smsWebhookUrl : settings.whatsappWebhookUrl;
  if (provider === "webhook" && url) {
    return sendViaWebhook(url, { channel, phone, text });
  }
  logger.info({ channel, phone, preview: text.slice(0, 120) }, "Outbound message (no provider configured, logged only)");
  return { ok: true, provider: "log" };
}

/** Deep link a human can tap to send the same text from their own WhatsApp. */
function whatsappDeepLink(phone, text) {
  const digits = String(phone || "").replace(/\D/g, "");
  const intl = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text || "")}`;
}

module.exports = { send, whatsappDeepLink };
