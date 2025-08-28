const { google } = require('googleapis');

async function testSheet() {
  const auth = new google.auth.GoogleAuth({
    keyFile: "credentials.json", // ton fichier de service account
    scopes: ["https://www.googleapis.com/auth/drive","https://www.googleapis.com/auth/spreadsheets"]
  });

  const drive = google.drive({ version: "v3", auth });

  try {
    const file = await drive.files.create({
      resource: { name: "TestSheet", mimeType: 'application/vnd.google-apps.spreadsheet' },
      fields: 'id, webViewLink'
    });
    console.log("✅ Fichier créé :", file.data.webViewLink);
  } catch(err) {
    console.error("❌ Erreur :", err);
  }
}

testSheet();