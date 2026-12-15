const express = require('express');
const auth = require('../services/auth');
const store = require('../db/datastore');
const fb = require('../config/firebaseWeb'); // null si no está configurado
const inmobiliarias = require('../services/inmobiliarias');
const planes = require('../services/planes');
const router = express.Router();

// Con Firebase Authentication (igual que el panel de TNM): correo/contraseña en Firebase y el servidor valida el token.
const usaFirebase = () => !!fb && store.name === 'firestore';
const publico = () => (usaFirebase() ? { apiKey: fb.apiKey, authDomain: fb.authDomain, projectId: fb.projectId, appId: fb.appId } : null);

// Mensaje si la inmobiliaria del usuario está suspendida, venció su plan o ya no existe (null si puede entrar).
async function inmobiliariaBloqueada(u) {
  if (u.rol === 'plataforma') return null;
  const a = await inmobiliarias.acceso(u.inmobiliaria_id || 'principal');
  return a.permitido ? null : a.mensaje;
}
const MENSAJES = {
  suspendida: 'El acceso de esta inmobiliaria está suspendido. Comuníquese con Soporte.',
  prueba: 'Terminó el periodo de prueba de esta inmobiliaria. Comuníquese con Soporte para elegir un plan.',
  vencida: 'La suscripción de esta inmobiliaria venció. Comuníquese con Soporte para renovarla.',
  'no-existe': 'Este usuario no tiene una inmobiliaria activa. Comuníquese con Soporte.',
};

const destinoSeguro = n => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/');

router.get('/login', async (req, res) => {
  if (req.session && req.session.uid) return res.redirect('/');
  const motivo = req.query.bloqueo || (req.query.suspendida ? 'suspendida' : '');
  res.render('login', { error: MENSAJES[motivo] || null, contacto: motivo ? await inmobiliarias.contacto() : null, next: destinoSeguro(req.query.next), sinUsuarios: usaFirebase() ? false : !(await auth.hayUsuarios()), fb: publico() });
});

router.post('/login', async (req, res, next) => {
  try {
    const ip = req.ip;
    const destino = destinoSeguro(req.body.next);
    const min = auth.bloqueado(ip);
    const base = { next: destino, sinUsuarios: false, fb: publico() };
    if (min) return res.status(429).render('login', { ...base, error: `Demasiados intentos. Intente de nuevo en ${min} minuto(s).` });
    const u = await auth.validar(req.body.usuario, req.body.clave);
    if (!u) {
      auth.fallo(ip);
      return res.status(401).render('login', { ...base, error: 'Usuario o contraseña incorrectos.', sinUsuarios: !(await auth.hayUsuarios()) });
    }
    const bloqueo = await inmobiliariaBloqueada(u);
    if (bloqueo) return res.status(403).render('login', { ...base, error: bloqueo, contacto: await inmobiliarias.contacto() });
    auth.exito(ip);
    req.session = auth.sesionDe(u);
    res.redirect(u.rol === 'plataforma' ? '/plataforma' : destino);
  } catch (e) { next(e); }
});

// Recibe el ID token de Firebase (ya autenticado en el navegador), lo verifica en el servidor y abre la sesión.
router.post('/login/firebase', express.json(), async (req, res) => {
  if (!usaFirebase()) return res.status(400).json({ error: 'Firebase Authentication no está activo.' });
  const ip = req.ip;
  const min = auth.bloqueado(ip);
  if (min) return res.status(429).json({ error: `Demasiados intentos. Intente de nuevo en ${min} minuto(s).` });
  try {
    const decoded = await require('firebase-admin').auth().verifyIdToken(String(req.body.idToken || ''), true);
    // El administrador de siempre (adminUid) entra a la inmobiliaria principal; los demás, según su usuario registrado.
    if (fb.adminUid && decoded.uid === fb.adminUid) {
      auth.exito(ip);
      req.session = { uid: decoded.uid, nombre: decoded.email || 'Administrador', usuario: decoded.email || decoded.uid, inm: 'principal', t: Date.now() };
      return res.json({ ok: true, next: destinoSeguro(req.body.next) });
    }
    const u = await auth.buscarPorFirebase(decoded.uid);
    if (!u || u.activo === false) {
      console.warn(`[auth] Acceso denegado. UID recibido: ${decoded.uid} (${decoded.email})`);
      auth.fallo(ip);
      return res.status(403).json({ error: 'Este usuario no tiene acceso al sistema.' });
    }
    const bloqueo = await inmobiliariaBloqueada(u);
    if (bloqueo) return res.status(403).json({ error: bloqueo });
    auth.exito(ip);
    req.session = auth.sesionDe(u, { nombre: u.nombre || decoded.email });
    res.json({ ok: true, next: u.rol === 'plataforma' ? '/plataforma' : destinoSeguro(req.body.next) });
  } catch (e) {
    auth.fallo(ip);
    res.status(401).json({ error: 'No se pudo validar la sesión.' });
  }
});

// Página pública de planes y precios.
router.get('/precios', async (req, res, next) => {
  try { res.render('precios', { planes, adicional: require('../services/sitio').ADICIONAL, contacto: await inmobiliarias.contacto() }); } catch (e) { next(e); }
});

router.post('/logout', (req, res) => { req.session = null; res.redirect('/login'); });

module.exports = router;
