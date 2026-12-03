const express = require('express');
const auth = require('../services/auth');
const store = require('../db/datastore');
const fb = require('../config/firebaseWeb'); // null si no está configurado
const router = express.Router();

// Con Firebase Authentication (igual que el panel de TNM): correo/contraseña en Firebase y el servidor valida el token.
const usaFirebase = () => !!fb && store.name === 'firestore';
const publico = () => (usaFirebase() ? { apiKey: fb.apiKey, authDomain: fb.authDomain, projectId: fb.projectId, appId: fb.appId } : null);

const destinoSeguro = n => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/');

router.get('/login', async (req, res) => {
  if (req.session && req.session.uid) return res.redirect('/');
  res.render('login', { error: null, next: destinoSeguro(req.query.next), sinUsuarios: usaFirebase() ? false : !(await auth.hayUsuarios()), fb: publico() });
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
    auth.exito(ip);
    req.session = { uid: u.id, nombre: u.nombre, usuario: u.usuario, t: Date.now() };
    res.redirect(destino);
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
    if (!fb.adminUid || decoded.uid !== fb.adminUid) {
      console.warn(`[auth] Acceso denegado. UID recibido: ${decoded.uid} (${decoded.email}) | UID configurado: ${fb.adminUid || '(vacío)'}`);
      auth.fallo(ip);
      return res.status(403).json({ error: 'Este usuario no tiene permisos de administrador.' });
    }
    auth.exito(ip);
    req.session = { uid: decoded.uid, nombre: decoded.email || 'Administrador', usuario: decoded.email || decoded.uid, t: Date.now() };
    res.json({ ok: true, next: destinoSeguro(req.body.next) });
  } catch (e) {
    auth.fallo(ip);
    res.status(401).json({ error: 'No se pudo validar la sesión.' });
  }
});

router.post('/logout', (req, res) => { req.session = null; res.redirect('/login'); });

module.exports = router;
