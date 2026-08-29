function toRad(value) {
  return (value * Math.PI) / 180;
}

function haversineMeters(from, to) {
  if (!from || !to || from.lat == null || to.lat == null) return null;
  const earth = 6371000;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(earth * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function verificationStatus(distanceMeters, radiusMeters, accuracy) {
  if (distanceMeters == null) return "manual_review";
  if (distanceMeters <= radiusMeters) {
    return accuracy != null && accuracy > radiusMeters ? "within_radius" : "verified";
  }
  return "outside_radius";
}

module.exports = { haversineMeters, verificationStatus };
