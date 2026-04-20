const fs = require("fs/promises");
const path = require("path");
const { readDocument } = require("./pdfReader");
const { validateSubmission } = require("./validation");
const { generateIssueReport } = require("./reportGenerator");
const { compareGeoTagToDocuments } = require("./faceComparison");
const { runtime } = require("../config/runtime");

// ── Run face comparisons between geo tag photo and identity docs ──
async function runFaceComparisons(files) {
  const geoTagFile = files.find((f) => f.fieldname === "geo_tag_photo");

  if (!geoTagFile) {
    return null; // no geo tag photo uploaded — skip silently
  }

  const identityFiles = [];

  const aadhaarFile = files.find((f) => f.fieldname && f.fieldname.includes("aadhar"));
  if (aadhaarFile) {
    identityFiles.push({ file: aadhaarFile, label: "Aadhaar" });
  }

  const panFile = files.find(
    (f) => f.fieldname && (
      f.fieldname === "pan" ||
      f.fieldname.startsWith("pan_") ||
      f.fieldname.endsWith("_pan") ||
      f.fieldname.includes("_pan_")
    )
  );
  if (panFile) {
    identityFiles.push({ file: panFile, label: "PAN" });
  }

  if (!identityFiles.length) {
    return null; // nothing to compare against
  }

  try {
    const results = await compareGeoTagToDocuments(geoTagFile, identityFiles);
    return results;
  } catch (err) {
    console.warn("[FaceComparison] Comparison failed:", err.message);
    return null;
  }
}

async function processSubmission({ submission, files, transporter, driveFolderLink }) {
  const reviewedDocuments = await Promise.all(files.map((file) => readDocument(file)));

  // Run face comparison in parallel with validation — they don't depend on each other
  const [faceResults] = await Promise.all([
    runFaceComparisons(files),
  ]);

  const validation = validateSubmission(submission, reviewedDocuments, faceResults);

  if (!validation.issues.length) {
    return {
      sent: false,
      reason: "No issues detected",
      validation,
    };
  }

  const reportsDir = path.join(__dirname, "..", "reports");
  await fs.mkdir(reportsDir, { recursive: true });

  const reportPath = await generateIssueReport({
    submission,
    validation,
    outputDir: reportsDir,
  });

  const reviewRecipient = process.env.REVIEW_EMAIL || process.env.EMAIL_USER;

  if (runtime.enableReviewEmail) {
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: reviewRecipient,
      subject: `Vendor Submission Issues - ${submission.name || "Unknown Vendor"}`,
      text: [
        "The vendor submission review engine detected issues.",
        "",
        `Vendor: ${submission.name || "-"}`,
        `Email: ${submission.email || "-"}`,
        `Phone: ${submission.phone || "-"}`,
        `Constitution: ${submission.constitution || "-"}`,
        `Vendor Type: ${submission.vendorType || "-"}`,
        `Product: ${submission.product || "-"}`,
        `Geo Address: ${submission.geoAddress || "-"}`,
        `Geo Coordinates: ${submission.geoLatitude || "-"}, ${submission.geoLongitude || "-"}`,
        `Geo Captured At: ${submission.geoCapturedAt || "-"}`,
        `Google Maps Link: ${submission.geoMapsUrl || "-"}`,
        "",
        `Drive Folder: ${driveFolderLink || "Not available"}`,
        `Detected Issues: ${validation.issues.length}`,
        "",
        "See the attached PDF report for details.",
      ].join("\n"),
      attachments: [
        {
          filename: path.basename(reportPath),
          path: reportPath,
        },
      ],
    });
  } else {
    console.log(`[LOCAL TEST] Review email skipped. Report saved at: ${reportPath}`);
  }

  return {
    sent: runtime.enableReviewEmail,
    reportPath,
    validation,
  };
}

module.exports = {
  processSubmission,
};
