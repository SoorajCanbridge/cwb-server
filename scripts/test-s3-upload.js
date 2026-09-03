const {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
} = require("@aws-sdk/client-s3");
const env = require("../src/config/env");
const { s3Enabled, objectKey, publicUrlForKey } = require("../src/utils/uploads");

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

function fail(step, error) {
  const code = error?.name || error?.Code || error?.code || "Error";
  const message = error?.message || String(error);
  console.log(`FAIL  ${step}  [${code}] ${message}`);
  process.exitCode = 1;
}

(async () => {
  console.log(`s3Enabled=${s3Enabled()}`);
  console.log(`region=${env.AWS_REGION}`);
  console.log(`bucket=${env.AWS_S3_BUCKET}`);
  console.log(`prefix=${env.AWS_S3_PREFIX}`);
  console.log(`hasAccessKey=${Boolean(env.AWS_ACCESS_KEY_ID)}`);
  if (!s3Enabled() || !env.AWS_ACCESS_KEY_ID) {
    fail("config", new Error("AWS_S3_BUCKET or AWS_ACCESS_KEY_ID is missing"));
    return;
  }

  const client = new S3Client({
    region: env.AWS_REGION,
    credentials: {
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    },
  });

  try {
    await client.send(new HeadBucketCommand({ Bucket: env.AWS_S3_BUCKET }));
    console.log("PASS  head-bucket");
  } catch (error) {
    fail("head-bucket", error);
    return;
  }

  const key = objectKey("cwb-s3-test.png");
  const url = publicUrlForKey(key);
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: env.AWS_S3_BUCKET,
        Key: key,
        Body: png,
        ContentType: "image/png",
        CacheControl: "public, max-age=31536000, immutable",
        ServerSideEncryption: "AES256",
      })
    );
    console.log(`PASS  put-object  ${key}`);
  } catch (error) {
    fail("put-object", error);
    return;
  }

  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }));
    console.log(`PASS  head-object  type=${head.ContentType} size=${head.ContentLength} sse=${head.ServerSideEncryption}`);
  } catch (error) {
    fail("head-object", error);
  }

  try {
    const got = await client.send(new GetObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }));
    const bytes = await got.Body.transformToByteArray();
    console.log(`PASS  get-object  bytes=${bytes.length} match=${Buffer.from(bytes).equals(png)}`);
  } catch (error) {
    fail("get-object", error);
  }

  console.log(`url  ${url}`);
  try {
    const res = await fetch(url);
    if (res.ok) {
      console.log(`PASS  public-get  status=${res.status}`);
    } else {
      console.log(`WARN  public-get  status=${res.status} (IAM upload works; browsers cannot read this URL yet)`);
    }
  } catch (error) {
    console.log(`WARN  public-get  ${error.message}`);
  }

  try {
    await client.send(new DeleteObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }));
    console.log("PASS  delete-object (direct test file removed)");
  } catch (error) {
    fail("delete-object", error);
  }

  try {
    const { connectDb, disconnectDb } = require("../src/config/db");
    const { createApp } = require("../src/app");
    const request = require("supertest");
    await connectDb(env.MONGO_URI);
    const app = createApp();
    const login = await request(app)
      .post("/api/v1/auth/mobile/login")
      .set("X-Requested-With", "XMLHttpRequest")
      .send({ email: env.SUPERADMIN_EMAIL, password: env.SUPERADMIN_PASSWORD });
    if (login.status !== 200 || !login.body.data?.token) {
      throw new Error(`login ${login.status} ${login.body?.message || ""}`);
    }
    const uploaded = await request(app)
      .post("/api/v1/captain/uploads")
      .set("Authorization", `Bearer ${login.body.data.token}`)
      .set("X-Requested-With", "XMLHttpRequest")
      .attach("file", png, { filename: "cwb-s3-api.png", contentType: "image/png" });
    console.log(`api-upload  status=${uploaded.status} url=${uploaded.body?.data?.url || uploaded.body?.message || ""}`);
    if (uploaded.status !== 201) throw new Error(uploaded.body?.message || `HTTP ${uploaded.status}`);
    const apiUrl = uploaded.body.data.url;
    if (!apiUrl.includes("amazonaws.com") && !apiUrl.includes(env.AWS_S3_BUCKET)) {
      throw new Error(`expected S3 URL, got ${apiUrl}`);
    }
    console.log("PASS  captain /uploads returns S3 URL");
    const apiKey = decodeURIComponent(new URL(apiUrl).pathname.replace(/^\//, ""));
    await client.send(new DeleteObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: apiKey }));
    console.log("PASS  delete-object (api test file removed)");
    await disconnectDb();
  } catch (error) {
    fail("api-upload", error);
    try {
      const { disconnectDb } = require("../src/config/db");
      await disconnectDb();
    } catch {
      /* ignore */
    }
  }
})();
