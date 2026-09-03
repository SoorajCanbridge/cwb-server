const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
const env = require("../config/env");
const ApiError = require("./ApiError");
const logger = require("../config/logger");

function s3Enabled() {
  return Boolean(env.AWS_S3_BUCKET);
}

function safeExt(originalname) {
  const ext = path.extname(originalname || "").toLowerCase();
  return /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : ".jpg";
}

function objectKey(originalname) {
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const name = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${safeExt(originalname)}`;
  const prefix = env.AWS_S3_PREFIX || "uploads";
  return `${prefix}/${now.getUTCFullYear()}/${month}/${name}`;
}

function publicUrlForKey(key) {
  if (env.AWS_S3_PUBLIC_URL) return `${env.AWS_S3_PUBLIC_URL}/${key}`;
  const bucket = env.AWS_S3_BUCKET;
  const region = env.AWS_REGION || "ap-south-1";
  if (region === "us-east-1") return `https://${bucket}.s3.amazonaws.com/${key}`;
  return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
}

let client;
function s3() {
  if (!client) {
    const credentials =
      env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
        ? { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY }
        : undefined;
    client = new S3Client({ region: env.AWS_REGION, credentials });
  }
  return client;
}

function s3Storage() {
  return {
    _handleFile(req, file, cb) {
      const chunks = [];
      file.stream.on("data", (chunk) => chunks.push(chunk));
      file.stream.on("error", cb);
      file.stream.on("end", async () => {
        try {
          const body = Buffer.concat(chunks);
          const key = objectKey(file.originalname);
          await s3().send(
            new PutObjectCommand({
              Bucket: env.AWS_S3_BUCKET,
              Key: key,
              Body: body,
              ContentType: file.mimetype || "application/octet-stream",
              CacheControl: "public, max-age=31536000, immutable",
              ServerSideEncryption: "AES256",
            })
          );
          const location = publicUrlForKey(key);
          logger.info({ key, bucket: env.AWS_S3_BUCKET }, "Uploaded file to S3");
          cb(null, { key, filename: path.basename(key), size: body.length, location });
        } catch (error) {
          logger.error({ err: error }, "S3 upload failed");
          cb(error);
        }
      });
    },
    _removeFile(req, file, cb) {
      cb(null);
    },
  };
}

if (!s3Enabled()) {
  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
}

const storage = s3Enabled()
  ? s3Storage()
  : multer.diskStorage({
      destination: env.UPLOAD_DIR,
      filename(req, file, cb) {
        cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${safeExt(file.originalname)}`);
      },
    });

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    if (!/^(image\/|video\/mp4)/.test(file.mimetype || "")) {
      return cb(ApiError.validation({ file: "Only images and MP4 video are allowed" }));
    }
    return cb(null, true);
  },
});

function fileUrl(req, fileOrName) {
  if (fileOrName && typeof fileOrName === "object") {
    if (fileOrName.location) return fileOrName.location;
    fileOrName = fileOrName.filename;
  }
  return `${req.protocol}://${req.get("host")}/uploads/${fileOrName}`;
}

module.exports = { upload, fileUrl, s3Enabled, objectKey, publicUrlForKey };
