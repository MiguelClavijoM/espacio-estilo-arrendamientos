// Almacenamiento de fotos: inmuebles y personas (propietarios y arrendatarios).
//  - Firestore (producción): Firebase Storage (bucket del proyecto). Se sirven por /uploads/<carpeta>/:archivo, con sesión.
//  - Mock (desarrollo): disco local en src/public/uploads/<carpeta>.
const path = require('path');
const fs = require('fs');
const store = require('../db/datastore');
const fb = require('../config/firebaseWeb');

const CARPETAS = ['inmuebles', 'personas'];
const carpetaOk = c => (CARPETAS.includes(c) ? c : 'inmuebles');
const dirDe = c => path.join(__dirname, '..', 'public', 'uploads', carpetaOk(c));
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

// Nombre difícil de adivinar (las fotos de una inmobiliaria no deben poder pedirse desde otra).
const nuevoNombre = f => Date.now() + '-' + require('crypto').randomBytes(12).toString('hex') + (path.extname(f.originalname).toLowerCase() || '.jpg');

// Guarda los archivos recibidos por multer (memoria) y devuelve los nombres.
async function guardar(files, carpeta = 'inmuebles') {
  const c = carpetaOk(carpeta);
  const nombres = [];
  for (const f of files || []) {
    const nombre = nuevoNombre(f);
    if (usaStorage()) {
      await bucket().file(c + '/' + nombre).save(f.buffer, { contentType: f.mimetype, resumable: false });
    } else {
      fs.mkdirSync(dirDe(c), { recursive: true });
      fs.writeFileSync(path.join(dirDe(c), nombre), f.buffer);
    }
    nombres.push(nombre);
  }
  return nombres;
}

async function eliminar(nombre, carpeta = 'inmuebles') {
  if (!nombre || !SEGURO.test(String(nombre))) return;
  const c = carpetaOk(carpeta);
  try {
    if (usaStorage()) await bucket().file(c + '/' + nombre).delete({ ignoreNotFound: true });
    else fs.rmSync(path.join(dirDe(c), nombre), { force: true });
  } catch (e) { console.warn('[fotos] No se pudo eliminar', nombre, e.message); }
}

// Entrega la foto (solo se llega aquí con sesión iniciada).
function enviar(req, res, next) {
  const nombre = req.params.archivo;
  const c = req.params.carpeta || 'inmuebles';
  if (!SEGURO.test(nombre) || !CARPETAS.includes(c)) return res.status(400).send('Nombre no válido');
  if (!usaStorage()) return res.sendFile(path.join(dirDe(c), nombre), err => { if (err) next(); });
  const archivo = bucket().file(c + '/' + nombre);
  archivo.getMetadata().then(([m]) => {
    res.set('Content-Type', m.contentType || 'image/jpeg');
    res.set('Cache-Control', 'private, max-age=86400');
    archivo.createReadStream().on('error', next).pipe(res);
  }).catch(() => res.status(404).send('Foto no encontrada'));
}

module.exports = { guardar, eliminar, enviar, bucket };
