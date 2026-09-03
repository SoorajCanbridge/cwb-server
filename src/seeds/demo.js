const User = require("../models/User");
const Role = require("../models/Role");
const Destination = require("../models/Destination");
const Package = require("../models/Package");
const Trip = require("../models/Trip");
const Customer = require("../models/Customer");
const Booking = require("../models/Booking");
const Lead = require("../models/Lead");
const Quotation = require("../models/Quotation");
const TripEvent = require("../models/TripEvent");
const crypto = require("crypto");
const { hashPassword } = require("../utils/hash");
const { nextCode } = require("../utils/codes");
const { normalizePhone } = require("../utils/phone");
const logger = require("../config/logger");

async function seedDemo(roles) {
  const captainRole = roles.find((role) => role.slug === "captain");
  const bookingRole = roles.find((role) => role.slug === "booking");
  const opsRole = roles.find((role) => role.slug === "operations");

  const captain =
    (await User.findOne({ email: "captain@campwithbuddies.com", deletedAt: null })) ||
    (await User.create({
      name: "Arun Captain",
      email: "captain@campwithbuddies.com",
      passwordHash: await hashPassword("Captain123"),
      status: "active",
      emailVerifiedAt: new Date(),
      roleIds: captainRole ? [captainRole._id] : [],
    }));

  if (bookingRole) {
    await User.findOneAndUpdate(
      { email: "booking@campwithbuddies.com", deletedAt: null },
      {
        $setOnInsert: {
          name: "Booking Staff",
          email: "booking@campwithbuddies.com",
          passwordHash: await hashPassword("Booking123"),
          status: "active",
          emailVerifiedAt: new Date(),
          roleIds: [bookingRole._id],
        },
      },
      { upsert: true }
    );
  }

  if (opsRole) {
    await User.findOneAndUpdate(
      { email: "ops@campwithbuddies.com", deletedAt: null },
      {
        $setOnInsert: {
          name: "Operations Lead",
          email: "ops@campwithbuddies.com",
          passwordHash: await hashPassword("OpsUser123"),
          status: "active",
          emailVerifiedAt: new Date(),
          roleIds: [opsRole._id],
        },
      },
      { upsert: true }
    );
  }

  async function upsertPlace(slug, data) {
    const existing = await Destination.findOne({ slug, deletedAt: null });
    if (existing) {
      Object.assign(existing, data);
      await existing.save();
      return existing;
    }
    return Destination.create({ slug, status: "published", ...data });
  }

  const destination = await upsertPlace("wayanad", {
    name: "Wayanad",
    kind: "destination",
    region: "Kerala",
    city: "Kalpetta",
    state: "Kerala",
    country: "India",
    address: "Kalpetta, Wayanad, Kerala",
    description: "Green hills, waterfalls, and forest trails.",
    highlights: ["Waterfalls", "Camping", "Spice plantations"],
    lat: 11.6854,
    lng: 76.132,
    radiusMeters: 400,
    typicalArrivalTime: "12:30",
    typicalDepartureTime: "16:00",
    typicalDurationMinutes: 210,
    openingHours: "Open area",
    bestTimeToVisit: "October to May",
    phone: "+91-99999-11111",
    emergencyPhone: "+91-108",
    contacts: [{ name: "Local coordinator", role: "Ground contact", phone: "+91-99999-11111" }],
    amenities: ["Parking", "Restrooms nearby"],
    instructions: "Confirm campsite allotment on arrival.",
  });
  const pickupStand = await upsertPlace("majestic-bus-stand", {
    name: "Majestic Bus Stand",
    kind: "pickup",
    region: "Karnataka",
    city: "Bengaluru",
    state: "Karnataka",
    address: "Kempegowda Bus Station, Bengaluru",
    lat: 12.9767,
    lng: 77.5713,
    radiusMeters: 250,
    typicalArrivalTime: "05:30",
    typicalDepartureTime: "06:00",
    typicalDurationMinutes: 30,
    phone: "+91-88888-00000",
    contacts: [{ name: "Boarding supervisor", role: "Pickup", phone: "+91-88888-00000" }],
    instructions: "Board from platform 12. Headcount before departure.",
  });
  const silkBoard = await upsertPlace("silk-board-junction", {
    name: "Silk Board Junction",
    kind: "pickup",
    region: "Karnataka",
    city: "Bengaluru",
    state: "Karnataka",
    address: "Silk Board flyover, Hosur Road, Bengaluru",
    lat: 12.9177,
    lng: 77.6233,
    radiusMeters: 250,
    typicalArrivalTime: "06:30",
    typicalDepartureTime: "06:45",
    typicalDurationMinutes: 15,
    contacts: [{ name: "Boarding supervisor", role: "Pickup", phone: "+91-88888-00000" }],
    instructions: "Stop under the flyover near the BMTC bus stop. Quick boarding only.",
  });
  const waterfall = await upsertPlace("soochipara-falls", {
    name: "Soochipara Falls",
    kind: "attraction",
    region: "Kerala",
    city: "Wayanad",
    state: "Kerala",
    address: "Soochipara / Sentinel Rock Falls, Wayanad",
    lat: 11.503,
    lng: 76.163,
    radiusMeters: 300,
    typicalArrivalTime: "08:30",
    typicalDepartureTime: "11:00",
    typicalDurationMinutes: 150,
    openingHours: "08:00 – 17:00",
    entryFeePaise: 4000,
    contacts: [{ name: "Ticket counter", role: "Entry", phone: "+91-4936-220001" }],
    activity: { difficulty: "moderate", durationMinutes: 120, minAge: 8, gearRequired: "Trekking shoes, water" },
    instructions: "Slippery rocks. Count group before the descent.",
  });
  const campStay = await upsertPlace("wayanad-forest-camp", {
    name: "Wayanad Forest Camp",
    kind: "stay",
    region: "Kerala",
    city: "Wayanad",
    address: "Near Kalpetta forest camp",
    lat: 11.6854,
    lng: 76.132,
    radiusMeters: 200,
    typicalArrivalTime: "16:30",
    typicalDepartureTime: "07:30",
    phone: "+91-77777-22222",
    contacts: [{ name: "Camp manager", role: "Stay", phone: "+91-77777-22222", email: "camp@example.com" }],
    stay: { propertyType: "Camp", checkInTime: "16:30", checkOutTime: "07:30", roomType: "Tents", mealPlan: "MAP" },
    amenities: ["Bonfire", "Toilets", "Drinking water"],
    instructions: "Collect tent numbers at the kitchen tent.",
  });
  const campKitchen = await upsertPlace("camp-kitchen", {
    name: "Camp kitchen",
    kind: "food",
    region: "Kerala",
    city: "Wayanad",
    lat: 11.6854,
    lng: 76.132,
    radiusMeters: 150,
    typicalArrivalTime: "19:30",
    typicalDepartureTime: "20:30",
    typicalDurationMinutes: 60,
    contacts: [{ name: "Chef Ravi", role: "Kitchen", phone: "+91-77777-33333" }],
    food: { cuisine: "South Indian", mealType: "dinner", vegFriendly: true },
    instructions: "Serve kids first. Note allergies on the manifest.",
  });

  let pkg = await Package.findOne({ code: "CWB-PKG-WAYANAD", deletedAt: null });
  if (!pkg) {
    pkg = await Package.create({
      name: "Wayanad Adventure",
      code: "CWB-PKG-WAYANAD",
      destinationId: destination._id,
      description: "2-day group camping trip with trekking and waterfall visit.",
      durationDays: 2,
      basePricePaise: 1250000,
      inclusions: ["Stay", "Meals", "Guide", "Entry tickets"],
      exclusions: ["Personal shopping"],
      status: "published",
    });
  }

  const startAt = new Date();
  startAt.setDate(startAt.getDate() + 7);
  startAt.setHours(6, 30, 0, 0);
  const endAt = new Date(startAt);
  endAt.setDate(endAt.getDate() + 1);
  endAt.setHours(20, 0, 0, 0);

  let trip = await Trip.findOne({ name: "Wayanad Adventure", deletedAt: null });
  if (!trip) {
    trip = await Trip.create({
      code: await nextCode("CWB-TRP"),
      name: "Wayanad Adventure",
      packageId: pkg._id,
      destinationId: destination._id,
      startAt,
      endAt,
      reportingTime: "05:30",
      startLocation: "Bangalore",
      endLocation: "Wayanad",
      pickupPoint: "Majestic Bus Stand",
      dropoffPoint: "Majestic Bus Stand",
      route: "Bangalore → Mysore → Wayanad",
      specialInstructions: "Carry rain gear and ID proof.",
      emergencyContacts: "Office: +91-99999-00000",
      officeContact: "ops@campwithbuddies.com",
      capacity: 30,
      reservedSlots: 0,
      bookedSlots: 0,
      blockedSlots: 0,
      status: "assigned",
      captainId: captain._id,
      pickupMode: "multi",
      prepOpensAt: new Date(startAt.getTime() - 24 * 60 * 60 * 1000),
      vehicle: { number: "KA-01-AB-1234", type: "Tempo Traveller", seatingCapacity: 26 },
      itinerary: [
        { day: 1, title: "Travel and camp", description: "Pickup, travel, camp setup", activities: [{ name: "Pickup", time: "05:30", location: "Majestic" }] },
        { day: 2, title: "Explore and return", description: "Waterfall and return journey", activities: [{ name: "Waterfall", time: "08:00", location: "Soochipara" }] },
      ],
      checklist: [
        {
          label: "Pickup at Majestic",
          kind: "pickup",
          sortOrder: 1,
          destinationId: pickupStand._id,
          address: pickupStand.address,
          phone: pickupStand.phone,
          contacts: pickupStand.contacts,
          plannedArrivalTime: "05:30",
          plannedDepartureTime: "06:00",
          plannedDurationMinutes: 30,
          instructions: pickupStand.instructions,
          expectedLat: 12.9767,
          expectedLng: 77.5713,
          radiusMeters: 400,
          requiresBoarding: true,
        },
        {
          label: "Pickup at Silk Board",
          kind: "pickup",
          sortOrder: 2,
          destinationId: silkBoard._id,
          address: silkBoard.address,
          contacts: silkBoard.contacts,
          plannedArrivalTime: "06:30",
          plannedDepartureTime: "06:45",
          plannedDurationMinutes: 15,
          instructions: silkBoard.instructions,
          expectedLat: 12.9177,
          expectedLng: 77.6233,
          radiusMeters: 400,
          requiresBoarding: true,
        },
        {
          label: "Arrive Wayanad",
          kind: "destination",
          sortOrder: 3,
          destinationId: destination._id,
          address: destination.address,
          phone: destination.phone,
          contacts: destination.contacts,
          plannedArrivalTime: "12:30",
          plannedDepartureTime: "16:00",
          plannedDurationMinutes: 210,
          instructions: destination.instructions,
          expectedLat: 11.6854,
          expectedLng: 76.132,
          radiusMeters: 400,
          requiresBoarding: true,
        },
        {
          label: "Soochipara Falls",
          kind: "attraction",
          sortOrder: 4,
          destinationId: waterfall._id,
          address: waterfall.address,
          contacts: waterfall.contacts,
          plannedArrivalTime: "08:30",
          plannedDepartureTime: "11:00",
          plannedDurationMinutes: 150,
          instructions: waterfall.instructions,
          expectedLat: 11.503,
          expectedLng: 76.163,
          radiusMeters: 400,
        },
        {
          label: "Camp dinner",
          kind: "food",
          sortOrder: 5,
          destinationId: campKitchen._id,
          contacts: campKitchen.contacts,
          plannedArrivalTime: "19:30",
          plannedDepartureTime: "20:30",
          plannedDurationMinutes: 60,
          instructions: campKitchen.instructions,
          expectedLat: 11.6854,
          expectedLng: 76.132,
          radiusMeters: 150,
        },
        {
          label: "Camp stay",
          kind: "stay",
          sortOrder: 6,
          destinationId: campStay._id,
          phone: campStay.phone,
          contacts: campStay.contacts,
          plannedArrivalTime: "16:30",
          plannedDepartureTime: "07:30",
          instructions: campStay.instructions,
          expectedLat: 11.6854,
          expectedLng: 76.132,
          radiusMeters: 200,
        },
        {
          label: "Return journey",
          kind: "return",
          sortOrder: 7,
          expectedLat: 11.6854,
          expectedLng: 76.132,
          radiusMeters: 400,
          requiresBoarding: true,
          plannedArrivalTime: "07:45",
        },
        {
          label: "Drop-off at Majestic",
          kind: "dropoff",
          sortOrder: 8,
          destinationId: pickupStand._id,
          address: pickupStand.address,
          plannedArrivalTime: "20:00",
          expectedLat: 12.9767,
          expectedLng: 77.5713,
          radiusMeters: 400,
          requiresBoarding: true,
        },
      ],
    });
  }

  if (trip && trip.checklist?.length) {
    // Older demo data had a single pickup; add the second pickup point so multi-pickup planning is visible.
    if (!trip.checklist.some((item) => item.destinationId && String(item.destinationId) === String(silkBoard._id))) {
      const majesticIndex = trip.checklist.findIndex((item) => item.kind === "pickup");
      trip.checklist.splice(majesticIndex + 1, 0, {
        label: "Pickup at Silk Board",
        kind: "pickup",
        sortOrder: 2,
        destinationId: silkBoard._id,
        address: silkBoard.address,
        contacts: silkBoard.contacts,
        plannedArrivalTime: "06:30",
        plannedDepartureTime: "06:45",
        plannedDurationMinutes: 15,
        instructions: silkBoard.instructions,
        expectedLat: 12.9177,
        expectedLng: 77.6233,
        radiusMeters: 400,
        requiresBoarding: true,
      });
      trip.checklist.forEach((item, index) => {
        item.sortOrder = index + 1;
      });
    }
    trip.pickupMode = "multi";
    if (!trip.prepOpensAt) trip.prepOpensAt = new Date(trip.startAt.getTime() - 24 * 60 * 60 * 1000);
    const byKind = {
      pickup: pickupStand,
      destination,
      activity: waterfall,
      attraction: waterfall,
      food: campKitchen,
      stay: campStay,
      dropoff: pickupStand,
    };
    trip.checklist.forEach((item) => {
      const label = String(item.label || "").toLowerCase();
      if (label.includes("pickup")) item.kind = "pickup";
      else if (label.includes("drop")) item.kind = "dropoff";
      else if (label.includes("return")) item.kind = "return";
      else if (label.includes("stay") || label.includes("camp stay")) item.kind = "stay";
      else if (label.includes("dinner") || label.includes("meal") || label.includes("food")) item.kind = "food";
      else if (label.includes("falls") || label.includes("activity")) item.kind = item.kind === "activity" ? "attraction" : item.kind || "attraction";
      else if (label.includes("destination") || label.includes("arrive")) item.kind = "destination";
      item.requiresBoarding = !["activity", "stay", "food", "attraction"].includes(item.kind);
      const place = byKind[item.kind];
      if (place && !item.destinationId) item.destinationId = place._id;
      if (place && !item.address) item.address = place.address || item.address;
      if (place && !item.phone) item.phone = place.phone || item.phone;
      if (place && !(item.contacts || []).length) item.contacts = place.contacts;
      if (place && !item.plannedArrivalTime) item.plannedArrivalTime = place.typicalArrivalTime || "";
      if (place && !item.plannedDepartureTime) item.plannedDepartureTime = place.typicalDepartureTime || "";
      if (place && item.plannedDurationMinutes == null) item.plannedDurationMinutes = place.typicalDurationMinutes;
      if (place && !item.instructions) item.instructions = place.instructions || "";
    });
    await trip.save();
  }

  let customer = await Customer.findOne({ phone: "9876543210", deletedAt: null });
  if (!customer) {
    customer = await Customer.create({
      code: await nextCode("CWB-CUS"),
      name: "Rahul Sharma",
      phone: "9876543210",
      email: "rahul@example.com",
      location: "Bangalore",
      source: "whatsapp",
    });
  }

  const majesticStop = trip.checklist.find((item) => item.kind === "pickup" && /majestic/i.test(item.label));
  const silkBoardStop = trip.checklist.find((item) => item.kind === "pickup" && /silk/i.test(item.label));
  const dropStop = trip.checklist.find((item) => item.kind === "dropoff");
  const stopIdFor = (location) => (/silk/i.test(location || "") ? silkBoardStop?._id : majesticStop?._id) || null;

  // Sales chain: lead -> quotation (accepted on the public link) -> booking
  const quoteValidUntil = new Date(startAt.getTime() - 2 * 24 * 60 * 60 * 1000);
  const acceptedAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  let lead = await Lead.findOne({ phoneNormalized: normalizePhone("9876543210"), deletedAt: null });
  if (!lead) {
    lead = await Lead.create({
      code: await nextCode("CWB-LED"),
      name: "Rahul Sharma",
      phone: "9876543210",
      phoneNormalized: normalizePhone("9876543210"),
      email: "rahul@example.com",
      location: "Bangalore",
      travelRequirement: "Family weekend camping trip, 2 adults + 2 kids",
      destination: "Wayanad",
      destinationId: destination._id,
      packageId: pkg._id,
      preferredTripId: trip._id,
      kind: "opportunity",
      travelDate: startAt,
      peopleCount: 4,
      budgetPaise: 5000000,
      source: "whatsapp",
      status: "booked",
      priority: "high",
      tags: ["family", "repeat-potential"],
      customerId: customer._id,
      lastContactedAt: acceptedAt,
      notes: "Asked for a tent close to the kitchen for the kids.",
      createdAt: new Date(acceptedAt.getTime() - 4 * 24 * 60 * 60 * 1000),
    });
  }

  let booking = await Booking.findOne({ customerId: customer._id, tripId: trip._id, deletedAt: null });
  if (!booking) {
    await Trip.updateOne({ _id: trip._id }, { $inc: { bookedSlots: 4 } });
    booking = await Booking.create({
      code: await nextCode("CWB-BKG"),
      customerId: customer._id,
      tripId: trip._id,
      packageId: pkg._id,
      leadId: lead._id,
      passengerCount: 4,
      passengers: [
        { name: "Rahul Sharma", age: 32, gender: "male", phone: "9876543210", pickupLocation: "Majestic Bus Stand", dropLocation: "Majestic Bus Stand", pickupStopId: stopIdFor("Majestic"), dropStopId: dropStop?._id || null },
        { name: "Anita Sharma", age: 30, gender: "female", phone: "9876543211", pickupLocation: "Majestic Bus Stand", dropLocation: "Electronic City", pickupStopId: stopIdFor("Majestic"), dropStopId: dropStop?._id || null },
        { name: "Vihaan Sharma", age: 8, gender: "male", pickupLocation: "Silk Board", dropLocation: "Electronic City", pickupStopId: stopIdFor("Silk Board"), dropStopId: dropStop?._id || null },
        { name: "Meera Sharma", age: 6, gender: "female", pickupLocation: "Silk Board", dropLocation: "Majestic Bus Stand", pickupStopId: stopIdFor("Silk Board"), dropStopId: dropStop?._id || null },
      ],
      pricePaise: 5000000,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 5000000,
      paidPaise: 1000000,
      balancePaise: 4000000,
      payments: [
        {
          code: await nextCode("CWB-PAY"),
          stage: "advance",
          amountPaise: 1000000,
          method: "upi",
          status: "succeeded",
          source: "customer",
          payerName: "Rahul Sharma",
          reference: "UTR324567890123",
          paidAt: acceptedAt,
          verifiedAt: new Date(acceptedAt.getTime() + 60 * 60 * 1000),
        },
      ],
      status: "partially_paid",
      slotState: "booked",
    });
  } else {
    const drops = ["Majestic Bus Stand", "Electronic City", "Electronic City", "Majestic Bus Stand"];
    const pickups = ["Majestic Bus Stand", "Majestic Bus Stand", "Silk Board", "Silk Board"];
    booking.passengers.forEach((passenger, index) => {
      if (!passenger.pickupLocation) passenger.pickupLocation = pickups[index] || trip.pickupPoint;
      if (!passenger.dropLocation) passenger.dropLocation = drops[index] || trip.dropoffPoint;
      if (!passenger.pickupStopId) passenger.pickupStopId = stopIdFor(passenger.pickupLocation);
      if (!passenger.dropStopId) passenger.dropStopId = dropStop?._id || null;
    });
    if (!booking.leadId) booking.leadId = lead._id;
    await booking.save();
  }

  let quotation = await Quotation.findOne({ leadId: lead._id, deletedAt: null }).sort({ version: -1 });
  if (!quotation) {
    const perHeadPaise = pkg.basePricePaise;
    quotation = await Quotation.create({
      code: await nextCode("CWB-QUO"),
      version: 1,
      leadId: lead._id,
      customerId: customer._id,
      packageId: pkg._id,
      tripId: trip._id,
      bookingId: booking._id,
      title: "Wayanad Adventure - family of 4",
      recipient: { name: "Rahul Sharma", phone: "9876543210", email: "rahul@example.com" },
      travelDate: startAt,
      peopleCount: 4,
      items: [{ label: "Wayanad Adventure (2D/1N) per person", quantity: 4, unitPaise: perHeadPaise, amountPaise: perHeadPaise * 4 }],
      subtotalPaise: perHeadPaise * 4,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: perHeadPaise * 4,
      paymentSchedule: [
        { stage: "advance", label: "Advance to confirm seats", amountPaise: 1000000, dueAt: quoteValidUntil },
        { stage: "final", label: "Balance before departure", amountPaise: perHeadPaise * 4 - 1000000, dueAt: startAt },
      ],
      inclusions: pkg.inclusions,
      exclusions: pkg.exclusions,
      terms: "Advance is non-refundable within 72 hours of departure. Seats are held for 48 hours after the quotation is sent.",
      validUntil: quoteValidUntil,
      status: "converted",
      publicToken: crypto.randomBytes(18).toString("base64url"),
      sentAt: new Date(acceptedAt.getTime() - 24 * 60 * 60 * 1000),
      sentVia: ["email", "whatsapp"],
      viewedAt: new Date(acceptedAt.getTime() - 20 * 60 * 60 * 1000),
      viewCount: 3,
      acceptedAt,
      acceptedBy: { name: "Rahul Sharma", phone: "9876543210", source: "public" },
      convertedAt: new Date(acceptedAt.getTime() + 60 * 60 * 1000),
    });
  }
  if (!booking.quotationId) {
    booking.quotationId = quotation._id;
    await booking.save();
  }
  if (!lead.bookingId || lead.status !== "booked") {
    lead.bookingId = booking._id;
    lead.customerId = customer._id;
    lead.status = "booked";
    await lead.save();
  }

  // A second lead with a live quotation so the public accept page and pending-verification queue have data
  const openPhone = "9845012345";
  let openLead = await Lead.findOne({ phoneNormalized: normalizePhone(openPhone), deletedAt: null });
  if (!openLead) {
    openLead = await Lead.create({
      code: await nextCode("CWB-LED"),
      name: "Priya Nair",
      phone: openPhone,
      phoneNormalized: normalizePhone(openPhone),
      email: "priya@example.com",
      location: "Bangalore",
      travelRequirement: "Office team outing, 6 people",
      destination: "Wayanad",
      destinationId: destination._id,
      packageId: pkg._id,
      preferredTripId: trip._id,
      kind: "opportunity",
      travelDate: startAt,
      peopleCount: 6,
      budgetPaise: 7000000,
      source: "instagram",
      status: "quotation",
      priority: "normal",
      tags: ["corporate"],
      nextFollowUpAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      lastContactedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });
  }
  if (!(await Quotation.exists({ leadId: openLead._id, deletedAt: null }))) {
    const perHeadPaise = pkg.basePricePaise;
    await Quotation.create({
      code: await nextCode("CWB-QUO"),
      version: 1,
      leadId: openLead._id,
      packageId: pkg._id,
      tripId: trip._id,
      title: "Wayanad Adventure - team outing",
      recipient: { name: "Priya Nair", phone: openPhone, email: "priya@example.com" },
      travelDate: startAt,
      peopleCount: 6,
      items: [
        { label: "Wayanad Adventure (2D/1N) per person", quantity: 6, unitPaise: perHeadPaise, amountPaise: perHeadPaise * 6 },
        { label: "Bonfire + barbecue add-on", quantity: 1, unitPaise: 600000, amountPaise: 600000 },
      ],
      subtotalPaise: perHeadPaise * 6 + 600000,
      discountPaise: 500000,
      taxPaise: 0,
      totalPaise: perHeadPaise * 6 + 600000 - 500000,
      paymentSchedule: [
        { stage: "advance", label: "Advance to confirm seats", amountPaise: 2000000, dueAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000) },
        { stage: "final", label: "Balance before departure", amountPaise: perHeadPaise * 6 + 600000 - 500000 - 2000000, dueAt: startAt },
      ],
      inclusions: pkg.inclusions,
      exclusions: pkg.exclusions,
      terms: "Seats are held for 48 hours after the quotation is sent.",
      validUntil: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      status: "sent",
      publicToken: crypto.randomBytes(18).toString("base64url"),
      sentAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      sentVia: ["whatsapp"],
    });
  }

  // Sample timeline so the trip Timeline tab and captain app are not empty
  if (!(await TripEvent.exists({ tripId: trip._id }))) {
    const hoursAgo = (hours) => new Date(Date.now() - hours * 60 * 60 * 1000);
    const passengers = booking.passengers;
    (trip.prepChecklist || []).forEach((item) => {
      if (item.key === "vehicle" || item.key === "documents") {
        item.done = true;
        item.doneAt = hoursAgo(item.key === "vehicle" ? 5 : 4.5);
        item.doneBy = captain._id;
      }
    });
    await trip.save();
    await TripEvent.insertMany([
      {
        tripId: trip._id,
        type: "payment.verified",
        title: "Advance verified",
        body: "UPI advance of ₹10,000 from Rahul Sharma verified by office",
        bookingId: booking._id,
        at: new Date(acceptedAt.getTime() + 60 * 60 * 1000),
        payload: { amountPaise: 1000000, method: "upi", reference: "UTR324567890123" },
      },
      {
        tripId: trip._id,
        type: "prep.item",
        title: "Preparation: Vehicle inspected (fuel, tyres, first-aid kit)",
        actorId: captain._id,
        at: hoursAgo(5),
        payload: { key: "vehicle", done: true },
      },
      {
        tripId: trip._id,
        type: "prep.item",
        title: "Preparation: Trip documents & passenger manifest downloaded",
        actorId: captain._id,
        at: hoursAgo(4.5),
        payload: { key: "documents", done: true },
      },
      {
        tripId: trip._id,
        type: "passenger.contacted",
        title: `Contacted ${passengers[0]?.name || "passenger"}`,
        body: "Shared pickup time and point over WhatsApp",
        bookingId: booking._id,
        passengerId: passengers[0]?._id || null,
        checklistItemId: majesticStop?._id || null,
        actorId: captain._id,
        at: hoursAgo(4),
        payload: { channel: "whatsapp", passengerName: passengers[0]?.name },
      },
      {
        tripId: trip._id,
        type: "passenger.contacted",
        title: `Contacted ${passengers[1]?.name || "passenger"}`,
        body: "Called; confirmed 2 kids boarding at Silk Board",
        bookingId: booking._id,
        passengerId: passengers[1]?._id || null,
        checklistItemId: majesticStop?._id || null,
        actorId: captain._id,
        at: hoursAgo(3.5),
        payload: { channel: "call", passengerName: passengers[1]?.name },
      },
      {
        tripId: trip._id,
        type: "note",
        title: "Camp manager confirmed 2 family tents",
        body: "Tents T4 and T5 near the kitchen as requested by the customer.",
        checklistItemId: trip.checklist.find((item) => item.kind === "stay")?._id || null,
        actorId: captain._id,
        at: hoursAgo(2),
        payload: {},
      },
    ]);
  }

  logger.info({ captain: captain.email, trip: trip.code, booking: booking.code, quotation: quotation.code }, "Demo data ready");
}

module.exports = { seedDemo };
