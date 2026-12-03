// Configuración WEB de Firebase (pública por diseño) + UID del administrador.
// Se lee de src/config/firebase.web.json (ignorado por Git). Si no existe, se usa el login local.
const fs = require('fs');
const path = require('path');
const ruta = path.join(__dirname, 'firebase.web.json');
let cfg = null;
try {
  // En la nube se entrega como variable de entorno FIREBASE_WEB_JSON (secreto); en local, como archivo.
  const j = JSON.parse(process.env.FIREBASE_WEB_JSON || fs.readFileSync(ruta, 'utf8'));
  if (j.apiKey && j.authDomain && j.projectId && j.appId && j.adminUid) cfg = j;
} catch (e) { /* sin archivo: login local */ }
module.exports = cfg;
