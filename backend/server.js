require("dotenv").config();

const express = require("express");
const multer = require("multer");
const nodemailer = require("nodemailer");
const cors = require("cors");
const path = require("path");
const fs = require("fs/promises");

const {
  createFolder,
  uploadFile,
  makePublic
} = require("./googleDrive");
const { runtime } = require("./config/runtime");
const { processSubmission } = require("./services/documentProcessor");
const { prepareUploadedFiles } = require("./services/filePreparation");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const frontendDir = path.join(__dirname, "..", "frontend");

const uploadsDir = path.join(__dirname, "uploads");
fs.mkdir(uploadsDir, { recursive: true }).catch((error) => {
  console.error("Failed to ensure uploads directory exists:", error);
});


// ===== FILE STORAGE =====
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + "-" + file.originalname);
  },
});

const upload = multer({ storage });

// ===== FILE FIELDS =====
const uploadFields = upload.any();

function hasValue(value) {
  return Boolean(String(value || "").trim());
}

function getServiceHealth() {
  const driveConfigured =
    hasValue(process.env.GOOGLE_CLIENT_ID) &&
    hasValue(process.env.GOOGLE_CLIENT_SECRET) &&
    hasValue(process.env.GOOGLE_REDIRECT_URI) &&
    hasValue(process.env.GOOGLE_REFRESH_TOKEN);

  const emailConfigured =
    hasValue(process.env.EMAIL_USER) &&
    hasValue(process.env.EMAIL_PASS);

  const reviewConfigured =
    emailConfigured && hasValue(process.env.REVIEW_EMAIL || process.env.EMAIL_USER);

  const cloudOcrConfigured =
    !runtime.enableCloudOcr ||
    (runtime.cloudOcrProvider === "google" && hasValue(process.env.GOOGLE_CLOUD_VISION_KEYFILE)) ||
    (runtime.cloudOcrProvider === "ocrspace" && hasValue(process.env.OCR_SPACE_API_KEY));

  return {
    mode: runtime.isLocalTestMode ? "LOCAL_TEST" : "LIVE",
    features: {
      driveUpload: {
        enabled: runtime.enableDriveUpload,
        configured: driveConfigured,
        ready: !runtime.enableDriveUpload || driveConfigured,
      },
      submissionEmail: {
        enabled: runtime.enableSubmissionEmail,
        configured: emailConfigured,
        ready: !runtime.enableSubmissionEmail || emailConfigured,
      },
      reviewEmail: {
        enabled: runtime.enableReviewEmail,
        configured: reviewConfigured,
        ready: !runtime.enableReviewEmail || reviewConfigured,
      },
      ocrFallback: {
        enabled: runtime.enableOcrFallback,
        configured: true,
        ready: true,
      },
      cloudOcr: {
        enabled: runtime.enableCloudOcr,
        configured: cloudOcrConfigured,
        provider: runtime.cloudOcrProvider,
        ready: !runtime.enableCloudOcr || cloudOcrConfigured,
      },
    },
  };
}

function logStartupWarnings() {
  const health = getServiceHealth();

  Object.entries(health.features).forEach(([serviceName, details]) => {
    if (details.enabled && !details.ready) {
      console.warn(`[WARN] ${serviceName} is enabled but not fully configured.`);
    }
  });
}

app.use(express.static(frontendDir));

app.get("/", (req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});

// ===== EMAIL SETUP =====
const transporter = runtime.isLocalTestMode
  ? {
      async sendMail(payload) {
        console.log(`[LOCAL TEST] Email skipped: ${payload.subject}`);
        return { accepted: [payload.to] };
      },
    }
  : nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });

// ===== API =====
app.post("/submit", uploadFields, async (req, res) => {
  try {
    const preparedFiles = await prepareUploadedFiles(req.files || []);
    const body = req.body || {};
    const {
      name,
      phone,
      email,
      constitution,
      vendorType,
      product,
      hsn,
      geoAddress,
      geoLatitude,
      geoLongitude,
      geoMapsUrl,
      geoCapturedAt,
    } = body;
    const submission = {
      name,
      phone,
      email,
      constitution,
      vendorType,
      product,
      hsn,
      geoAddress,
      geoLatitude,
      geoLongitude,
      geoMapsUrl,
      geoCapturedAt,
    };

    let folderLink = "Not uploaded to Google Drive";

    if (runtime.enableDriveUpload) {
      try {
        const folderId = await createFolder(
          `${name}_${constitution}_${vendorType}_${Date.now()}`
        );

        if (preparedFiles.length) {
          for (const file of preparedFiles) {
            const extension = path.extname(file.originalname || "") || "";
            const cleanName = `${file.fieldname}${extension}`;

            await uploadFile(
              {
                ...file,
                originalname: cleanName,
              },
              folderId
            );
          }
        }

        folderLink = await makePublic(folderId);
      } catch (driveError) {
        folderLink = "Google Drive upload failed";
        console.error("Google Drive upload failed:", driveError);
      }
    } else {
      console.log("[LOCAL TEST] Drive upload skipped.");
    }

    if (runtime.enableSubmissionEmail) {
      try {
        await transporter.sendMail({
          from: process.env.EMAIL_USER,
          to: process.env.EMAIL_USER,
          subject: "New Vendor Submission",
          text: `
Name: ${name}
Phone: ${phone}
Email: ${email}
Constitution: ${constitution}
Vendor Type: ${vendorType}
Product: ${product}
HSN: ${hsn}
Geo Address: ${geoAddress || "-"}
Geo Latitude: ${geoLatitude || "-"}
Geo Longitude: ${geoLongitude || "-"}
Geo Captured At: ${geoCapturedAt || "-"}
Google Maps Link: ${geoMapsUrl || "-"}

Drive Folder:
${folderLink}
        `,
        });
      } catch (emailError) {
        console.error("Submission email failed:", emailError);
      }
    } else {
      console.log("[LOCAL TEST] Submission email skipped.");
    }

    res.json({ success: true });

    processSubmission({
      submission,
      files: preparedFiles,
      transporter,
      driveFolderLink: folderLink,
    }).catch((error) => {
      console.error("Background document processing failed:", error);
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false });
  }
});

// ===== FACE COMPARISON ROUTE =====
const { compareFaces } = require("./services/faceComparison");
const faceUpload = multer({ storage }).fields([
  { name: "face1", maxCount: 1 },
  { name: "face2", maxCount: 1 },
]);

app.post("/compare-faces", faceUpload, async (req, res) => {
  try {
    const f1 = req.files?.face1?.[0];
    const f2 = req.files?.face2?.[0];

    if (!f1 || !f2) {
      return res.status(400).json({ success: false, error: "Two images are required." });
    }

    const result = await compareFaces(f1.path, f2.path);

    // Clean up temp files
    fs.unlink(f1.path).catch(() => {});
    fs.unlink(f2.path).catch(() => {});

    res.json({ success: true, ...result });
  } catch (err) {
    console.error("Face comparison error:", err);
    res.status(500).json({ success: false, error: "Internal server error during face comparison." });
  }
});




// ===== START SERVER =====
app.listen(5000, () => {
  console.log(
    `Mode: ${runtime.isLocalTestMode ? "LOCAL_TEST" : "LIVE"} | Drive: ${
      runtime.enableDriveUpload ? "on" : "off"
    } | Submission email: ${runtime.enableSubmissionEmail ? "on" : "off"} | Review email: ${
      runtime.enableReviewEmail ? "on" : "off"
    }`
  );
  console.log("Server running at http://localhost:5000");
  logStartupWarnings();
});
