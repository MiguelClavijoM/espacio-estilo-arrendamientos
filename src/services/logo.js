// Logo de cada inmobiliaria (membrete de contratos y cartas, menú del sistema).
//  - Firestore: Firebase Storage, logos/<inmobiliaria>.
//  - Mock: disco local en src/public/uploads/logos (protegido por sesión, fuera de git).
// La principal usa public/img/logo.png mientras no suba otro; las demás no tienen logo hasta que suban uno.
const path = require('path');
const fs = require('fs');
const store = require('../db/datastore');
const ctx = require('./contexto');

const usaStorage = () => store.name === 'firestore';
const DIR = path.join(__dirname, '..', 'public', 'uploads', 'logos');
const DEFECTO = path.join(__dirname, '..', 'public', 'img', 'logo.png');
const TIPOS = { 'image/png': '.png', 'image/jpeg': '.jpg' };
const bucket = () => require('./fotos').bucket();
const actual = () => ctx.inmobiliaria() || ctx.PRINCIPAL;

const cache = new Map(); // inmobiliaria → { logo: {buf, tipo, propio} | null, leidoEn }

async function leerGuardado(inm) {
  if (usaStorage()) {
    const f = bucket().file('logos/' + inm);
    const [hay] = await f.exists();
    if (!hay) return null;
    const [[buf], [meta]] = await Promise.all([f.download(), f.getMetadata()]);
    return { buf, tipo: meta.contentType || 'image/png', propio: true };
  }
  for (const [tipo, ext] of Object.entries(TIPOS)) {
    const a = path.join(DIR, inm + ext);
    if (fs.existsSync(a)) return { buf: fs.readFileSync(a), tipo, propio: true };
  }
  return null;
}

// Carga (como mucho una vez por minuto) el logo de la inmobiliaria en curso.
async function cargar(forzar = false) {
  const inm = actual();
  const c = cache.get(inm);
  if (!forzar && c && Date.now() - c.leidoEn < 60 * 1000) return c.logo;
  let logo = null;
  try { logo = await leerGuardado(inm); } catch (e) { console.warn('[logo] No se pudo leer:', e.message); if (c) return c.logo; }
  if (!logo && inm === ctx.PRINCIPAL && fs.existsSync(DEFECTO)) logo = { buf: fs.readFileSync(DEFECTO), tipo: 'image/png', propio: false };
  cache.set(inm, { logo, leidoEn: Date.now() });
  return logo;
}

// Logo ya cargado de la inmobiliaria en curso (sin leer de nuevo).
const actualCargado = () => { const c = cache.get(actual()); return c ? c.logo : null; };
const dataUri = () => { const l = actualCargado(); return l ? `data:${l.tipo};base64,${l.buf.toString('base64')}` : ''; };
const url = () => { const c = cache.get(actual()); return c && c.logo ? '/logo?v=' + c.leidoEn : null; };

async function guardar(buf, tipo) {
  if (!TIPOS[tipo]) throw new Error('El logo debe ser una imagen PNG o JPG.');
  const inm = actual();
  if (usaStorage()) await bucket().file('logos/' + inm).save(buf, { contentType: tipo, resumable: false });
  else {
    fs.mkdirSync(DIR, { recursive: true });
    Object.values(TIPOS).forEach(ext => fs.rmSync(path.join(DIR, inm + ext), { force: true }));
    fs.writeFileSync(path.join(DIR, inm + TIPOS[tipo]), buf);
  }
  return cargar(true);
}

async function quitar() {
  const inm = actual();
  if (usaStorage()) await bucket().file('logos/' + inm).delete({ ignoreNotFound: true });
  else Object.values(TIPOS).forEach(ext => fs.rmSync(path.join(DIR, inm + ext), { force: true }));
  return cargar(true);
}

// GET /logo: entrega el logo de la inmobiliaria de la sesión.
async function enviar(req, res) {
  const l = await cargar();
  if (!l) return res.status(404).send('Sin logo');
  res.set('Content-Type', l.tipo);
  res.set('Cache-Control', 'private, max-age=3600');
  res.send(l.buf);
}

module.exports = { cargar, actualCargado, dataUri, url, guardar, quitar, enviar };
