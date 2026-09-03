const env = require("../src/config/env");
const { publicUrlForKey, objectKey, s3Enabled } = require("../src/utils/uploads");

describe("uploads", () => {
  it("uses local disk when no bucket is configured", () => {
    expect(s3Enabled()).toBe(false);
  });

  it("builds S3 and CloudFront URLs", () => {
    const previous = {
      bucket: env.AWS_S3_BUCKET,
      region: env.AWS_REGION,
      publicUrl: env.AWS_S3_PUBLIC_URL,
    };
    env.AWS_S3_BUCKET = "cwb-uploads";
    env.AWS_REGION = "ap-south-1";
    env.AWS_S3_PUBLIC_URL = "";
    expect(publicUrlForKey("uploads/a.png")).toBe("https://cwb-uploads.s3.ap-south-1.amazonaws.com/uploads/a.png");

    env.AWS_REGION = "us-east-1";
    expect(publicUrlForKey("uploads/a.png")).toBe("https://cwb-uploads.s3.amazonaws.com/uploads/a.png");

    env.AWS_S3_PUBLIC_URL = "https://cdn.campwithbuddies.com";
    expect(publicUrlForKey("uploads/a.png")).toBe("https://cdn.campwithbuddies.com/uploads/a.png");

    env.AWS_S3_BUCKET = previous.bucket;
    env.AWS_REGION = previous.region;
    env.AWS_S3_PUBLIC_URL = previous.publicUrl;
  });

  it("namespaces object keys by year and month", () => {
    expect(objectKey("spot.PNG")).toMatch(/^uploads\/\d{4}\/\d{2}\/\d+-[a-f0-9]+\.png$/);
  });
});
