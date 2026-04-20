const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");

const COLORS = {
  ink: "#14213d",
  muted: "#6b7280",
  border: "#dbe3ef",
  surface: "#f8fbff",
  surfaceStrong: "#eef4ff",
  success: "#0f9d58",
  successSoft: "#e9f8ef",
  warning: "#f59e0b",
  warningSoft: "#fff5dd",
  danger: "#dc2626",
  dangerSoft: "#feecec",
  info: "#2563eb",
  infoSoft: "#eaf2ff",
  purple: "#7c3aed",
};

function formatLabel(key) {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function safeText(value) {
  if (value === null || value === undefined || value === "") {
    return "Not available";
  }

  if (typeof value === "number") {
    return String(value);
  }

  return String(value).replace(/\s+/g, " ").trim() || "Not available";
}

function statusLabel(status) {
  return status === "clear" ? "Looks Good" : "Needs Review";
}

function checkStatusColors(passed) {
  return passed
    ? { fill: COLORS.successSoft, stroke: "#b7e4c7", text: COLORS.success }
    : { fill: COLORS.dangerSoft, stroke: "#f3b0b0", text: COLORS.danger };
}

function issueSeverityColors(severity) {
  if (severity === "high") {
    return { fill: COLORS.dangerSoft, stroke: "#f3b0b0", text: COLORS.danger };
  }

  if (severity === "medium") {
    return { fill: COLORS.warningSoft, stroke: "#f2d38a", text: "#9a6700" };
  }

  return { fill: COLORS.infoSoft, stroke: "#bfd4ff", text: COLORS.info };
}

function ensureSpace(doc, requiredHeight = 24) {
  const bottomLimit = doc.page.height - doc.page.margins.bottom;
  if (doc.y + requiredHeight > bottomLimit) {
    doc.addPage();
  }
}

function drawRoundedCard(doc, { x, y, width, height, fill, stroke, radius = 12 }) {
  doc.save();
  doc.roundedRect(x, y, width, height, radius);
  if (fill) {
    doc.fillAndStroke(fill, stroke || fill);
  } else {
    doc.stroke(stroke || COLORS.border);
  }
  doc.restore();
}

function drawSectionTitle(doc, title, subtitle) {
  ensureSpace(doc, 48);
  doc.moveDown(0.6);
  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(14).text(title);
  if (subtitle) {
    doc.moveDown(0.15);
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9.5).text(subtitle);
  }
  doc.moveDown(0.5);
}

function drawKeyValueGrid(doc, title, entries, columns = 2) {
  const printable = entries.filter((entry) => entry && entry.value !== undefined);
  if (!printable.length) {
    return;
  }

  if (title) {
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(10).text(title);
    doc.moveDown(0.35);
  }

  const gap = 12;
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const columnWidth = (contentWidth - gap * (columns - 1)) / columns;
  let index = 0;

  while (index < printable.length) {
    const row = printable.slice(index, index + columns);
    const heights = row.map((entry) => {
      const labelHeight = doc.heightOfString(entry.label, {
        width: columnWidth - 22,
        align: "left",
      });
      const valueHeight = doc.heightOfString(safeText(entry.value), {
        width: columnWidth - 22,
        align: "left",
      });
      return Math.max(58, 20 + labelHeight + valueHeight);
    });
    const rowHeight = Math.max(...heights);

    ensureSpace(doc, rowHeight + 10);
    const y = doc.y;

    row.forEach((entry, columnIndex) => {
      const x = doc.page.margins.left + columnIndex * (columnWidth + gap);
      drawRoundedCard(doc, {
        x,
        y,
        width: columnWidth,
        height: rowHeight,
        fill: COLORS.surface,
        stroke: COLORS.border,
      });

      doc
        .fillColor(COLORS.info)
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .text(entry.label.toUpperCase(), x + 11, y + 10, {
          width: columnWidth - 22,
        });

      doc
        .fillColor(COLORS.ink)
        .font("Helvetica")
        .fontSize(10)
        .text(safeText(entry.value), x + 11, y + 24, {
          width: columnWidth - 22,
        });
    });

    doc.y = y + rowHeight + 10;
    index += columns;
  }
}

function drawHeader(doc, submission, validation) {
  const x = doc.page.margins.left;
  const y = doc.y;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  drawRoundedCard(doc, {
    x,
    y,
    width,
    height: 112,
    fill: COLORS.surfaceStrong,
    stroke: "#cbdafc",
    radius: 18,
  });

  doc
    .fillColor(COLORS.info)
    .font("Helvetica-Bold")
    .fontSize(9)
    .text("VENDOR REVIEW REPORT", x + 18, y + 16);

  doc
    .fillColor(COLORS.ink)
    .font("Helvetica-Bold")
    .fontSize(22)
    .text("Submission Quality Summary", x + 18, y + 30);

  doc
    .fillColor(COLORS.muted)
    .font("Helvetica")
    .fontSize(10)
    .text(
      `Prepared for ${safeText(submission.name)} on ${new Date().toLocaleString("en-IN")}`,
      x + 18,
      y + 58,
      { width: width - 180 }
    );

  const statusColors = validation.status === "clear"
    ? { fill: COLORS.successSoft, stroke: "#b7e4c7", text: COLORS.success }
    : { fill: COLORS.warningSoft, stroke: "#f2d38a", text: "#9a6700" };

  drawRoundedCard(doc, {
    x: x + width - 160,
    y: y + 18,
    width: 140,
    height: 34,
    fill: statusColors.fill,
    stroke: statusColors.stroke,
    radius: 16,
  });

  doc
    .fillColor(statusColors.text)
    .font("Helvetica-Bold")
    .fontSize(11)
    .text(statusLabel(validation.status), x + width - 160, y + 29, {
      width: 140,
      align: "center",
    });

  doc.y = y + 126;
}

function drawSummaryCards(doc, validation) {
  const checks = validation.validationChecks || [];
  const passedChecks = checks.filter((check) => check.passed).length;
  const failedChecks = checks.length - passedChecks;
  const cards = [
    {
      label: "Uploaded Documents",
      value: validation.summary.totalDocuments,
      fill: COLORS.infoSoft,
      stroke: "#bfd4ff",
      text: COLORS.info,
    },
    {
      label: "Readable Files",
      value: validation.summary.readableDocuments,
      fill: COLORS.successSoft,
      stroke: "#b7e4c7",
      text: COLORS.success,
    },
    {
      label: "Validation Checks Passed",
      value: `${passedChecks}/${checks.length || 0}`,
      fill: COLORS.surfaceStrong,
      stroke: "#d8e5ff",
      text: COLORS.purple,
    },
    {
      label: "Open Issues",
      value: validation.issues.length,
      fill: validation.issues.length ? COLORS.dangerSoft : COLORS.successSoft,
      stroke: validation.issues.length ? "#f3b0b0" : "#b7e4c7",
      text: validation.issues.length ? COLORS.danger : COLORS.success,
    },
  ];

  const gap = 12;
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const cardWidth = (contentWidth - gap * 3) / 4;
  const y = doc.y;

  ensureSpace(doc, 82);

  cards.forEach((card, index) => {
    const x = doc.page.margins.left + index * (cardWidth + gap);
    drawRoundedCard(doc, {
      x,
      y,
      width: cardWidth,
      height: 72,
      fill: card.fill,
      stroke: card.stroke,
      radius: 16,
    });

    doc
      .fillColor(card.text)
      .font("Helvetica-Bold")
      .fontSize(9)
      .text(card.label.toUpperCase(), x + 12, y + 12, { width: cardWidth - 24 });

    doc
      .fillColor(COLORS.ink)
      .font("Helvetica-Bold")
      .fontSize(21)
      .text(String(card.value), x + 12, y + 34, { width: cardWidth - 24 });
  });

  doc.y = y + 84;
}

function drawDocumentCards(doc, documents) {
  documents.forEach((document, index) => {
    const hasData =
      Object.values(document.identifiers || {}).some(Boolean) ||
      Object.entries(document.extractedData || {}).some(
        ([, value]) => value && typeof value !== "object"
      );

    const statusColors = document.extractionStatus === "success"
      ? { fill: COLORS.successSoft, stroke: "#b7e4c7", text: COLORS.success }
      : { fill: COLORS.warningSoft, stroke: "#f2d38a", text: "#9a6700" };

    const rows = [];
    Object.entries(document.identifiers || {}).forEach(([key, value]) => {
      if (value) {
        rows.push({ label: formatLabel(key), value });
      }
    });
    Object.entries(document.extractedData || {}).forEach(([key, value]) => {
      if (!value || (typeof value === "object" && !Array.isArray(value))) {
        return;
      }
      rows.push({ label: formatLabel(key), value });
    });

    const columns = 2;
    const rowCount = rows.length ? Math.ceil(rows.length / columns) : 1;
    const cardHeight = Math.max(86, 64 + rowCount * 34);
    ensureSpace(doc, cardHeight + 16);

    const x = doc.page.margins.left;
    const y = doc.y;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawRoundedCard(doc, {
      x,
      y,
      width,
      height: cardHeight,
      fill: "#ffffff",
      stroke: COLORS.border,
      radius: 14,
    });

    doc
      .fillColor(COLORS.ink)
      .font("Helvetica-Bold")
      .fontSize(11)
      .text(`${index + 1}. ${formatLabel(document.key)}`, x + 14, y + 14, {
        width: width - 160,
      });

    doc
      .fillColor(COLORS.muted)
      .font("Helvetica")
      .fontSize(9)
      .text(safeText(document.originalname), x + 14, y + 30, { width: width - 160 });

    drawRoundedCard(doc, {
      x: x + width - 118,
      y: y + 14,
      width: 100,
      height: 24,
      fill: statusColors.fill,
      stroke: statusColors.stroke,
      radius: 12,
    });

    doc
      .fillColor(statusColors.text)
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .text(document.extractionStatus.toUpperCase(), x + width - 118, y + 22, {
        width: 100,
        align: "center",
      });

    if (!hasData) {
      doc
        .fillColor(COLORS.muted)
        .font("Helvetica")
        .fontSize(10)
        .text("No useful fields were extracted from this document.", x + 14, y + 52);
    } else {
      const contentWidth = width - 28;
      const gap = 12;
      const colWidth = (contentWidth - gap) / 2;
      rows.forEach((row, rowIndex) => {
        const col = rowIndex % 2;
        const line = Math.floor(rowIndex / 2);
        const itemX = x + 14 + col * (colWidth + gap);
        const itemY = y + 52 + line * 30;

        doc
          .fillColor(COLORS.info)
          .font("Helvetica-Bold")
          .fontSize(8)
          .text(row.label.toUpperCase(), itemX, itemY, { width: colWidth });

        doc
          .fillColor(COLORS.ink)
          .font("Helvetica")
          .fontSize(9.5)
          .text(safeText(row.value), itemX, itemY + 10, { width: colWidth });
      });
    }

    if (document.extractionError) {
      doc
        .fillColor(COLORS.warning)
        .font("Helvetica")
        .fontSize(8.5)
        .text(`Note: ${safeText(document.extractionError)}`, x + 14, y + cardHeight - 18, {
          width: width - 28,
        });
    }

    doc.y = y + cardHeight + 12;
  });
}

function drawValidationCards(doc, checks) {
  if (!checks || !checks.length) {
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(10).text("No cross-document checks were run.");
    return;
  }

  checks.forEach((check) => {
    const colors = checkStatusColors(check.passed);
    const y = doc.y;
    const x = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const valueWidth = (width - 54) / 2;
    const expectedHeight = doc.heightOfString(safeText(check.expected), { width: valueWidth });
    const actualHeight = doc.heightOfString(safeText(check.actual), { width: valueWidth });
    const cardHeight = Math.max(72, 52 + Math.max(expectedHeight, actualHeight));

    ensureSpace(doc, cardHeight + 12);

    drawRoundedCard(doc, {
      x,
      y,
      width,
      height: cardHeight,
      fill: "#ffffff",
      stroke: colors.stroke,
      radius: 14,
    });

    drawRoundedCard(doc, {
      x: x + 14,
      y: y + 14,
      width: 56,
      height: 22,
      fill: colors.fill,
      stroke: colors.stroke,
      radius: 11,
    });

    doc
      .fillColor(colors.text)
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .text(check.passed ? "PASS" : "REVIEW", x + 14, y + 21, { width: 56, align: "center" });

    doc
      .fillColor(COLORS.ink)
      .font("Helvetica-Bold")
      .fontSize(10.5)
      .text(check.title, x + 80, y + 16, { width: width - 94 });

    doc
      .fillColor(COLORS.info)
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("Expected".toUpperCase(), x + 14, y + 44, { width: valueWidth });
    doc
      .fillColor(COLORS.ink)
      .font("Helvetica")
      .fontSize(9.5)
      .text(safeText(check.expected), x + 14, y + 56, { width: valueWidth });

    doc
      .fillColor(COLORS.info)
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("Actual".toUpperCase(), x + 28 + valueWidth, y + 44, { width: valueWidth });
    doc
      .fillColor(COLORS.ink)
      .font("Helvetica")
      .fontSize(9.5)
      .text(safeText(check.actual), x + 28 + valueWidth, y + 56, { width: valueWidth });

    doc.y = y + cardHeight + 10;
  });
}

function drawIssueCards(doc, issues) {
  if (!issues.length) {
    drawRoundedCard(doc, {
      x: doc.page.margins.left,
      y: doc.y,
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
      height: 50,
      fill: COLORS.successSoft,
      stroke: "#b7e4c7",
      radius: 14,
    });
    doc
      .fillColor(COLORS.success)
      .font("Helvetica-Bold")
      .fontSize(11)
      .text("No issues detected. This submission looks healthy.", doc.page.margins.left + 16, doc.y + 18);
    doc.y += 62;
    return;
  }

  issues.forEach((issue, index) => {
    const colors = issueSeverityColors(issue.severity);
    const x = doc.page.margins.left;
    const y = doc.y;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const detailHeight = doc.heightOfString(safeText(issue.detail), { width: width - 32 });
    const cardHeight = Math.max(68, 50 + detailHeight);

    ensureSpace(doc, cardHeight + 12);

    drawRoundedCard(doc, {
      x,
      y,
      width,
      height: cardHeight,
      fill: colors.fill,
      stroke: colors.stroke,
      radius: 14,
    });

    drawRoundedCard(doc, {
      x: x + 14,
      y: y + 14,
      width: 72,
      height: 22,
      fill: "#ffffff",
      stroke: colors.stroke,
      radius: 11,
    });

    doc
      .fillColor(colors.text)
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .text(issue.severity.toUpperCase(), x + 14, y + 21, { width: 72, align: "center" });

    doc
      .fillColor(COLORS.ink)
      .font("Helvetica-Bold")
      .fontSize(10.5)
      .text(`${index + 1}. ${issue.title}`, x + 96, y + 16, { width: width - 110 });

    doc
      .fillColor(COLORS.ink)
      .font("Helvetica")
      .fontSize(9.5)
      .text(safeText(issue.detail), x + 14, y + 44, { width: width - 28 });

    doc.y = y + cardHeight + 10;
  });
}

function computeAccuracy(validation) {
  const summary = validation.summary || {};
  const checks = validation.validationChecks || [];
  const readableRatio = summary.totalDocuments
    ? summary.readableDocuments / Math.max(summary.totalDocuments, 1)
    : 1;
  const passedRatio = checks.length
    ? checks.filter((check) => check.passed).length / checks.length
    : 1;
  const penalty = Math.min((validation.issues || []).length * 0.03, 0.35);
  const score = Math.max(0, Math.min(100, Math.round((readableRatio * 0.45 + passedRatio * 0.55 - penalty) * 100)));

  let label = "High confidence";
  if (score < 80) label = "Moderate confidence";
  if (score < 60) label = "Needs manual review";

  return { score, label };
}

function drawAccuracyMeter(doc, validation) {
  const { score, label } = computeAccuracy(validation);
  const x = doc.page.margins.left;
  const y = doc.y;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  ensureSpace(doc, 92);
  drawRoundedCard(doc, {
    x,
    y,
    width,
    height: 82,
    fill: COLORS.surfaceStrong,
    stroke: "#d8e5ff",
    radius: 16,
  });

  doc
    .fillColor(COLORS.ink)
    .font("Helvetica-Bold")
    .fontSize(12)
    .text("Report Accuracy Meter", x + 16, y + 14);

  doc
    .fillColor(COLORS.muted)
    .font("Helvetica")
    .fontSize(9.5)
    .text(
      "This score estimates how reliable the extracted result is based on readable files, passed validations, and open issues.",
      x + 16,
      y + 30,
      { width: width - 32 }
    );

  const barX = x + 16;
  const barY = y + 58;
  const barWidth = width - 140;
  const barHeight = 12;

  drawRoundedCard(doc, {
    x: barX,
    y: barY,
    width: barWidth,
    height: barHeight,
    fill: "#ffffff",
    stroke: "#d8e5ff",
    radius: 6,
  });

  const fillWidth = Math.max(10, (barWidth * score) / 100);
  drawRoundedCard(doc, {
    x: barX,
    y: barY,
    width: fillWidth,
    height: barHeight,
    fill: score >= 80 ? COLORS.success : score >= 60 ? COLORS.warning : COLORS.danger,
    stroke: score >= 80 ? COLORS.success : score >= 60 ? COLORS.warning : COLORS.danger,
    radius: 6,
  });

  doc
    .fillColor(COLORS.ink)
    .font("Helvetica-Bold")
    .fontSize(20)
    .text(`${score}%`, x + width - 100, y + 18, { width: 84, align: "right" });

  doc
    .fillColor(COLORS.muted)
    .font("Helvetica")
    .fontSize(9)
    .text(label, x + width - 110, y + 42, { width: 94, align: "right" });

  doc.y = y + 96;
}

function generateIssueReport({ submission, validation, outputDir }) {
  return new Promise((resolve, reject) => {
    const fileName = `issue-report-${Date.now()}.pdf`;
    const outputPath = path.join(outputDir, fileName);

    const doc = new PDFDocument({
      margin: 36,
      size: "A4",
      bufferPages: true,
      autoFirstPage: true,
    });
    const stream = fs.createWriteStream(outputPath);

    doc.pipe(stream);

    drawHeader(doc, submission, validation);
    drawSummaryCards(doc, validation);

    drawSectionTitle(doc, "Submission Details", "Basic form details captured during upload.");
    drawKeyValueGrid(doc, null, [
      { label: "Full Name", value: submission.name },
      { label: "Phone Number", value: submission.phone },
      { label: "Email Address", value: submission.email },
      { label: "Constitution", value: submission.constitution },
      { label: "Vendor Type", value: submission.vendorType },
      { label: "Product", value: submission.product },
      { label: "HSN Code", value: submission.hsn },
      { label: "Geo Address", value: submission.geoAddress },
      { label: "Geo Latitude", value: submission.geoLatitude },
      { label: "Geo Longitude", value: submission.geoLongitude },
      { label: "Captured At", value: submission.geoCapturedAt },
      { label: "Google Maps Link", value: submission.geoMapsUrl },
    ]);

    drawSectionTitle(doc, "Extracted Document Data", "Fields recovered from each uploaded file.");
    drawDocumentCards(doc, validation.extractedDocuments || []);

    drawSectionTitle(doc, "Validation Review", "Friendly comparison of the most important cross-checks.");
    drawValidationCards(doc, validation.validationChecks || []);

    drawSectionTitle(doc, "Open Issues", "These points likely need manual attention before final approval.");
    drawIssueCards(doc, validation.issues || []);

    drawSectionTitle(doc, "Accuracy Summary", "A quick confidence view for this report.");
    drawAccuracyMeter(doc, validation);

    const pageRange = doc.bufferedPageRange();
    for (let i = 0; i < pageRange.count; i += 1) {
      doc.switchToPage(i);
      doc
        .fillColor(COLORS.muted)
        .font("Helvetica")
        .fontSize(8.5)
        .text(
          `Vendor Review Report  •  Page ${i + 1} of ${pageRange.count}`,
          doc.page.margins.left,
          doc.page.height - 24,
          {
            width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
            align: "center",
          }
        );
    }

    doc.end();

    stream.on("finish", () => resolve(outputPath));
    stream.on("error", reject);
  });
}

module.exports = {
  generateIssueReport,
};
