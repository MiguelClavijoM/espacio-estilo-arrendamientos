// Sitio web público de una inmobiliaria (adicional «Sitio web»). Sin sesión.
// Se llega de dos formas:
//  - Dirección de la plataforma: /sitio/<slug>/...
//  - Dominio propio de la inmobiliaria: https://su-dominio.com/... (el servidor reconoce el dominio).
// Antes de llegar aquí, server.js deja en req.sitio la configuración y en res.locals.base el prefijo de las rutas.
const express = require('express');
const ctx = require('../services/contexto');
const sitio = require('../services/sitio');
const empresa = require('../services/empresa');
const logo = require('../services/logo');
const fotos = require('../services/fotos');
const inmobiliarias = require('../services/inmobiliarias');

const router = express.Router({ mergeParams: true });
const h = fn => (req, res, next) => ctx.correr(req.sitio.inm, () => fn(req, res, next)).catch(next);

// Inmobiliaria con el plan al día y su marca cargada; si no, el sitio no está disponible.
router.use(h(async (req, res, next) => {
  if (!(await inmobiliarias.acceso(req.sitio.inm)).permitido) return noDisponible(res);
  await Promise.all([empresa.cargar(), logo.cargar()]);
  res.locals.s = req.sitio;
  res.locals.nombre = empresa.E.nombre || 'Inmobiliaria';
  res.locals.tieneLogo = !!logo.actualCargado();
  res.set('X-Robots-Tag', 'index, follow');
  next();
}));

function noDisponible(res) {
  res.status(404).render('sitio/no-disponible');
}

const filtrar = (lista, q) => {
  const op = sitio.OPERACIONES.includes(q.operacion) ? q.operacion : '';
  const tipo = String(q.tipo || '');
  const max = Number(String(q.max || '').replace(/[^\d]/g, '')) || 0;
  const hab = Number(q.hab) || 0;
  return {
    filtros: { operacion: op, tipo, max, hab },
    lista: lista.filter(i => (!op || i.operacion === op || i.operacion === 'Arriendo o venta')
      && (!tipo || i.tipo === tipo) && (!max || (i.precio && i.precio <= max)) && (!hab || i.habitaciones >= hab)),
  };
};

router.get('/', h(async (req, res) => {
  const todos = await sitio.inmuebles(req.sitio.inm);
  const { filtros, lista } = filtrar(todos, req.query);
  res.render('sitio/index', { lista, total: todos.length, filtros, tipos: [...new Set(todos.map(i => i.tipo).filter(Boolean))], operaciones: sitio.OPERACIONES });
}));

router.get('/inmueble/:id', h(async (req, res) => {
  const i = (await sitio.inmuebles(req.sitio.inm)).find(x => String(x.id) === String(req.params.id));
  if (!i) return res.status(404).render('sitio/no-encontrado');
  const url = `${req.protocol}://${req.get('host')}${res.locals.base}`;
  res.render('sitio/inmueble', { i, url });
}));

// Fotos: solo las de inmuebles publicados de esta inmobiliaria.
router.get('/foto/:archivo', h(async (req, res, next) => {
  const f = String(req.params.archivo);
  const ok = (await sitio.inmuebles(req.sitio.inm)).some(i => i.fotos.includes(f));
  if (!ok) return res.status(404).send('Foto no encontrada');
  req.params.carpeta = 'inmuebles';
  fotos.enviar(req, res, next);
}));

router.get('/logo', h(async (req, res) => {
  const l = logo.actualCargado();
  if (!l) return res.status(404).send('Sin logo');
  res.set('Content-Type', l.tipo);
  res.set('Cache-Control', 'public, max-age=3600');
  res.send(l.buf);
}));

router.use((req, res) => res.status(404).render('sitio/no-encontrado'));

module.exports = router;
