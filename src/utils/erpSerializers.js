const { idOf, pickUser } = require("./serialize");
const { OPTIONAL_BOARDING_KINDS, CHECKLIST_KINDS } = require("../constants/destinations");

function money(doc) {
  return {
    pricePaise: doc.pricePaise || 0,
    discountPaise: doc.discountPaise || 0,
    taxPaise: doc.taxPaise || 0,
    totalPaise: doc.totalPaise || 0,
    paidPaise: doc.paidPaise || 0,
    balancePaise: doc.balancePaise || 0,
  };
}

function serializeBranch(doc) {
  return {
    id: idOf(doc),
    name: doc.name,
    code: doc.code || "",
    city: doc.city || "",
    address: doc.address || "",
    phone: doc.phone || "",
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeLeadCategory(doc) {
  if (!doc || typeof doc !== "object") return doc ? { id: String(doc) } : null;
  if (!doc.name) return { id: idOf(doc) };
  return {
    id: idOf(doc),
    name: doc.name,
    slug: doc.slug,
    color: doc.color || "default",
    sortOrder: doc.sortOrder || 0,
    isActive: doc.isActive !== false,
  };
}

function serializeLead(doc) {
  const overdue = Boolean(doc.nextFollowUpAt && new Date(doc.nextFollowUpAt) < new Date() && !["booked", "lost"].includes(doc.status));
  return {
    id: idOf(doc),
    code: doc.code,
    name: doc.name,
    phone: doc.phone,
    phoneNormalized: doc.phoneNormalized || "",
    email: doc.email || "",
    location: doc.location || "",
    travelRequirement: doc.travelRequirement || "",
    destination: doc.destination || "",
    destinationId: doc.destinationId ? idOf(doc.destinationId) : "",
    packageId: doc.packageId ? idOf(doc.packageId) : "",
    preferredTripId: doc.preferredTripId ? idOf(doc.preferredTripId) : "",
    categoryId: doc.categoryId ? idOf(doc.categoryId) : "",
    category: serializeLeadCategory(doc.categoryId),
    kind: doc.kind || "enquiry",
    travelDate: doc.travelDate,
    peopleCount: doc.peopleCount,
    budgetPaise: doc.budgetPaise || 0,
    source: doc.source,
    status: doc.status,
    priority: doc.priority || "normal",
    tags: doc.tags || [],
    assignedTo: pickUser(doc.assignedTo),
    assignedAt: doc.assignedAt,
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    customer: doc.customerId && doc.customerId.name ? serializeCustomer(doc.customerId) : null,
    bookingId: doc.bookingId ? idOf(doc.bookingId) : "",
    nextFollowUpAt: doc.nextFollowUpAt,
    lastContactedAt: doc.lastContactedAt,
    followUpOverdue: overdue,
    lostReason: doc.lostReason || "",
    lostNotes: doc.lostNotes || "",
    notes: doc.notes || "",
    branchId: doc.branchId ? idOf(doc.branchId) : "",
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeCustomer(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    name: doc.name,
    phone: doc.phone,
    phoneNormalized: doc.phoneNormalized || "",
    altPhone: doc.altPhone || "",
    whatsappPhone: doc.whatsappPhone || "",
    email: doc.email || "",
    location: doc.location || "",
    address: doc.address || "",
    city: doc.city || "",
    state: doc.state || "",
    pincode: doc.pincode || "",
    gstin: doc.gstin || "",
    dateOfBirth: doc.dateOfBirth,
    gender: doc.gender || "unspecified",
    tags: doc.tags || [],
    preferences: doc.preferences || "",
    emergencyName: doc.emergencyName || "",
    emergencyPhone: doc.emergencyPhone || "",
    notes: doc.notes || "",
    source: doc.source || "",
    status: doc.status || "active",
    owner: pickUser(doc.ownerId),
    ownerId: doc.ownerId ? idOf(doc.ownerId) : "",
    branchId: doc.branchId ? idOf(doc.branchId) : "",
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeCustomerContact(doc) {
  return {
    id: idOf(doc),
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    name: doc.name,
    phone: doc.phone || "",
    email: doc.email || "",
    relation: doc.relation || "",
    isPrimary: Boolean(doc.isPrimary),
  };
}

function serializeAppointment(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    leadId: doc.leadId ? idOf(doc.leadId) : "",
    lead: doc.leadId && doc.leadId.name ? { id: idOf(doc.leadId), name: doc.leadId.name, code: doc.leadId.code } : null,
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    customer: doc.customerId && doc.customerId.name ? { id: idOf(doc.customerId), name: doc.customerId.name, code: doc.customerId.code } : null,
    title: doc.title,
    type: doc.type,
    startAt: doc.startAt,
    endAt: doc.endAt,
    assignedTo: pickUser(doc.assignedTo),
    location: doc.location || "",
    notes: doc.notes || "",
    status: doc.status,
    reminderAt: doc.reminderAt,
    remindedAt: doc.remindedAt,
    completedAt: doc.completedAt,
    outcome: doc.outcome || "",
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeCommunication(doc) {
  return {
    id: idOf(doc),
    channel: doc.channel,
    type: doc.type || "note",
    direction: doc.direction,
    subject: doc.subject || "",
    body: doc.body,
    outcome: doc.outcome || "",
    nextFollowUpAt: doc.nextFollowUpAt,
    leadId: doc.leadId ? idOf(doc.leadId) : "",
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    bookingId: doc.bookingId ? idOf(doc.bookingId) : "",
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    ticketId: doc.ticketId ? idOf(doc.ticketId) : "",
    createdBy: pickUser(doc.createdBy),
    createdAt: doc.createdAt,
  };
}

function serializeContact(item) {
  if (!item) return null;
  return {
    id: item._id ? idOf(item) : "",
    name: item.name || "",
    role: item.role || "",
    phone: item.phone || "",
    email: item.email || "",
    notes: item.notes || "",
  };
}

function serializeDestination(doc) {
  return {
    id: idOf(doc),
    name: doc.name,
    slug: doc.slug,
    kind: doc.kind || "destination",
    region: doc.region || "",
    city: doc.city || "",
    state: doc.state || "",
    country: doc.country || "",
    address: doc.address || "",
    description: doc.description || "",
    highlights: doc.highlights || [],
    lat: doc.lat,
    lng: doc.lng,
    radiusMeters: doc.radiusMeters,
    mapUrl: doc.mapUrl || "",
    typicalArrivalTime: doc.typicalArrivalTime || "",
    typicalDepartureTime: doc.typicalDepartureTime || "",
    typicalDurationMinutes: doc.typicalDurationMinutes ?? null,
    openingHours: doc.openingHours || "",
    bestTimeToVisit: doc.bestTimeToVisit || "",
    closedDays: doc.closedDays || "",
    phone: doc.phone || "",
    email: doc.email || "",
    website: doc.website || "",
    emergencyPhone: doc.emergencyPhone || "",
    contacts: (doc.contacts || []).map(serializeContact),
    amenities: doc.amenities || [],
    entryFeePaise: doc.entryFeePaise || 0,
    costNotes: doc.costNotes || "",
    parkingNotes: doc.parkingNotes || "",
    instructions: doc.instructions || "",
    stay: doc.stay || {},
    food: doc.food || {},
    activity: doc.activity || {},
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializePackage(doc) {
  return {
    id: idOf(doc),
    name: doc.name,
    code: doc.code,
    destinationId: doc.destinationId ? idOf(doc.destinationId) : "",
    destination: doc.destinationId && doc.destinationId.name ? serializeDestination(doc.destinationId) : null,
    description: doc.description || "",
    durationDays: doc.durationDays,
    basePricePaise: doc.basePricePaise || 0,
    inclusions: doc.inclusions || [],
    exclusions: doc.exclusions || [],
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function availableSlots(trip) {
  return Math.max(0, (trip.capacity || 0) - (trip.reservedSlots || 0) - (trip.bookedSlots || 0) - (trip.blockedSlots || 0));
}

function inferChecklistKind(item) {
  if (item.kind && CHECKLIST_KINDS.includes(item.kind)) return item.kind;
  const label = String(item.label || "").toLowerCase();
  if (label.includes("pickup")) return "pickup";
  if (label.includes("drop")) return "dropoff";
  if (label.includes("return")) return "return";
  if (label.includes("stay") || label.includes("hotel") || label.includes("camp")) return "stay";
  if (label.includes("meal") || label.includes("food") || label.includes("lunch") || label.includes("dinner") || label.includes("breakfast")) return "food";
  if (label.includes("activity") || label.includes("attraction") || label.includes("trek")) return "activity";
  if (label.includes("destination")) return "destination";
  return "destination";
}

function serializeChecklistItem(item) {
  const kind = inferChecklistKind(item);
  const minutes = item.timeSpentMinutes != null
    ? item.timeSpentMinutes
    : item.arrivedAt && item.departedAt
      ? Math.max(0, Math.round((new Date(item.departedAt) - new Date(item.arrivedAt)) / 60000))
      : null;
  return {
    id: idOf(item),
    label: item.label,
    sortOrder: item.sortOrder,
    kind,
    destinationId: item.destinationId ? idOf(item.destinationId) : "",
    boardingPhase: kind === "pickup" ? "pickup" : kind === "dropoff" ? "dropoff" : "reboard",
    requiresBoarding: OPTIONAL_BOARDING_KINDS.includes(kind) ? Boolean(item.requiresBoarding) : ["pickup", "destination", "return", "dropoff"].includes(kind),
    day: item.day ?? null,
    address: item.address || "",
    phone: item.phone || "",
    contactName: item.contactName || "",
    contacts: (item.contacts || []).map(serializeContact).filter(Boolean),
    plannedArrivalTime: item.plannedArrivalTime || "",
    plannedDepartureTime: item.plannedDepartureTime || "",
    plannedDurationMinutes: item.plannedDurationMinutes ?? null,
    instructions: item.instructions || "",
    expectedLat: item.expectedLat,
    expectedLng: item.expectedLng,
    radiusMeters: item.radiusMeters,
    arrivedAt: item.arrivedAt || null,
    departedAt: item.departedAt || null,
    timeSpentMinutes: minutes,
    status: item.status,
    verificationStatus: item.verificationStatus,
    verifiedAt: item.verifiedAt,
    verifiedBy: pickUser(item.verifiedBy),
    lat: item.lat,
    lng: item.lng,
    distanceMeters: item.distanceMeters,
    gpsAccuracy: item.gpsAccuracy,
    imageUrl: item.imageUrl || "",
    notes: item.notes || "",
  };
}

function serializeTrip(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    name: doc.name,
    packageId: doc.packageId ? idOf(doc.packageId) : "",
    destinationId: doc.destinationId ? idOf(doc.destinationId) : "",
    destination: doc.destinationId && doc.destinationId.name ? serializeDestination(doc.destinationId) : null,
    package: doc.packageId && doc.packageId.name ? { id: idOf(doc.packageId), name: doc.packageId.name } : null,
    branchId: doc.branchId ? idOf(doc.branchId) : "",
    startAt: doc.startAt,
    endAt: doc.endAt,
    reportingTime: doc.reportingTime || "",
    startLocation: doc.startLocation || "",
    endLocation: doc.endLocation || "",
    pickupPoint: doc.pickupPoint || "",
    dropoffPoint: doc.dropoffPoint || "",
    route: doc.route || "",
    specialInstructions: doc.specialInstructions || "",
    emergencyContacts: doc.emergencyContacts || "",
    officeContact: doc.officeContact || "",
    capacity: doc.capacity,
    reservedSlots: doc.reservedSlots || 0,
    bookedSlots: doc.bookedSlots || 0,
    blockedSlots: doc.blockedSlots || 0,
    availableSlots: availableSlots(doc),
    status: doc.status,
    startedAt: doc.startedAt || null,
    completedAt: doc.completedAt || null,
    captain: pickUser(doc.captainId),
    driver: pickUser(doc.driverId),
    vehicleId: doc.vehicleId ? idOf(doc.vehicleId) : "",
    vehicleRecord: doc.vehicleId && doc.vehicleId.number
      ? { id: idOf(doc.vehicleId), code: doc.vehicleId.code, number: doc.vehicleId.number, type: doc.vehicleId.type }
      : null,
    vehicle: doc.vehicle || {},
    pnl: doc.pnl || null,
    itinerary: doc.itinerary || [],
    checklist: (doc.checklist || []).map(serializeChecklistItem),
    pickupMode: doc.pickupMode || "single",
    prepOpensAt: doc.prepOpensAt || null,
    prepOpen: Boolean(doc.prepOpensAt && new Date(doc.prepOpensAt) <= new Date()),
    prepNotifiedAt: doc.prepNotifiedAt || null,
    prepCompletedAt: doc.prepCompletedAt || null,
    prepChecklist: (doc.prepChecklist || []).map((item) => ({
      id: idOf(item),
      key: item.key || "",
      label: item.label,
      required: item.required !== false,
      done: Boolean(item.done),
      doneAt: item.doneAt || null,
      doneBy: pickUser(item.doneBy),
      notes: item.notes || "",
      imageUrl: item.imageUrl || "",
    })),
    lastLocation: doc.lastLocation && doc.lastLocation.lat != null ? doc.lastLocation : null,
    settlement: doc.settlement || { status: "pending" },
    statusBeforeEmergency: doc.statusBeforeEmergency || "",
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializePassenger(item) {
  return {
    id: idOf(item),
    name: item.name,
    age: item.age,
    gender: item.gender,
    phone: item.phone || "",
    emergencyContact: item.emergencyContact || "",
    pickupLocation: item.pickupLocation || "",
    dropLocation: item.dropLocation || "",
    pickupStopId: item.pickupStopId ? String(item.pickupStopId) : "",
    dropStopId: item.dropStopId ? String(item.dropStopId) : "",
    contactedAt: item.contactedAt || null,
    specialRequirements: item.specialRequirements || "",
    attendanceStatus: item.attendanceStatus,
    attendanceAt: item.attendanceAt,
    attendanceMethod: item.attendanceMethod || "",
    attendanceDeviceInfo: item.attendanceDeviceInfo || "",
  };
}

function serializePayment(item) {
  return {
    id: idOf(item),
    code: item.code,
    stage: item.stage,
    amountPaise: item.amountPaise,
    method: item.method,
    reference: item.reference || "",
    status: item.status,
    source: item.source || "office",
    payerName: item.payerName || "",
    screenshotUrl: item.screenshotUrl || "",
    tripId: item.tripId ? idOf(item.tripId) : "",
    collectedBy: pickUser(item.collectedBy),
    verifiedBy: pickUser(item.verifiedBy),
    verifiedAt: item.verifiedAt || null,
    rejectReason: item.rejectReason || "",
    paidAt: item.paidAt,
    notes: item.notes || "",
  };
}

function serializeCharge(item) {
  return {
    id: idOf(item),
    code: item.code || "",
    label: item.label,
    amountPaise: item.amountPaise,
    reason: item.reason || "",
    imageUrl: item.imageUrl || "",
    addedBy: pickUser(item.addedBy),
    addedAt: item.addedAt,
    status: item.status || "active",
  };
}

function serializeBooking(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    customer: doc.customerId && doc.customerId.name ? serializeCustomer(doc.customerId) : null,
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    trip: doc.tripId && doc.tripId.name ? { id: idOf(doc.tripId), name: doc.tripId.name, code: doc.tripId.code, startAt: doc.tripId.startAt } : null,
    packageId: doc.packageId ? idOf(doc.packageId) : "",
    leadId: doc.leadId ? idOf(doc.leadId) : "",
    quotationId: doc.quotationId ? idOf(doc.quotationId) : "",
    salesperson: pickUser(doc.salespersonId),
    passengerCount: doc.passengerCount,
    passengers: (doc.passengers || []).map(serializePassenger),
    ...money(doc),
    chargesPaise: doc.chargesPaise || 0,
    charges: (doc.charges || []).map(serializeCharge),
    pendingPaise: (doc.payments || []).filter((payment) => payment.status === "pending").reduce((sum, payment) => sum + (payment.amountPaise || 0), 0),
    refundedPaise: doc.refundedPaise || 0,
    payments: (doc.payments || []).map(serializePayment),
    rating: doc.rating || null,
    status: doc.status,
    slotState: doc.slotState,
    holdExpiresAt: doc.holdExpiresAt || null,
    notes: doc.notes || "",
    cancelledAt: doc.cancelledAt,
    cancelReason: doc.cancelReason || "",
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeInvoice(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    type: doc.type,
    status: doc.status,
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    customer: doc.customerId && doc.customerId.name ? serializeCustomer(doc.customerId) : null,
    bookingId: doc.bookingId ? idOf(doc.bookingId) : "",
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    items: doc.items || [],
    subtotalPaise: doc.subtotalPaise || 0,
    discountPaise: doc.discountPaise || 0,
    taxPaise: doc.taxPaise || 0,
    totalPaise: doc.totalPaise || 0,
    paidPaise: doc.paidPaise || 0,
    balancePaise: doc.balancePaise || 0,
    notes: doc.notes || "",
    terms: doc.terms || "",
    cancelledAt: doc.cancelledAt,
    cancelReason: doc.cancelReason || "",
    refundPaise: doc.refundPaise || 0,
    issuedAt: doc.issuedAt,
    createdAt: doc.createdAt,
  };
}

function serializeExpense(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    kind: doc.kind,
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    checklistItemId: doc.checklistItemId ? String(doc.checklistItemId) : "",
    trip: doc.tripId && doc.tripId.name ? { id: idOf(doc.tripId), name: doc.tripId.name, code: doc.tripId.code } : null,
    category: doc.category,
    amountPaise: doc.amountPaise,
    date: doc.date,
    description: doc.description || "",
    paymentMethod: doc.paymentMethod,
    vendor: doc.vendor || "",
    receiptUrl: doc.receiptUrl || "",
    lat: doc.lat,
    lng: doc.lng,
    submittedBy: pickUser(doc.submittedBy),
    department: doc.department || "",
    status: doc.status,
    reviewedBy: pickUser(doc.reviewedBy),
    reviewNotes: doc.reviewNotes || "",
    payableStatus: doc.payableStatus || "unpaid",
    paidAt: doc.paidAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeRefund(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    bookingId: doc.bookingId ? idOf(doc.bookingId) : "",
    booking: doc.bookingId && doc.bookingId.code ? { id: idOf(doc.bookingId), code: doc.bookingId.code } : null,
    invoiceId: doc.invoiceId ? idOf(doc.invoiceId) : "",
    paymentId: doc.paymentId ? String(doc.paymentId) : "",
    amountPaise: doc.amountPaise,
    reason: doc.reason,
    method: doc.method,
    status: doc.status,
    notes: doc.notes || "",
    requestedBy: pickUser(doc.requestedBy),
    approvedBy: pickUser(doc.approvedBy),
    processedBy: pickUser(doc.processedBy),
    processedAt: doc.processedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeVehicle(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    number: doc.number,
    type: doc.type || "",
    seatingCapacity: doc.seatingCapacity || 0,
    status: doc.status,
    insuranceExpiresAt: doc.insuranceExpiresAt,
    fitnessExpiresAt: doc.fitnessExpiresAt,
    notes: doc.notes || "",
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeEmployee(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    userId: doc.userId ? idOf(doc.userId) : "",
    user: pickUser(doc.userId),
    name: doc.name,
    kind: doc.kind,
    department: doc.department || "",
    designation: doc.designation || "",
    phone: doc.phone || "",
    email: doc.email || "",
    joinDate: doc.joinDate,
    exitDate: doc.exitDate,
    baseSalaryPaise: doc.baseSalaryPaise || 0,
    bankAccount: doc.bankAccount || "",
    ifsc: doc.ifsc || "",
    pan: doc.pan || "",
    emergencyName: doc.emergencyName || "",
    emergencyPhone: doc.emergencyPhone || "",
    licenseNumber: doc.licenseNumber || "",
    licenseExpiresAt: doc.licenseExpiresAt,
    status: doc.status,
    notes: doc.notes || "",
    trips: doc.trips || undefined,
    attendance: doc.attendance || undefined,
    lastPayroll: doc.lastPayroll || undefined,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeAttendance(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    employeeId: doc.employeeId ? idOf(doc.employeeId) : "",
    employee: doc.employeeId && doc.employeeId.name
      ? { id: idOf(doc.employeeId), name: doc.employeeId.name, code: doc.employeeId.code }
      : null,
    date: doc.date,
    status: doc.status,
    checkInAt: doc.checkInAt,
    checkOutAt: doc.checkOutAt,
    notes: doc.notes || "",
    recordedBy: pickUser(doc.recordedBy),
    createdAt: doc.createdAt,
  };
}

function serializePayrollPeriod(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    year: doc.year,
    month: doc.month,
    startAt: doc.startAt,
    endAt: doc.endAt,
    status: doc.status,
    lockedAt: doc.lockedAt,
    notes: doc.notes || "",
    lines: doc.lines,
    adjustments: doc.adjustments,
    totals: doc.totals,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializePayrollLine(doc) {
  return {
    id: idOf(doc),
    periodId: doc.periodId ? idOf(doc.periodId) : "",
    employeeId: doc.employeeId ? idOf(doc.employeeId) : "",
    name: doc.name,
    kind: doc.kind,
    basePaise: doc.basePaise || 0,
    incentivePaise: doc.incentivePaise || 0,
    commissionPaise: doc.commissionPaise || 0,
    adjustmentPaise: doc.adjustmentPaise || 0,
    netPaise: doc.netPaise || 0,
  };
}

function serializeRating(doc) {
  return {
    id: idOf(doc),
    bookingId: doc.bookingId ? idOf(doc.bookingId) : "",
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    stars: doc.stars,
    comment: doc.comment || "",
    createdBy: pickUser(doc.createdBy),
    createdAt: doc.createdAt,
  };
}

function serializeAdvance(doc, derived = {}) {
  const paidPaise = doc.paidPaise || 0;
  const spentPaise = derived.spentPaise || 0;
  const remainingPaise = paidPaise - spentPaise;
  return {
    id: idOf(doc),
    code: doc.code,
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    trip: doc.tripId && doc.tripId.name ? { id: idOf(doc.tripId), name: doc.tripId.name, code: doc.tripId.code } : null,
    captainId: doc.captainId ? idOf(doc.captainId) : "",
    captain: pickUser(doc.captainId),
    requestedPaise: doc.requestedPaise || 0,
    approvedPaise: doc.approvedPaise || 0,
    paidPaise,
    spentPaise,
    remainingPaise,
    toReturnPaise: Math.max(0, remainingPaise),
    reimbursementPaise: Math.max(0, -remainingPaise),
    status: doc.status,
    notes: doc.notes || "",
    reviewNotes: doc.reviewNotes || "",
    requestedBy: pickUser(doc.requestedBy),
    approvedBy: pickUser(doc.approvedBy),
    paidAt: doc.paidAt,
    settledAt: doc.settledAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeTripDocument(doc) {
  return {
    id: idOf(doc),
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    type: doc.type,
    title: doc.title,
    fileUrl: doc.fileUrl || "",
    source: doc.source,
    notes: doc.notes || "",
    body: doc.body || "",
    uploadedBy: pickUser(doc.uploadedBy),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeTicket(doc) {
  return {
    id: idOf(doc),
    code: doc.code,
    kind: doc.kind,
    category: doc.category,
    priority: doc.priority,
    status: doc.status,
    title: doc.title,
    description: doc.description || "",
    customerId: doc.customerId ? idOf(doc.customerId) : "",
    bookingId: doc.bookingId ? idOf(doc.bookingId) : "",
    tripId: doc.tripId ? idOf(doc.tripId) : "",
    trip: doc.tripId && doc.tripId.name ? { id: idOf(doc.tripId), name: doc.tripId.name } : null,
    passengerName: doc.passengerName || "",
    assignedTo: pickUser(doc.assignedTo),
    createdBy: pickUser(doc.createdBy),
    lat: doc.lat,
    lng: doc.lng,
    imageUrl: doc.imageUrl || "",
    resolution: doc.resolution || "",
    closedAt: doc.closedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

module.exports = {
  serializeBranch,
  serializeLead,
  serializeLeadCategory,
  serializeCustomer,
  serializeCustomerContact,
  serializeAppointment,
  serializeCommunication,
  serializeDestination,
  serializePackage,
  serializeTrip,
  serializeBooking,
  serializeInvoice,
  serializeExpense,
  serializeTicket,
  serializeAdvance,
  serializeTripDocument,
  serializeRefund,
  serializeVehicle,
  serializeEmployee,
  serializeAttendance,
  serializePayrollPeriod,
  serializePayrollLine,
  serializeRating,
  serializePassenger,
  serializePayment,
  serializeCharge,
  serializeChecklistItem,
  availableSlots,
};
