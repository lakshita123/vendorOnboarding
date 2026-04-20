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
  successMid: "#bbf7d0",
  warning: "#f59e0b",
  warningSoft: "#fff5dd",
  danger: "#dc2626",
  dangerSoft: "#feecec",
  dangerMid: "#fca5a5",
  info: "#2563eb",
  infoSoft: "#eaf2ff",
  purple: "#7c3aed",
  purpleSoft: "#f3eeff",
  teal: "#0d9488",
  tealSoft: "#e6faf8",
};

function safeDrawCard(doc, cardHeight, drawFn) {
  ensureSpace(doc, cardHeight + 20);

  const startY = doc.y;

  drawFn();

  // 🔥 if overflow happened anyway → retry on new page
  if (doc.y > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
    doc.y = doc.page.margins.top;

    drawFn(); // redraw clean
  }
}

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
  if (typeof value === "number") return String(value);
  return String(value).replace(/\s+/g, " ").trim() || "Not available";
}

function statusLabel(status) {
  return status === "clear" ? "Looks Good" : "Needs Review";
}

function checkStatusColors(passed) {
  return passed
    ? { fill: COLORS.successSoft, stroke: COLORS.successMid, text: COLORS.success }
    : { fill: COLORS.dangerSoft, stroke: COLORS.dangerMid, text: COLORS.danger };
}

function issueSeverityColors(severity) {
  if (severity === "high") {
    return { fill: COLORS.dangerSoft, stroke: COLORS.dangerMid, text: COLORS.danger };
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
    doc.y = doc.page.margins.top;
    return true; // 🔥 tells caller page changed
  }

  return false;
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

// ── Horizontal divider ────────────────────────────────────────────────────────
function drawDivider(doc) {
  const x = doc.page.margins.left;
  const y = doc.y + 6;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  doc.save();
  doc.moveTo(x, y).lineTo(x + width, y).strokeColor(COLORS.border).lineWidth(0.8).stroke();
  doc.restore();
  doc.y = y + 12;
}

// ── Section title with left accent bar ───────────────────────────────────────
function drawSectionTitle(doc, title, subtitle, accentColor) {
  ensureSpace(doc, 52);
  doc.moveDown(0.7);

  const x = doc.page.margins.left;
  const y = doc.y;
  const accent = accentColor || COLORS.info;

  // Left accent bar
  doc.save();
  doc.roundedRect(x, y, 4, subtitle ? 38 : 22, 2).fill(accent);
  doc.restore();

  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(13.5)
    .text(title, x + 14, y);

  if (subtitle) {
    doc.moveDown(0.2);
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9)
      .text(subtitle, x + 14, doc.y, {
        width: doc.page.width - doc.page.margins.left - doc.page.margins.right - 14,
      });
  }

  doc.moveDown(0.6);
}

function drawKeyValueGrid(doc, title, entries, columns = 2) {
  const printable = entries.filter((e) => e && e.value !== undefined);
  if (!printable.length) return;

  if (title) {
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(10).text(title);
    doc.moveDown(0.35);
  }

  const gap = 10;
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const columnWidth = (contentWidth - gap * (columns - 1)) / columns;
  let index = 0;

  while (index < printable.length) {
    const row = printable.slice(index, index + columns);
    const heights = row.map((entry) => {
      const lh = doc.heightOfString(entry.label, { width: columnWidth - 22, align: "left" });
      const vh = doc.heightOfString(safeText(entry.value), { width: columnWidth - 22, align: "left" });
      return Math.max(56, 18 + lh + vh);
    });
    const rowHeight = Math.max(...heights);

    ensureSpace(doc, rowHeight + 10);
    const y = doc.y;

    row.forEach((entry, ci) => {
      const x = doc.page.margins.left + ci * (columnWidth + gap);
      drawRoundedCard(doc, { x, y, width: columnWidth, height: rowHeight, fill: COLORS.surface, stroke: COLORS.border });

      doc.fillColor(COLORS.info).font("Helvetica-Bold").fontSize(8)
        .text(entry.label.toUpperCase(), x + 11, y + 9, { width: columnWidth - 22 });
      doc.fillColor(COLORS.ink).font("Helvetica").fontSize(10)
        .text(safeText(entry.value), x + 11, y + 22, { width: columnWidth - 22 });
    });

    doc.y = y + rowHeight + 10;
    index += columns;
  }
}

// ── Page header ───────────────────────────────────────────────────────────────
function drawHeader(doc, submission, validation) {
  const x = doc.page.margins.left;
  const y = doc.y;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  // Background gradient-like card
  drawRoundedCard(doc, { x, y, width, height: 118, fill: COLORS.surfaceStrong, stroke: "#c5d8fc", radius: 18 });

  // Left accent stripe
  doc.save();
  doc.roundedRect(x, y, 6, 118, 3).fill(COLORS.info);
  doc.restore();

  doc.fillColor(COLORS.info).font("Helvetica-Bold").fontSize(8.5)
    .text("VENDOR REVIEW REPORT", x + 22, y + 16);

  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(20)
    .text("Submission Quality Summary", x + 22, y + 30);

  doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9.5)
    .text(
      `Prepared for ${safeText(submission.name)} · ${new Date().toLocaleString("en-IN")}`,
      x + 22, y + 58, { width: width - 190 }
    );

  doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9)
    .text(
      `${safeText(submission.vendorType)} · ${safeText(submission.constitution)} · ${safeText(submission.product)}`,
      x + 22, y + 76, { width: width - 190 }
    );

  const statusColors = validation.status === "clear"
    ? { fill: COLORS.successSoft, stroke: COLORS.successMid, text: COLORS.success }
    : { fill: COLORS.warningSoft, stroke: "#f2d38a", text: "#9a6700" };

  drawRoundedCard(doc, { x: x + width - 158, y: y + 20, width: 140, height: 34, fill: statusColors.fill, stroke: statusColors.stroke, radius: 16 });
  doc.fillColor(statusColors.text).font("Helvetica-Bold").fontSize(11)
    .text(statusLabel(validation.status), x + width - 158, y + 31, { width: 140, align: "center" });

  doc.y = y + 132;
}

// ── Summary stat cards ────────────────────────────────────────────────────────
function drawSummaryCards(doc, validation) {
  const checks = validation.validationChecks || [];
  const faceChecks = checks.filter((c) => c.isFaceCheck);
  const regularChecks = checks.filter((c) => !c.isFaceCheck);
  const passedRegular = regularChecks.filter((c) => c.passed).length;
  const passedFace = faceChecks.filter((c) => c.passed).length;

  const cards = [
    {
      label: "Documents Uploaded",
      value: validation.summary.totalDocuments,
      fill: COLORS.infoSoft, stroke: "#bfd4ff", text: COLORS.info,
    },
    {
      label: "Readable Files",
      value: validation.summary.readableDocuments,
      fill: COLORS.successSoft, stroke: COLORS.successMid, text: COLORS.success,
    },
    {
      label: "Doc Checks Passed",
      value: `${passedRegular}/${regularChecks.length}`,
      fill: COLORS.purpleSoft, stroke: "#d0bcff", text: COLORS.purple,
    },
    {
      label: "Face Checks",
      value: faceChecks.length
        ? `${passedFace}/${faceChecks.length}`
        : "N/A",
      fill: faceChecks.length && passedFace === faceChecks.length
        ? COLORS.tealSoft
        : faceChecks.length
          ? COLORS.dangerSoft
          : COLORS.surface,
      stroke: faceChecks.length && passedFace === faceChecks.length
        ? "#99e6df"
        : faceChecks.length ? COLORS.dangerMid : COLORS.border,
      text: faceChecks.length && passedFace === faceChecks.length
        ? COLORS.teal
        : faceChecks.length ? COLORS.danger : COLORS.muted,
    },
    {
      label: "Open Issues",
      value: validation.issues.length,
      fill: validation.issues.length ? COLORS.dangerSoft : COLORS.successSoft,
      stroke: validation.issues.length ? COLORS.dangerMid : COLORS.successMid,
      text: validation.issues.length ? COLORS.danger : COLORS.success,
    },
  ];

  const gap = 10;
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const cardWidth = (contentWidth - gap * (cards.length - 1)) / cards.length;
  const y = doc.y;

  ensureSpace(doc, 84);

  cards.forEach((card, i) => {
    const x = doc.page.margins.left + i * (cardWidth + gap);
    drawRoundedCard(doc, { x, y, width: cardWidth, height: 74, fill: card.fill, stroke: card.stroke, radius: 14 });

    doc.fillColor(card.text).font("Helvetica-Bold").fontSize(8)
      .text(card.label.toUpperCase(), x + 10, y + 11, { width: cardWidth - 20 });
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(20)
      .text(String(card.value), x + 10, y + 32, { width: cardWidth - 20 });
  });

  doc.y = y + 88;
}

// ── Extracted document cards ──────────────────────────────────────────────────
function drawDocumentCards(doc, documents) {
  documents.forEach((document, index) => {
    if (document.key === "geo_tag_photo") return; // shown in face section instead

	if (document.key.includes("gstr3b") && index > 1) return;

    const hasData =
      Object.values(document.identifiers || {}).some(Boolean) ||
      Object.entries(document.extractedData || {}).some(([, v]) => v && typeof v !== "object");

    const statusColors = document.extractionStatus === "success"
      ? { fill: COLORS.successSoft, stroke: COLORS.successMid, text: COLORS.success }
      : { fill: COLORS.warningSoft, stroke: "#f2d38a", text: "#9a6700" };

    const rows = [];
    Object.entries(document.identifiers || {}).forEach(([key, value]) => {
      if (value) rows.push({ label: formatLabel(key), value });
    });
    Object.entries(document.extractedData || {}).forEach(([key, value]) => {
      if (!value || (typeof value === "object" && !Array.isArray(value))) return;
      rows.push({ label: formatLabel(key), value });
    });

    const columns = 2;
    const rowCount = rows.length ? Math.ceil(rows.length / columns) : 1;
    const cardHeight = Math.max(90, 66 + rowCount * 32);
    ensureSpace(doc, cardHeight + 16);

    const x = doc.page.margins.left;
    const y = doc.y;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawRoundedCard(doc, { x, y, width, height: cardHeight, fill: "#ffffff", stroke: COLORS.border, radius: 14 });

    // Status dot
    const dotColor = document.extractionStatus === "success" ? COLORS.success : COLORS.warning;
    doc.save().circle(x + 20, y + 20, 5).fill(dotColor).restore();

    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(10.5)
      .text(`${index + 1}. ${formatLabel(document.key)}`, x + 32, y + 13, { width: width - 160 });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8.5)
      .text(safeText(document.originalname), x + 32, y + 28, { width: width - 160 });

    drawRoundedCard(doc, { x: x + width - 116, y: y + 13, width: 98, height: 22, fill: statusColors.fill, stroke: statusColors.stroke, radius: 11 });
    doc.fillColor(statusColors.text).font("Helvetica-Bold").fontSize(8)
      .text(document.extractionStatus.toUpperCase(), x + width - 116, y + 20, { width: 98, align: "center" });

    if (!hasData) {
      doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9.5)
        .text("No useful fields were extracted from this document.", x + 14, y + 54);
    } else {
      const contentWidth = width - 28;
      const colWidth = (contentWidth - 10) / 2;
      rows.forEach((row, ri) => {
        const col = ri % 2;
        const line = Math.floor(ri / 2);
        const itemX = x + 14 + col * (colWidth + 10);
        const itemY = y + 54 + line * 30;
        doc.fillColor(COLORS.info).font("Helvetica-Bold").fontSize(7.5)
          .text(row.label.toUpperCase(), itemX, itemY, { width: colWidth });
        doc.fillColor(COLORS.ink).font("Helvetica").fontSize(9.5)
          .text(safeText(row.value), itemX, itemY + 10, { width: colWidth });
      });
    }

    if (document.extractionError) {
      doc.fillColor(COLORS.warning).font("Helvetica").fontSize(8)
        .text(`Note: ${safeText(document.extractionError)}`, x + 14, y + cardHeight - 18, { width: width - 28 });
    }

    doc.y = y + cardHeight + 12;
  });
}

// ── Validation check cards ────────────────────────────────────────────────────
function drawValidationCards(doc, checks) {
  const regularChecks = (checks || []).filter((c) => !c.isFaceCheck);

  if (!regularChecks.length) {
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(10).text("No cross-document checks were run.");
    return;
  }

  regularChecks.forEach((check) => {
    const colors = checkStatusColors(check.passed);
    const y = doc.y;
    const x = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const valueWidth = (width - 54) / 2;
    const expectedH = doc.heightOfString(safeText(check.expected), { width: valueWidth });
    const actualH = doc.heightOfString(safeText(check.actual), { width: valueWidth });
    const contentHeight = Math.max(expectedH, actualH);

	// 🔥 add extra buffer (very important)
	const cardHeight = Math.max(140, 100 + contentHeight);

    ensureSpace(doc, cardHeight + 30);

    drawRoundedCard(doc, { x, y, width, height: cardHeight, fill: "#ffffff", stroke: colors.stroke, radius: 14 });

    drawRoundedCard(doc, { x: x + 14, y: y + 14, width: 56, height: 22, fill: colors.fill, stroke: colors.stroke, radius: 11 });
    doc.fillColor(colors.text).font("Helvetica-Bold").fontSize(8)
      .text(check.passed ? "PASS" : "REVIEW", x + 14, y + 21, { width: 56, align: "center" });

    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(10)
      .text(check.title, x + 80, y + 16, { width: width - 94 });

    doc.fillColor(COLORS.info).font("Helvetica-Bold").fontSize(7.5)
      .text("EXPECTED", x + 14, y + 44, { width: valueWidth });
    doc.fillColor(COLORS.ink).font("Helvetica").fontSize(9.5)
      .text(safeText(check.expected), x + 14, y + 56, { width: valueWidth});

    doc.fillColor(COLORS.info).font("Helvetica-Bold").fontSize(7.5)
      .text("ACTUAL", x + 28 + valueWidth, y + 44, { width: valueWidth });
    doc.fillColor(COLORS.ink).font("Helvetica").fontSize(9.5)
	  .text(safeText(check.actual), x + 28 + valueWidth, y + 56, { width: valueWidth });
    doc.y = y + cardHeight + 10;
  });
}

// ── Face Verification section ─────────────────────────────────────────────────
function drawFaceVerificationSection(doc, validation) {
  const faceResults = validation.faceResults || [];
  const faceChecks = (validation.validationChecks || []).filter((c) => c.isFaceCheck);

  if (!faceResults.length && !faceChecks.length) {
    // No geo tag photo was uploaded — show a neutral notice
    const x = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    ensureSpace(doc, 56);
    drawRoundedCard(doc, { x, y: doc.y, width, height: 48, fill: COLORS.surface, stroke: COLORS.border, radius: 12 });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(10)
      .text("No geo tag photo was uploaded with this submission. Face verification was not performed.", x + 16, doc.y + 16);
    doc.y += 62;
    return;
  }

  faceResults.forEach((result) => {
    const x = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    if (result.error) {
      // Error card
      ensureSpace(doc, 80);
      const y = doc.y;
      drawRoundedCard(doc, { x, y, width, height: 72, fill: COLORS.warningSoft, stroke: "#f2d38a", radius: 14 });

      drawRoundedCard(doc, { x: x + 14, y: y + 14, width: 70, height: 22, fill: "#fff5dd", stroke: "#f2d38a", radius: 11 });
      doc.fillColor("#9a6700").font("Helvetica-Bold").fontSize(8)
        .text("SKIPPED", x + 14, y + 21, { width: 70, align: "center" });

      doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(10.5)
        .text(`Geo Tag vs ${result.label}`, x + 96, y + 16, { width: width - 110 });
      doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9)
        .text(result.error, x + 96, y + 33, { width: width - 110 });

      doc.y = y + 84;
      return;
    }

    const pct = Math.round((result.confidence || 0) * 100);
    const colors = result.match
      ? { fill: COLORS.tealSoft, stroke: "#99e6df", text: COLORS.teal, badge: "#e6faf8" }
      : { fill: COLORS.dangerSoft, stroke: COLORS.dangerMid, text: COLORS.danger, badge: "#feecec" };

    const cardHeight = 180;
    ensureSpace(doc, cardHeight + 30);
    const y = doc.y;

    drawRoundedCard(doc, { x, y, width, height: cardHeight, fill: "#ffffff", stroke: colors.stroke, radius: 16 });

    // Top color stripe
    doc.save();
    doc.roundedRect(x, y, width, 46, 16).fill(colors.fill);
    doc.rect(x, y + 30, width, 16).fill(colors.fill); // square off bottom of stripe
    doc.restore();

    // Match/No Match badge
    drawRoundedCard(doc, { x: x + 14, y: y + 12, width: 86, height: 24, fill: colors.badge, stroke: colors.stroke, radius: 12 });
    doc.fillColor(colors.text).font("Helvetica-Bold").fontSize(9)
      .text(result.match ? "✓  MATCH" : "✗  NO MATCH", x + 14, y + 19, { width: 86, align: "center" });

    // Title
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(12)
      .text(`Geo Tag Photo vs ${result.label} Card`, x + 110, y + 14, { width: width - 130 });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9)
      .text("Face similarity comparison using 128-D facial descriptor", x + 110, y + 30, { width: width - 130 });

    // Divider line between header stripe and body
    doc.save().moveTo(x + 14, y + 48).lineTo(x + width - 14, y + 48)
      .strokeColor(COLORS.border).lineWidth(0.7).stroke().restore();

    // Confidence bar
    const barX = x + 14;
    const barY = y + 60;
    const barW = width - 28;
    const barH = 10;
    const fillW = Math.max(8, (barW * pct) / 100);
    const barColor = pct >= 60 ? COLORS.success : pct >= 40 ? COLORS.warning : COLORS.danger;

    doc.save().roundedRect(barX, barY, barW, barH, 5).fill("#e5e7eb").restore();
    doc.save().roundedRect(barX, barY, fillW, barH, 5).fill(barColor).restore();

    // Confidence label
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(9.5)
      .text("Similarity Confidence", barX, barY - 12, { width: 180 });
    doc.fillColor(barColor).font("Helvetica-Bold").fontSize(18)
      .text(`${pct}%`, x + width - 68, y + 52, { width: 54, align: "right" });
    doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8)
      .text(result.match ? "Above threshold" : "Below threshold", x + width - 70, y + 74, { width: 56, align: "right" });

    // Detail row
    const detailY = y + 84;
    const detailCols = [
      { label: "Euclidean Distance", value: result.distance !== null ? String(result.distance) : "N/A" },
      { label: "Threshold", value: "0.55  (stricter = lower is better)" },
      result.details
        ? { label: "Geo Tag Faces Detected", value: String(result.details.geoTagFaceCount) }
        : { label: "Geo Tag Faces Detected", value: "N/A" },
      result.details
        ? { label: `${result.label} Faces Detected`, value: String(result.details.documentFaceCount) }
        : { label: `${result.label} Faces Detected`, value: "N/A" },
    ];

    const colW = (width - 28) / 4;
    detailCols.forEach((col, ci) => {
      const dx = x + 14 + ci * colW;
      doc.fillColor(COLORS.info).font("Helvetica-Bold").fontSize(7.5)
        .text(col.label.toUpperCase(), dx, detailY, { width: colW - 4 });
      doc.fillColor(COLORS.ink).font("Helvetica").fontSize(9.5)
        .text(safeText(col.value), dx, detailY + 11, { width: colW - 4 });
    });

    // Detection scores if available
    if (result.details) {
      const scoreY = detailY + 32;
      const scoreCols = [
        { label: "Geo Tag Detection Score", value: `${Math.round((result.details.geoTagDetectionScore || 0) * 100)}%` },
        { label: `${result.label} Detection Score`, value: `${Math.round((result.details.documentDetectionScore || 0) * 100)}%` },
      ];
      scoreCols.forEach((col, ci) => {
        const dx = x + 14 + ci * (colW * 2);
        doc.fillColor(COLORS.info).font("Helvetica-Bold").fontSize(7.5)
          .text(col.label.toUpperCase(), dx, scoreY, { width: colW * 2 - 4 });
        doc.fillColor(COLORS.ink).font("Helvetica").fontSize(9.5)
          .text(safeText(col.value), dx, scoreY + 11, { width: colW * 2 - 4 });
      });
    }

    doc.y = y + cardHeight + 14;
  });
}

// ── Issue cards ───────────────────────────────────────────────────────────────
function drawIssueCards(doc, issues) {
  if (!issues.length) {
    ensureSpace(doc, 54);
    drawRoundedCard(doc, {
      x: doc.page.margins.left, y: doc.y,
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
      height: 50, fill: COLORS.successSoft, stroke: COLORS.successMid, radius: 14,
    });
    doc.fillColor(COLORS.success).font("Helvetica-Bold").fontSize(10.5)
      .text("No issues detected. This submission looks healthy.", doc.page.margins.left + 16, doc.y + 18);
    doc.y += 64;
    return;
  }

  // Group by severity for better readability
  const ordered = [
    ...issues.filter((i) => i.severity === "high"),
    ...issues.filter((i) => i.severity === "medium"),
    ...issues.filter((i) => i.severity !== "high" && i.severity !== "medium"),
  ];

  ordered.forEach((issue, index) => {
    const colors = issueSeverityColors(issue.severity);
    const x = doc.page.margins.left;
    const y = doc.y;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const detailH = doc.heightOfString(safeText(issue.detail), { width: width - 32 });
    const cardHeight = Math.max(70, 52 + detailH);

    ensureSpace(doc, cardHeight + 12);

    drawRoundedCard(doc, { x, y, width, height: cardHeight, fill: colors.fill, stroke: colors.stroke, radius: 14 });

    // Severity badge
    drawRoundedCard(doc, { x: x + 14, y: y + 14, width: 74, height: 22, fill: "#ffffff", stroke: colors.stroke, radius: 11 });
    doc.fillColor(colors.text).font("Helvetica-Bold").fontSize(8)
      .text(issue.severity.toUpperCase(), x + 14, y + 21, { width: 74, align: "center" });

    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(10.5)
      .text(`${index + 1}. ${issue.title}`, x + 100, y + 16, { width: width - 114 });
    doc.fillColor(COLORS.ink).font("Helvetica").fontSize(9.5)
      .text(safeText(issue.detail), x + 14, y + 44, { width: width - 28 });

    doc.y = y + cardHeight + 10;
  });
}

// ── Accuracy meter ────────────────────────────────────────────────────────────
function computeAccuracy(validation) {
  const summary = validation.summary || {};
  const checks = (validation.validationChecks || []).filter((c) => !c.isFaceCheck);
  const faceChecks = (validation.validationChecks || []).filter((c) => c.isFaceCheck);

  const readableRatio = summary.totalDocuments
    ? summary.readableDocuments / Math.max(summary.totalDocuments, 1)
    : 1;
  const passedRatio = checks.length
    ? checks.filter((c) => c.passed).length / checks.length
    : 1;
  const facePenalty = faceChecks.filter((c) => !c.passed).length * 0.12;
  const penalty = Math.min((validation.issues || []).length * 0.03, 0.35) + facePenalty;

  const score = Math.max(
    0,
    Math.min(100, Math.round((readableRatio * 0.4 + passedRatio * 0.6 - penalty) * 100))
  );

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

  ensureSpace(doc, 100);
  drawRoundedCard(doc, { x, y, width, height: 90, fill: COLORS.surfaceStrong, stroke: "#d8e5ff", radius: 16 });

  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(12)
    .text("Report Accuracy Meter", x + 16, y + 14);
  doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9)
    .text(
      "Estimates reliability of extracted data based on readable files, passed checks, face verification results, and open issues.",
      x + 16, y + 30, { width: width - 130 }
    );

  const barX = x + 16;
  const barY = y + 62;
  const barWidth = width - 148;
  const barHeight = 13;
  const fillWidth = Math.max(10, (barWidth * score) / 100);
  const barColor = score >= 80 ? COLORS.success : score >= 60 ? COLORS.warning : COLORS.danger;

  doc.save().roundedRect(barX, barY, barWidth, barHeight, 6).fill("#e5e7eb").restore();
  doc.save().roundedRect(barX, barY, fillWidth, barHeight, 6).fill(barColor).restore();

  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(22)
    .text(`${score}%`, x + width - 104, y + 16, { width: 88, align: "right" });
  doc.fillColor(COLORS.muted).font("Helvetica").fontSize(9)
    .text(label, x + width - 108, y + 44, { width: 92, align: "right" });

  doc.y = y + 104;
}

// ── Main report generator ─────────────────────────────────────────────────────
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

    // ── 1. Header + stats ───────────────────────────────────────────────────
    drawHeader(doc, submission, validation);
    drawSummaryCards(doc, validation);
    drawDivider(doc);

    // ── 2. Submission details ───────────────────────────────────────────────
    drawSectionTitle(doc, "Submission Details", "Basic form data captured at upload time.", COLORS.info);
    drawKeyValueGrid(doc, null, [
      { label: "Full Name", value: submission.name },
      { label: "Phone Number", value: submission.phone },
      { label: "Email Address", value: submission.email },
      { label: "Constitution", value: submission.constitution },
      { label: "Vendor Type", value: submission.vendorType },
      { label: "Product", value: submission.product },
      { label: "HSN Code", value: submission.hsn },
      { label: "Geo Address", value: submission.geoAddress },
      { label: "Geo Coordinates", value: submission.geoLatitude && submission.geoLongitude
          ? `${submission.geoLatitude}, ${submission.geoLongitude}` : null },
      { label: "Captured At", value: submission.geoCapturedAt },
      { label: "Google Maps Link", value: submission.geoMapsUrl },
    ]);
    drawDivider(doc);

    // ── 3. Extracted document data ──────────────────────────────────────────
    drawSectionTitle(doc, "Extracted Document Data", "Fields automatically recovered from each uploaded file via OCR and text parsing.", COLORS.purple);
    drawDocumentCards(doc, (validation.extractedDocuments || []).slice(0, 5));
    drawDivider(doc);

    // ── 4. Face Verification ────────────────────────────────────────────────
    drawSectionTitle(
      doc,
      "Face Verification",
      "Automatic face comparison between the vendor's geo tag photo and identity document photos (Aadhaar, PAN).",
      COLORS.teal
    );
    drawFaceVerificationSection(doc, validation);
    drawDivider(doc);

    // ── 5. Cross-document validation ────────────────────────────────────────
    drawSectionTitle(doc, "Validation Review", "Cross-document field comparisons — names, GSTINs, account numbers, and addresses.", COLORS.info);
    drawValidationCards(doc, (validation.validationChecks || []).slice(0, 6));
    drawDivider(doc);

    // ── 6. Open issues ──────────────────────────────────────────────────────
    drawSectionTitle(doc, "Open Issues", "All flagged items requiring manual attention before final approval.", COLORS.danger);
    drawIssueCards(doc, (validation.issues || []).slice(0, 5));
    drawDivider(doc);

    // ── 7. Accuracy meter ───────────────────────────────────────────────────
    drawSectionTitle(doc, "Accuracy Summary", "Overall confidence estimate for this report.", COLORS.purple);
    drawAccuracyMeter(doc, validation);

    // ── Page footers ────────────────────────────────────────────────────────
    const pageRange = doc.bufferedPageRange();
    for (let i = 0; i < pageRange.count; i++) {
      doc.switchToPage(i);

      // Footer line
      doc.save()
        .moveTo(doc.page.margins.left, doc.page.height - 30)
        .lineTo(doc.page.width - doc.page.margins.right, doc.page.height - 30)
        .strokeColor(COLORS.border).lineWidth(0.7).stroke().restore();

      doc.fillColor(COLORS.muted).font("Helvetica").fontSize(8)
        .text(
          `Vendor Review Report  ·  ${safeText(submission.name)}  ·  Page ${i + 1} of ${pageRange.count}`,
          doc.page.margins.left,
          doc.page.height - 22,
          { width: doc.page.width - doc.page.margins.left - doc.page.margins.right, align: "center" }
        );
    }
	
	if (doc.y < 100) {
  try {
    doc.removePage(doc.page);
  } catch (e) {}
	}

    doc.end();
    stream.on("finish", () => resolve(outputPath));
    stream.on("error", reject);
  });
}

module.exports = {
  generateIssueReport,
};
