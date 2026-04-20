const Tesseract = require("tesseract.js");
const sharp = require("sharp");
const {
  extractEmbeddedImageBuffers,
  extractRenderedFirstPageBuffer,
  extractRenderedPageBuffers,
} = require("./pdfImageExtractor");

async function ocrBuffer(buffer) {
  const processed = await sharp(buffer)
    .resize({ width: 2600, withoutEnlargement: false })
    .grayscale()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();

  const result = await Tesseract.recognize(processed, "eng", {
    logger: () => {},
  });

  return (result.data.text || "").trim();
}

function scoreOcrText(text) {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  let score = cleaned.length ? Math.min(cleaned.length / 40, 10) : 0;

  if (/\b[A-Z]{5}[0-9]{4}[A-Z]\b/i.test(cleaned)) score += 12;
  if (/\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]\b/i.test(cleaned)) score += 10;
  if (/\b\d{9,18}\b/.test(cleaned)) score += 8;
  if (/income tax department|permanent account|govt of india/i.test(cleaned)) score += 8;
  if (/bank|a\/c|account|ifsc|bearer|pay/i.test(cleaned)) score += 8;
  if (/[A-Z]{3,}\s+[A-Z]{3,}/.test(cleaned)) score += 4;

  return score;
}

async function recognizeImagePipeline(pipeline) {
  const processed = await pipeline.png().toBuffer();
  const result = await Tesseract.recognize(processed, "eng", {
    logger: () => {},
  });
  return (result.data.text || "").trim();
}

async function ocrImagePath(imagePath, angle = 0, scoreText = scoreOcrText) {
  const base = sharp(imagePath)
    .rotate(angle)
    .resize({ width: 3000, withoutEnlargement: false })
    .grayscale()
    .normalize()
    .sharpen();

  const variants = [
    base.clone(),
    base.clone().threshold(165),
  ];

  let bestText = "";
  let bestScore = -1;

  for (const variant of variants) {
    const text = await recognizeImagePipeline(variant);
    const score = scoreText(text);

    if (score > bestScore || (score === bestScore && text.length > bestText.length)) {
      bestText = text;
      bestScore = score;
    }
  }

  return bestText;
}

async function extractImageTextWithOcr(imagePath, scoreText = scoreOcrText) {
  const rotations = [0, 90, 180, 270];
  let bestText = "";
  let bestScore = -1;

  for (const angle of rotations) {
    const text = await ocrImagePath(imagePath, angle, scoreText);
    const score = scoreText(text);

    if (score > bestScore || (score === bestScore && text.length > bestText.length)) {
      bestText = text;
      bestScore = score;
    }
  }

  return bestText;
}

async function extractEmbeddedImageText(filePath, scoreText = scoreOcrText) {
  const imageBuffers = await extractEmbeddedImageBuffers(filePath);
  let bestText = "";
  let bestScore = -1;

  for (const imageBuffer of imageBuffers) {
    const text = await ocrBuffer(imageBuffer);
    const score = scoreText(text);
    if (score > bestScore || (score === bestScore && text.length > bestText.length)) {
      bestText = text;
      bestScore = score;
    }
  }

  return bestText;
}

async function extractRenderedPageText(filePath, scoreText = scoreOcrText) {
  const pageBuffers = await extractRenderedPageBuffers(filePath);
  if (!pageBuffers.length) {
    return "";
  }

  let bestText = "";
  let bestScore = -1;

  for (const pageBuffer of pageBuffers) {
    const text = await ocrBuffer(pageBuffer);
    const score = scoreText(text);
    if (score > bestScore || (score === bestScore && text.length > bestText.length)) {
      bestText = text;
      bestScore = score;
    }
  }

  return bestText;
}

async function extractRenderedPagesTextCombined(filePath) {
  const pageBuffers = await extractRenderedPageBuffers(filePath);
  if (!pageBuffers.length) {
    return "";
  }

  const texts = [];
  for (const pageBuffer of pageBuffers) {
    const text = await ocrBuffer(pageBuffer);
    if (text) {
      texts.push(text);
    }
  }

  return texts.join("\n\n");
}

async function extractPdfTextWithOcr(filePath, scoreText = scoreOcrText) {
  const embeddedImageText = await extractEmbeddedImageText(filePath, scoreText);
  const renderedPageText = await extractRenderedPageText(filePath, scoreText);

  const embeddedScore = scoreText(embeddedImageText || "");
  const renderedScore = scoreText(renderedPageText || "");

  if (renderedScore > embeddedScore) {
    return renderedPageText;
  }

  if (embeddedScore > 0) {
    return embeddedImageText;
  }

  return renderedPageText;
}

module.exports = {
  extractPdfTextWithOcr,
  extractImageTextWithOcr,
  extractRenderedPagesTextCombined,
};
