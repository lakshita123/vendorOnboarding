const { google } = require("googleapis");
const fs = require("fs");

// ===== AUTH SETUP =====
const oauth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

// Set refresh token
oauth2Client.setCredentials({
  refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
});

// ===== GOOGLE DRIVE =====
const drive = google.drive({
  version: "v3",
  auth: oauth2Client,
});


// 📁 CREATE FOLDER
async function createFolder(name) {
  const res = await drive.files.create({
    requestBody: {
      name: name,
      mimeType: "application/vnd.google-apps.folder",
    },
  });

  return res.data.id;
}


// 📤 UPLOAD FILE
async function uploadFile(file, folderId) {
  await drive.files.create({
    requestBody: {
      name: file.originalname,
      parents: [folderId],
    },
    media: {
      mimeType: file.mimetype,
      body: fs.createReadStream(file.path),
    },
  });
}


// 🔗 MAKE FOLDER PUBLIC
async function makePublic(folderId) {
  await drive.permissions.create({
    fileId: folderId,
    requestBody: {
      role: "reader",
      type: "anyone",
    },
  });

  return `https://drive.google.com/drive/folders/${folderId}`;
}


// ===== EXPORT =====
module.exports = {
  createFolder,
  uploadFile,
  makePublic,
};