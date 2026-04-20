/**
 * faceComparison.js
 * Uses face-api.js (browser build) + canvas — NO tfjs-node needed
 */

const path = require("path");
const sharp = require("sharp");
const canvas = require("canvas");
const { Canvas, Image, ImageData } = canvas;

// Use the browser/canvas-compatible build explicitly
const faceapi = require("face-api.js");

// Patch faceapi to use node-canvas
faceapi.env.monkeyPatch({ Canvas, Image, ImageData });

// ── Model loading ──────────────────────────────────────────────
const MODELS_DIR = path.join(__dirname, "../../face-models");
let modelsLoaded = false;

async function loadModels() {
  if (modelsLoaded) return;

  await faceapi.nets.ssdMobilenetv1.loadFromDisk(MODELS_DIR);
  await faceapi.nets.faceRecognitionNet.loadFromDisk(MODELS_DIR);
  await faceapi.nets.faceLandmark68Net.loadFromDisk(MODELS_DIR);

  modelsLoaded = true;
  console.log("[FaceAPI] Models loaded successfully.");
}

// ── Image preprocessing ────────────────────────────────────────
async function preprocessImage(filePath) {
  return sharp(filePath)
    .rotate()
    .resize({ width: 640, withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
}

// ── Face detection ─────────────────────────────────────────────
async function getBestDescriptor(imageBuffer, label) {
  const img = await canvas.loadImage(imageBuffer);

  const detections = await faceapi
    .detectAllFaces(img, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4 }))
    .withFaceLandmarks()
    .withFaceDescriptors();

  if (!detections || detections.length === 0) {
    throw new Error(`No face detected in ${label}.`);
  }

  // Pick largest face
  const best = detections.reduce((prev, curr) => {
    const prevArea = prev.detection.box.width * prev.detection.box.height;
    const currArea = curr.detection.box.width * curr.detection.box.height;
    return currArea > prevArea ? curr : prev;
  });

  return {
    descriptor: best.descriptor,
    faceCount: detections.length,
    confidence: best.detection.score,
  };
}

// ── Distance → confidence ──────────────────────────────────────
const MATCH_THRESHOLD = 0.55;

function distanceToConfidence(distance) {
  return parseFloat(Math.max(0, 1 - distance / 1.2).toFixed(4));
}

// ── Public API ─────────────────────────────────────────────────
async function compareFaces(imagePath1, imagePath2) {
  await loadModels();

  const [buf1, buf2] = await Promise.all([
    preprocessImage(imagePath1),
    preprocessImage(imagePath2),
  ]);

  const [face1, face2] = await Promise.all([
    getBestDescriptor(buf1, "image 1"),
    getBestDescriptor(buf2, "image 2"),
  ]);

  const distance = faceapi.euclideanDistance(
    Array.from(face1.descriptor),
    Array.from(face2.descriptor)
  );

  const confidence = distanceToConfidence(distance);
  const match = distance < MATCH_THRESHOLD;

  return {
    match,
    confidence,
    distance: parseFloat(distance.toFixed(4)),
    details: {
      image1FaceCount: face1.faceCount,
      image1DetectionScore: parseFloat(face1.confidence.toFixed(3)),
      image2FaceCount: face2.faceCount,
      image2DetectionScore: parseFloat(face2.confidence.toFixed(3)),
    },
  };
}

module.exports = { compareFaces };