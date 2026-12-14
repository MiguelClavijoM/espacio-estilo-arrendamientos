// Panel del SUPERUSUARIO (dueño de la plataforma): crea y administra inmobiliarias.
// Solo llega aquí una sesión con rol «plataforma» (ver server.js).
const express = require('express');
const inmobiliarias = require('../services/inmobiliarias');
const auth = require('../services/auth');
const router = express.Router();

const h = fn => (req, res, next) => fn(req, res, next).catch(next);
const volver = (res, tipo, msg) => res.redirect('/plataforma?' + tipo + '=' + encodeURIComponent(msg));

router.get('/', h(async (req, res) => {
  const [lista, auditoria] = await Promise.all([inmobiliarias.listar(), inmobiliarias.auditoriaReciente(30)]);
  const nombres = Object.fromEntries(lista.map(i => [i.id, i.nombre]));
  res.render('plataforma/index', {
    lista, auditoria, nombres, firebase: auth.usaFirebase(),
    ok: req.query.ok || '', error: req.query.error || '', form: {},
  });
}));

router.post('/inmobiliarias', h(async (req, res) => {
  try {
    const r = await inmobiliarias.crear(req.body, req.session);
    volver(res, 'ok', `Inmobiliaria «${String(req.body.nombre).trim()}» creada.` + (r.enlazado ? ' El correo ya tenía cuenta: conserva su contraseña actual.' : ' Entregue al administrador su usuario y contraseña temporal.'));
  } catch (e) {
    const [lista, auditoria] = await Promise.all([inmobiliarias.listar(), inmobiliarias.auditoriaReciente(30)]);
    const { admin_clave, ...form } = req.body; // la contraseña no se devuelve al formulario
    res.status(400).render('plataforma/index', {
      lista, auditoria, nombres: Object.fromEntries(lista.map(i => [i.id, i.nombre])), firebase: auth.usaFirebase(),
      ok: '', error: e.message, form, abrirForm: true,
    });
  }
}));

router.post('/inmobiliarias/:id/estado', h(async (req, res) => {
  try {
    await inmobiliarias.cambiarEstado(req.params.id, req.body.estado, req.session);
    volver(res, 'ok', req.body.estado === 'suspendida' ? 'Inmobiliaria suspendida: sus usuarios ya no pueden entrar.' : 'Inmobiliaria activada.');
  } catch (e) { volver(res, 'error', e.message); }
}));

// Entrar como soporte: el SUPERUSUARIO trabaja dentro de la inmobiliaria (queda en la auditoría).
router.post('/inmobiliarias/:id/soporte', h(async (req, res) => {
  const id = req.params.id;
  const estado = await inmobiliarias.estado(id);
  if (estado === 'no-existe') return volver(res, 'error', 'Inmobiliaria no encontrada.');
  req.session.soporte = id;
  req.session.soporteNombre = await inmobiliarias.nombre(id);
  await inmobiliarias.auditar(req.session, 'Entrar como soporte', id, req.session.soporteNombre);
  res.redirect('/');
}));

router.post('/salir-soporte', h(async (req, res) => {
  if (req.session.soporte) await inmobiliarias.auditar(req.session, 'Salir de soporte', req.session.soporte, req.session.soporteNombre || '');
  req.session.soporte = null;
  req.session.soporteNombre = null;
  res.redirect('/plataforma');
}));

module.exports = router;
