// Almacenamiento de fotos de inmuebles.
//  - Firestore (producción): Firebase Storage (bucket del proyecto). Se sirven por /uploads/inmuebles/:archivo, con sesión.
//  - Mock (desarrollo): disco local en src/public/uploads/inmuebles.
const path = require('path');
const fs = require('fs');
const store = require('../db/datastore');
const fb = require('../config/firebaseWeb');

const DIR = path.join(__dirname, '..', 'public', 'uploads', 'inmuebles');
const usaStorage = () => store.name === 'firestore';
const SEGURO = /^[\w.-]+$/;

function bucket() {
  const admin = require('firebase-admin');
  const nombre = process.env.STORAGE_BUCKET
    || (fb && (fb.storageBucket || (fb.projectId && fb.projectId + '.firebasestorage.app')))
    || (process.env.GOOGLE_CLOUD_PROJECT && process.env.GOOGLE_CLOUD_PROJECT + '.firebasestorage.app');
  if (!nombre) throw new Error('No se pudo determinar el bucket de Firebase Storage (defina STORAGE_BUCKET).');
  return admin.storage().bucket(nombre);
}

const nuevoNombre = f => Date.now() + '-' + Math.round(Math.random() * 1e6) + (path.extname(f.originalname).toLowerCase() || '.jpg');

// Guarda los archivos recibidos por multer (memoria) y devuelve los nombres.
async function guardar(files) {
  const nombres = [];
  for (const f of files || []) {
    const nombre = nuevoNombre(f);
    if (usaStorage()) {
      await bucket().file('inmuebles/' + nombre).save(f.buffer, { contentType: f.mimetype, resumable: false });
    } else {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(path.join(DIR, nombre), f.buffer);
    }
    nombres.push(nombre);
  }
  return nombres;
}

async function eliminar(nombre) {
  if (!SEGURO.test(String(nombre))) return;
  try {
    if (usaStorage()) await bucket().file('inmuebles/' + nombre).delete({ ignoreNotFound: true });
    else fs.rmSync(path.join(DIR, nombre), { force: true });
  } catch (e) { console.warn('[fotos] No se pudo eliminar', nombre, e.message); }
}

// Entrega la foto (solo se llega aquí con sesión iniciada).
function enviar(req, res, next) {
  const nombre = req.params.archivo;
  if (!SEGURO.test(nombre)) return res.status(400).send('Nombre no válido');
  if (!usaStorage()) return res.sendFile(path.join(DIR, nombre), err => { if (err) next(); });
  const archivo = bucket().file('inmuebles/' + nombre);
  archivo.getMetadata().then(([m]) => {
    res.set('Content-Type', m.contentType || 'image/jpeg');
    res.set('Cache-Control', 'private, max-age=86400');
    archivo.createReadStream().on('error', next).pipe(res);
  }).catch(() => res.status(404).send('Foto no encontrada'));
}

module.exports = { guardar, eliminar, enviar };
