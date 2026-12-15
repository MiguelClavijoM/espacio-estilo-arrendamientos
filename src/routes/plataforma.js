// Panel del SUPERUSUARIO (dueño de la plataforma): crea y administra inmobiliarias.
// Solo llega aquí una sesión con rol «plataforma» (ver server.js).
const express = require('express');
const inmobiliarias = require('../services/inmobiliarias');
const auth = require('../services/auth');
const planes = require('../services/planes');
const sitio = require('../services/sitio');
// Dirección sugerida del sitio a partir del nombre: «Espacio & Estilo» → espacio-estilo.
const sugerirSlug = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(inmobiliaria|s\.?a\.?s\.?|ltda)\b/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const router = express.Router();

const h = fn => (req, res, next) => fn(req, res, next).catch(next);
const volver = (res, tipo, msg) => res.redirect('/plataforma?' + tipo + '=' + encodeURIComponent(msg));

// Datos del panel; «extra» sobrescribe (mensajes y formulario devuelto tras un error).
async function panel(res, extra = {}) {
  const [lista, auditoria, contacto] = await Promise.all([inmobiliarias.listar(), inmobiliarias.auditoriaReciente(30), inmobiliarias.contacto()]);
  for (const i of lista) { i.sitio = await sitio.de(i.id); i.slugSugerido = i.sitio.slug || sugerirSlug(i.nombre); }
  res.render('plataforma/index', {
    lista, auditoria, contacto, nombres: Object.fromEntries(lista.map(i => [i.id, i.nombre])), firebase: auth.usaFirebase(),
    planes, adicional: sitio.ADICIONAL, hoy: planes.hoy(), ok: '', error: '', form: {}, ...extra,
  });
}

router.get('/', h(async (req, res) => panel(res, { ok: req.query.ok || '', error: req.query.error || '' })));

router.post('/inmobiliarias', h(async (req, res) => {
  try {
    const r = await inmobiliarias.crear(req.body, req.session);
    volver(res, 'ok', `Inmobiliaria «${String(req.body.nombre).trim()}» creada.` + (r.enlazado ? ' El correo ya tenía cuenta: conserva su contraseña actual.' : ' Entregue al administrador su usuario y contraseña temporal.'));
  } catch (e) {
    const { admin_clave, ...form } = req.body; // la contraseña no se devuelve al formulario
    res.status(400);
    await panel(res, { error: e.message, form, abrirForm: true });
  }
}));

router.post('/inmobiliarias/:id/estado', h(async (req, res) => {
  try {
    await inmobiliarias.cambiarEstado(req.params.id, req.body.estado, req.session);
    volver(res, 'ok', req.body.estado === 'suspendida' ? 'Inmobiliaria suspendida: sus usuarios ya no pueden entrar.' : 'Inmobiliaria activada.');
  } catch (e) { volver(res, 'error', e.message); }
}));

router.post('/inmobiliarias/:id/suscripcion', h(async (req, res) => {
  try {
    await inmobiliarias.cambiarSuscripcion(req.params.id, req.body, req.session);
    volver(res, 'ok', 'Suscripción actualizada.');
  } catch (e) { volver(res, 'error', e.message); }
}));

router.post('/inmobiliarias/:id/renovar', h(async (req, res) => {
  try {
    const s = await inmobiliarias.renovar(req.params.id, req.body.ciclo, req.session);
    volver(res, 'ok', `Pago registrado: el plan queda activo hasta el ${s.vence}.`);
  } catch (e) { volver(res, 'error', e.message); }
}));

router.post('/inmobiliarias/:id/sitio', h(async (req, res) => {
  try {
    if (await inmobiliarias.estado(req.params.id) === 'no-existe') throw new Error('Inmobiliaria no encontrada.');
    await sitio.guardarAdmin(req.params.id, req.body, req.session);
    volver(res, 'ok', req.body.activo === 'si' ? 'Sitio web activo.' + (req.body.dominio ? ' Recuerde agregar el dominio en App Hosting.' : '') : 'Sitio web guardado (apagado).');
  } catch (e) { volver(res, 'error', e.message); }
}));

router.post('/contacto', h(async (req, res) => {
  try {
    await inmobiliarias.guardarContacto(req.body, req.session);
    volver(res, 'ok', 'Contacto de Soporte guardado.');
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
