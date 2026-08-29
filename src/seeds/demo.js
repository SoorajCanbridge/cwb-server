const User = require("../models/User");
const Role = require("../models/Role");
const Destination = require("../models/Destination");
const Package = require("../models/Package");
const Trip = require("../models/Trip");
const Customer = require("../models/Customer");
const Booking = require("../models/Booking");
const { hashPassword } = require("../utils/hash");
const { nextCode } = require("../utils/codes");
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

  let destination = await Destination.findOne({ slug: "wayanad", deletedAt: null });
  if (!destination) {
    destination = await Destination.create({
      name: "Wayanad",
      slug: "wayanad",
      region: "Kerala",
      description: "Green hills, waterfalls, and forest trails.",
      lat: 11.6854,
      lng: 76.132,
      radiusMeters: 300,
      status: "published",
    });
  }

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
      vehicle: { number: "KA-01-AB-1234", type: "Tempo Traveller", seatingCapacity: 26 },
      itinerary: [
        { day: 1, title: "Travel and camp", description: "Pickup, travel, camp setup", activities: [{ name: "Pickup", time: "05:30", location: "Majestic" }] },
        { day: 2, title: "Explore and return", description: "Waterfall and return journey", activities: [{ name: "Waterfall", time: "08:00", location: "Soochipara" }] },
      ],
      checklist: [
        { label: "Pickup completed", sortOrder: 1, expectedLat: 12.9767, expectedLng: 77.5713, radiusMeters: 400 },
        { label: "Destination reached", sortOrder: 2, expectedLat: 11.6854, expectedLng: 76.132, radiusMeters: 400 },
        { label: "Activity completed", sortOrder: 3, expectedLat: 11.503, expectedLng: 76.163, radiusMeters: 400 },
        { label: "Return journey started", sortOrder: 4, expectedLat: 11.6854, expectedLng: 76.132, radiusMeters: 400 },
        { label: "Drop-off completed", sortOrder: 5, expectedLat: 12.9767, expectedLng: 77.5713, radiusMeters: 400 },
      ],
    });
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

  const existingBooking = await Booking.findOne({ customerId: customer._id, tripId: trip._id, deletedAt: null });
  if (!existingBooking) {
    await Trip.updateOne({ _id: trip._id }, { $inc: { bookedSlots: 4 } });
    await Booking.create({
      code: await nextCode("CWB-BKG"),
      customerId: customer._id,
      tripId: trip._id,
      packageId: pkg._id,
      passengerCount: 4,
      passengers: [
        { name: "Rahul Sharma", age: 32, gender: "male", phone: "9876543210" },
        { name: "Anita Sharma", age: 30, gender: "female", phone: "9876543211" },
        { name: "Vihaan Sharma", age: 8, gender: "male" },
        { name: "Meera Sharma", age: 6, gender: "female" },
      ],
      pricePaise: 5000000,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 5000000,
      paidPaise: 1000000,
      balancePaise: 4000000,
      payments: [{ code: await nextCode("CWB-PAY"), stage: "advance", amountPaise: 1000000, method: "upi", status: "succeeded" }],
      status: "partially_paid",
      slotState: "booked",
    });
  }

  logger.info({ captain: captain.email, trip: trip.code }, "Demo data ready");
}

module.exports = { seedDemo };
