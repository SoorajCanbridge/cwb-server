function idOf(value) {
  if (!value) return "";
  if (typeof value === "object" && (value._id || value.id)) return String(value._id || value.id);
  return String(value);
}

function pickUser(value) {
  if (!value || typeof value !== "object") return value ? { id: String(value) } : null;
  return {
    id: idOf(value),
    name: value.name || "",
    email: value.email || "",
  };
}

module.exports = { idOf, pickUser };
