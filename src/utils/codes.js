const Sequence = require("../models/Sequence");

async function nextCode(prefix, pad = 5) {
  const doc = await Sequence.findOneAndUpdate(
    { prefix },
    { $inc: { value: 1 } },
    { upsert: true, new: true }
  );
  return `${prefix}-${String(doc.value).padStart(pad, "0")}`;
}

module.exports = { nextCode };
