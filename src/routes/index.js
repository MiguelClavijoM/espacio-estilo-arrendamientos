const express = require('express');
const router = express.Router();
const repo = require('../services/repo');
const dash = require('../services/dashboard');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

// Fotos de inmuebles: llegan a memoria y services/fotos las guarda (Firebase Storage en producción, disco en modo demo).
const fotos = require('../services/fotos');
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
  limits: { fileSize: 2 * 1024 * 1024 },
});
router.get('/uploads/:carpeta(inmuebles|personas)/:archivo', fotos.enviar);

// Foto de una persona (propietario o arrendatario): una sola por registro.
// Si llega una nueva reemplaza a la anterior; «quitar_foto» la elimina.
async function conFoto(req, datos, actual) {
  const { quitar_foto, ...resto } = datos;
  const anterior = actual && actual.foto;
  if (req.file) {
    const [nombre] = await fotos.guardar([req.file], 'personas');
    if (anterior) await fotos.eliminar(anterior, 'personas');
    return { ...resto, foto: nombre };
  }
  if (quitar_foto && anterior) { await fotos.eliminar(anterior, 'personas'); return { ...resto, foto: '' }; }
  return resto;
}

// Envuelve un handler async para capturar errores y pasarlos a Express.
const word = require('../services/word');
// Convierte a número los campos numéricos que llegan como texto desde los formularios.
const numeros = (d, campos) => { const o = { ...d }; campos.forEach(k => { if (o[k] !== undefined && o[k] !== '') o[k] = Number(String(o[k]).replace(/[^\d.-]/g, '')) || 0; }); return o; };
// Cada ruta corre dentro de la inmobiliaria de la sesión (se repite aquí porque algunos middlewares,
// como multer, pueden perder el contexto asíncrono).
const ctx = require('../services/contexto');
const inmobiliarias = require('../services/inmobiliarias');
const h = fn => (req, res, next) => {
  const inm = ctx.deSesion(req.session);
  if (!inm) return res.redirect('/plataforma');
  return ctx.correr(inm, () => fn(req, res, next)).catch(next);
};

// ---------- Tablero / Dashboard ----------
router.get('/', h(async (req, res) => {
  const [totales, vencimientos, moras, incrementosPendientes, proximos] = await Promise.all([
    dash.resumen(), dash.contratosProximosAVencer(0, 90), dash.arrendatariosEnMora(), dash.incrementosPendientes(), repo.proximosPagos(),
  ]);
  const pagosProximos = proximos.filter(p => p.dias <= 7); // atrasados, hoy y los próximos 7 días
  res.render('dashboard', { totales, vencimientos, moras, incrementosPendientes, pagosProximos, parametros: await require('../services/parametros').cargar() });
}));

// ---------- Propietarios ----------
router.get('/propietarios', h(async (req, res) => {
  res.render('propietarios/list', { items: await repo.propietarios.all() });
}));
router.get('/propietarios/nuevo', (req, res) => {
  res.render('propietarios/form', { item: {}, action: '/propietarios' });
});
router.post('/propietarios', upload.single('foto'), h(async (req, res) => {
  await repo.crear('propietarios', await conFoto(req, req.body));
  res.redirect('/propietarios');
}));
router.get('/propietarios/:id/editar', h(async (req, res) => {
  res.render('propietarios/form', { item: await repo.propietarios.find(req.params.id), action: `/propietarios/${req.params.id}?_method=PUT` });
}));
router.put('/propietarios/:id', upload.single('foto'), h(async (req, res) => {
  await repo.propietarios.update(req.params.id, await conFoto(req, req.body, await repo.propietarios.find(req.params.id)));
  res.redirect('/propietarios');
}));
router.delete('/propietarios/:id', h(async (req, res) => {
  const actual = await repo.propietarios.find(req.params.id);
  await repo.propietarios.remove(req.params.id);
  if (actual && actual.foto) await fotos.eliminar(actual.foto, 'personas');
  res.redirect('/propietarios');
}));

// ---------- Arrendatarios ----------
// Los codeudores llegan como codeudores[0][nombre], codeudores[1][nombre]... (cantidad ilimitada).
function normalizarArrendatario(body) {
  const lista = Array.isArray(body.codeudores) ? body.codeudores : Object.values(body.codeudores || {});
  const codeudores = lista
    .map(c => ({ nombre: (c.nombre || '').trim(), documento: (c.documento || '').trim(), expedicion: (c.expedicion || '').trim(), telefono: (c.telefono || '').trim(), correo: (c.correo || '').trim() }))
    .filter(c => c.nombre || c.documento || c.expedicion || c.telefono || c.correo);
  // Se limpian los campos del formato anterior (un solo codeudor).
  return { ...body, codeudores, codeudor_nombre: '', codeudor_documento: '', codeudor_telefono: '', codeudor_correo: '' };
}
router.get('/arrendatarios', h(async (req, res) => {
  const [items, proximos] = await Promise.all([repo.arrendatarios.all(), repo.proximosPagos()]);
  const proximoDe = {}; // si tiene varios contratos, el pago más cercano (ya vienen ordenados por fecha)
  proximos.forEach(p => { if (!proximoDe[p.arrendatario_id]) proximoDe[p.arrendatario_id] = p; });
  res.render('arrendatarios/list', { items, proximoDe });
}));
router.get('/arrendatarios/nuevo', (req, res) => {
  res.render('arrendatarios/form', { item: {}, action: '/arrendatarios' });
});
router.post('/arrendatarios', upload.single('foto'), h(async (req, res) => {
  await repo.crear('arrendatarios', await conFoto(req, normalizarArrendatario(req.body)));
  res.redirect('/arrendatarios');
}));
router.get('/arrendatarios/:id/editar', h(async (req, res) => {
  res.render('arrendatarios/form', { item: await repo.arrendatarios.find(req.params.id), action: `/arrendatarios/${req.params.id}?_method=PUT` });
}));
router.put('/arrendatarios/:id', upload.single('foto'), h(async (req, res) => {
  await repo.arrendatarios.update(req.params.id, await conFoto(req, normalizarArrendatario(req.body), await repo.arrendatarios.find(req.params.id)));
  res.redirect('/arrendatarios');
}));
router.delete('/arrendatarios/:id', h(async (req, res) => {
  const actual = await repo.arrendatarios.find(req.params.id);
  await repo.arrendatarios.remove(req.params.id);
  if (actual && actual.foto) await fotos.eliminar(actual.foto, 'personas');
  res.redirect('/arrendatarios');
}));

// ---------- Inmuebles ----------
router.get('/inmuebles', h(async (req, res) => {
  const [items, uso] = await Promise.all([repo.inmueblesConPropietario(), inmobiliarias.usoInmuebles()]);
  res.render('inmuebles/list', { items, uso, limite: !!req.query.limite });
}));
const { desdeFormulario, CATALOGO } = require('../services/caracteristicas');
const limpiarCar = b => { const { sel, cant, otras, descripcion_extra, ...r } = b; return r; };
// Campos del sitio web: solo se tocan si el formulario los trae (adicional activo).
const sitio = require('../services/sitio');
function camposWeb(b) {
  const { sitio_form, publicar_web, operacion, precio_web, barrio, ciudad, area, titulo_web, descripcion_web, ...r } = b;
  if (!sitio_form) return r;
  const t = (x, n) => String(x == null ? '' : x).trim().slice(0, n);
  return {
    ...r, publicar_web: publicar_web === 'si' ? 'si' : '', operacion: sitio.OPERACIONES.includes(operacion) ? operacion : 'Arriendo',
    precio_web: Number(String(precio_web || '').replace(/[^\d]/g, '')) || 0, barrio: t(barrio, 80), ciudad: t(ciudad, 80),
    area: Math.max(0, Number(area) || 0), titulo_web: t(titulo_web, 120), descripcion_web: t(descripcion_web, 2000),
  };
}
const formWeb = async () => ({ sitioActivo: (await sitio.de()).activo, operaciones: sitio.OPERACIONES });
// Límite de inmuebles del plan de la inmobiliaria.
const sinCupo = async () => !(await inmobiliarias.usoInmuebles()).cabe;
router.get('/inmuebles/nuevo', h(async (req, res) => {
  if (await sinCupo()) return res.redirect('/inmuebles?limite=1');
  res.render('inmuebles/form', { catalogo: CATALOGO, item: {}, propietarios: await repo.propietarios.all(), action: '/inmuebles', ...(await formWeb()) });
}));
router.post('/inmuebles', upload.array('fotos', 10), h(async (req, res) => {
  if (await sinCupo()) return res.redirect('/inmuebles?limite=1');
  const nombres = await fotos.guardar(req.files);
  await repo.crear('inmuebles', { ...camposWeb(limpiarCar(req.body)), ...desdeFormulario(req.body), fotos: nombres });
  res.redirect('/inmuebles');
}));
router.get('/inmuebles/:id/editar', h(async (req, res) => {
  res.render('inmuebles/form', {
    catalogo: CATALOGO,
    item: await repo.inmuebles.find(req.params.id),
    propietarios: await repo.propietarios.all(),
    action: `/inmuebles/${req.params.id}?_method=PUT`,
    ...(await formWeb()),
  });
}));
router.put('/inmuebles/:id', upload.array('fotos', 10), h(async (req, res) => {
  const actual = await repo.inmuebles.find(req.params.id);
  const nuevas = await fotos.guardar(req.files);
  await repo.inmuebles.update(req.params.id, { ...camposWeb(limpiarCar(req.body)), ...desdeFormulario(req.body), fotos: [...((actual && actual.fotos) || []), ...nuevas] });
  res.redirect('/inmuebles');
}));
router.post('/inmuebles/:id/fotos/:foto/eliminar', h(async (req, res) => {
  const actual = await repo.inmuebles.find(req.params.id);
  const foto = path.basename(req.params.foto);
  await repo.inmuebles.update(req.params.id, { fotos: ((actual && actual.fotos) || []).filter(f => f !== foto) });
  await fotos.eliminar(foto);
  res.redirect(`/inmuebles/${req.params.id}/editar`);
}));
router.delete('/inmuebles/:id', h(async (req, res) => {
  await repo.inmuebles.remove(req.params.id);
  res.redirect('/inmuebles');
}));

// ---------- Contratos ----------
router.get('/contratos', h(async (req, res) => {
  res.render('contratos/list', { items: await repo.contratosDetallados() });
}));
// Datos para el panel de "datos faltantes" del formulario de contratos.
router.get('/contratos/datos.json', h(async (req, res) => {
  const [propietarios, arrendatarios, inmuebles, servicios] = await Promise.all([
    repo.propietarios.all(), repo.arrendatarios.all(), repo.inmuebles.all(), repo.servicios.all(),
  ]);
  res.json({ propietarios, arrendatarios, inmuebles, servicios });
}));
router.get('/contratos/nuevo', h(async (req, res) => {
  const [inmuebles, arrendatarios, propietarios] = await Promise.all([
    repo.inmuebles.all(), repo.arrendatarios.all(), repo.propietarios.all(),
  ]);
  res.render('contratos/form', { item: {}, action: '/contratos', inmuebles, arrendatarios, propietarios });
}));
// Mandato: inmuebles_ids llega como texto (uno) o lista (varios); comisión numérica.
function normalizarContrato(b) {
  const num = v => Number(String(v || '0').replace(',', '.')) || 0;
  const base = { inmuebles_ids: [], comision: 0, valor_venta: 0, exclusividad: 'No' };
  if (b.tipo_contrato === 'Mandato') {
    return {
      ...b, ...base, inmuebles_ids: [].concat(b.inmuebles_ids || []).filter(Boolean), comision: num(b.comision), canon_inicial: num(b.canon_inicial),
      inmueble_id: '', arrendatario_id: '', canon: 0, dia_pago: 0,
    };
  }
  if (b.tipo_contrato === 'Corretaje') {
    // Corretaje: el propietario encarga la venta de un inmueble; se registra el valor de venta.
    return {
      ...b, ...base, comision: num(b.comision), valor_venta: num(b.valor_venta),
      exclusividad: b.exclusividad === 'Sí' ? 'Sí' : 'No', arrendatario_id: '', canon: 0, dia_pago: 0,
    };
  }
  return { ...b, ...base, tipo_contrato: 'Arrendamiento' };
}
const normalizarConDuracion = b => ({ ...normalizarContrato(b), duracion_meses: Number(b.duracion_meses) || 0 });
router.post('/contratos', h(async (req, res) => {
  await repo.crear('contratos', normalizarConDuracion(req.body));
  res.redirect('/contratos');
}));
router.get('/contratos/:id/editar', h(async (req, res) => {
  const [item, inmuebles, arrendatarios, propietarios] = await Promise.all([
    repo.contratos.find(req.params.id), repo.inmuebles.all(), repo.arrendatarios.all(), repo.propietarios.all(),
  ]);
  res.render('contratos/form', { item, action: `/contratos/${req.params.id}?_method=PUT`, inmuebles, arrendatarios, propietarios });
}));
router.put('/contratos/:id', h(async (req, res) => {
  await repo.contratos.update(req.params.id, normalizarConDuracion(req.body));
  res.redirect('/contratos');
}));
router.delete('/contratos/:id', h(async (req, res) => {
  await repo.contratos.remove(req.params.id);
  res.redirect('/contratos');
}));

// ---------- PDF / Word de contratos (arrendamiento y administración/mandato) ----------
// Con ?formato=word se descarga en Word: con la plantilla propia de la inmobiliaria si subió una.
router.get('/contratos/:id/pdf', h(async (req, res, next) => {
  const c = await repo.contratos.find(req.params.id);
  if (!c) return res.status(404).send('Contrato no encontrado');
  const tipo = c.tipo_contrato || 'Arrendamiento';
  const clave = tipo === 'Mandato' ? 'contrato-administracion' : (tipo === 'Arrendamiento' ? 'contrato-arrendamiento' : null);
  if (!clave) return res.status(404).send('Aún no hay formato de PDF para este tipo de contrato.');
  const d = clave === 'contrato-administracion' ? await documentos.contratoAdministracion(c) : await documentos.contratoArrendamiento(c);
  await entregarDocumento(req, res, next, clave, d);
}));

// ---------- Pagos (cánones y mora) ----------
// Periodo de un pago: año y mes se eligen en listas (AAAA-MM). Los guardados a mano («1», «2026-1») se
// sugieren corregidos al editar: el mes escrito y el año de la fecha de pago.
const MESES_PAGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const periodoValido = p => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p || ''));
function partesPeriodo(item) {
  const p = String(item.periodo || '').trim();
  let m = p.match(/^(\d{4})\D+(\d{1,2})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return { anio: +m[1], mes: +m[2], raro: periodoValido(p) ? '' : p };
  m = p.match(/^(\d{1,2})$/);
  const anioFecha = Number(String(item.fecha_pago || '').slice(0, 4)) || 0;
  if (m && +m[1] >= 1 && +m[1] <= 12) return { anio: anioFecha, mes: +m[1], raro: p };
  return { anio: 0, mes: 0, raro: p };
}
function periodoDe(b) {
  const a = Number(b.periodo_anio), m = Number(b.periodo_mes);
  delete b.periodo_anio; delete b.periodo_mes;
  if (!(a >= 2000 && a <= 2100) || !(m >= 1 && m <= 12)) return null;
  return `${a}-${String(m).padStart(2, '0')}`;
}
// Volver a la consulta por meses después de editar (solo rutas internas de la consulta).
const volverDe = v => (/^\/pagos\/consulta(\?[^\s]*)?$/.test(String(v || '')) && !String(v).startsWith('//') ? String(v) : '');
const destinoPagos = req => volverDe(req.body.volver || req.query.volver) || '/pagos';
async function formPago(res, item, action, volver, error) {
  const actual = new Date().getFullYear();
  const per = partesPeriodo(item);
  const desde = Math.min(actual - 3, per.anio || actual), hasta = Math.max(actual + 1, per.anio || actual);
  const anios = []; for (let a = hasta; a >= desde; a--) anios.push(a);
  res.render('pagos/form', { item, action, contratos: await repo.contratosArrendamiento(), per, anios, MESES: MESES_PAGO, volver, error: error || '' });
}

router.get('/pagos', h(async (req, res) => {
  res.render('pagos/list', { items: await repo.pagosDetallados(), volver: volverDe(req.query.volver), periodoValido });
}));
// Consulta dinámica: filas a elección × meses del año, con totales y exportación a Excel.
const consulta = require('../services/consulta');
router.get('/pagos/consulta', h(async (req, res) => {
  const qs = new URLSearchParams(req.query).toString();
  res.render('pagos/consulta', { m: await consulta.matriz(req.query), qs, volver: encodeURIComponent('/pagos/consulta' + (qs ? '?' + qs : '')) });
}));
router.get('/pagos/consulta.csv', h(async (req, res) => {
  const m = await consulta.matriz(req.query);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="consulta-canones-${m.op.anio}.csv"`);
  res.send(consulta.csv(m, req.app.locals.cop));
}));
router.get('/pagos/nuevo', h(async (req, res) => {
  const contratos = await repo.contratosArrendamiento();
  // Desde el tablero (Próximos pagos) o la consulta llega el contrato y el periodo para dejar el formulario prellenado.
  const c = contratos.find(k => k.id === String(req.query.contrato_id || ''));
  const periodo = periodoValido(req.query.periodo) ? String(req.query.periodo) : '';
  const item = c ? { contrato_id: c.id, periodo, valor: c.canon_vigente || '' } : {};
  await formPago(res, item, '/pagos', volverDe(req.query.volver));
}));
router.post('/pagos', h(async (req, res) => {
  const d = numeros(req.body, ['valor', 'dias_mora']);
  const volver = volverDe(d.volver); delete d.volver;
  d.periodo = periodoDe(d);
  if (!d.periodo) return formPago(res.status(400), d, '/pagos', volver, 'Elija el año y el mes del periodo.');
  // Registrar un pago aplica automáticamente la regla de negocio de mora (repo.registrarPago).
  await repo.registrarPago(d);
  res.redirect(volver || '/pagos');
}));
router.get('/pagos/:id/editar', h(async (req, res) => {
  const item = await repo.pagos.find(req.params.id);
  if (!item) return res.redirect(destinoPagos(req));
  const volver = volverDe(req.query.volver);
  await formPago(res, item, `/pagos/${req.params.id}?_method=PUT`, volver);
}));
router.put('/pagos/:id', h(async (req, res) => {
  const d = numeros(req.body, ['valor', 'dias_mora']);
  const volver = volverDe(d.volver); delete d.volver;
  d.periodo = periodoDe(d);
  if (!d.periodo) return formPago(res.status(400), { ...d, id: req.params.id }, `/pagos/${req.params.id}?_method=PUT`, volver, 'Elija el año y el mes del periodo.');
  await repo.pagos.update(req.params.id, d);
  res.redirect(volver || '/pagos');
}));
router.delete('/pagos/:id', h(async (req, res) => {
  await repo.pagos.remove(req.params.id);
  res.redirect(destinoPagos(req));
}));

// ---------- Incrementos ----------
router.get('/incrementos', h(async (req, res) => {
  res.render('incrementos/list', { items: await repo.incrementosDetallados() });
}));
router.get('/incrementos/nuevo', h(async (req, res) => {
  res.render('incrementos/form', { item: {}, action: '/incrementos', contratos: await repo.contratosArrendamiento(), parametros: await require('../services/parametros').cargar() });
}));
// Ley 820 de 2003, art. 20: en vivienda urbana el incremento anual no puede superar el 100% del IPC del año anterior.
// El tope sale del IPC de ese año registrado en Parámetros; si no está registrado, no se puede validar y se acepta.
async function validarTopeIncremento(d) {
  const contrato = await repo.contratos.find(d.contrato_id);
  const inmueble = contrato ? await repo.inmuebles.find(contrato.inmueble_id) : null;
  if (!inmueble || inmueble.tipo !== 'Vivienda urbana') return null;
  const P = require('../services/parametros');
  const anio = Number(String(d.fecha || '').slice(0, 4)) - 1;
  const tope = P.ipcAnio(await P.cargar(), anio);
  if (tope === null || !(Number(d.porcentaje) > tope)) return null;
  const f = n => Number(n).toLocaleString('es-CO');
  return `El incremento de ${f(d.porcentaje)}% supera el tope legal de ${f(tope)}% (100% del IPC de ${anio}, Ley 820 de 2003, art. 20). Ajuste el porcentaje.`;
}
const formIncremento = async (res, item, action, error) => res.status(400).render('incrementos/form', { item, action, contratos: await repo.contratosArrendamiento(), parametros: await require('../services/parametros').cargar(), error });
router.post('/incrementos', h(async (req, res) => {
  const d = numeros(req.body, ['porcentaje', 'canon_anterior', 'canon_nuevo', 'aplicado']);
  const error = await validarTopeIncremento(d);
  if (error) return formIncremento(res, d, '/incrementos', error);
  await repo.crear('incrementos', d);
  res.redirect('/incrementos');
}));
router.get('/incrementos/:id/editar', h(async (req, res) => {
  res.render('incrementos/form', { item: await repo.incrementos.find(req.params.id), action: `/incrementos/${req.params.id}?_method=PUT`, contratos: await repo.contratosArrendamiento(), parametros: await require('../services/parametros').cargar() });
}));
router.put('/incrementos/:id', h(async (req, res) => {
  const d = numeros(req.body, ['porcentaje', 'canon_anterior', 'canon_nuevo', 'aplicado']);
  d.aplicado = Number(d.aplicado) ? 1 : 0;
  const error = await validarTopeIncremento(d);
  if (error) return formIncremento(res, { ...d, id: req.params.id }, `/incrementos/${req.params.id}?_method=PUT`, error);
  await repo.incrementos.update(req.params.id, d);
  // El canon vigente se calcula desde los incrementos aplicados (rige desde la fecha de cada uno).
  res.redirect('/incrementos');
}));
// Carta de comunicación del incremento al arrendatario (imprimible).
router.get('/incrementos/:id/carta', h(async (req, res, next) => {
  const inc = await repo.incrementos.find(req.params.id);
  if (!inc) return res.status(404).send('Incremento no encontrado');
  await entregarDocumento(req, res, next, 'carta-incremento', await documentos.cartaIncremento(inc));
}));

// ---------- Sitio web (adicional) ----------
// La inmobiliaria escribe la presentación y el contacto de su página y elige qué inmuebles publicar.
router.get('/sitio-web', h(async (req, res) => {
  const [conf, todos] = await Promise.all([sitio.de(), repo.inmueblesConPropietario()]);
  const publicados = conf.activo ? await sitio.inmuebles(ctx.inmobiliaria()) : [];
  res.render('sitio-web/index', {
    conf, publicados, disponibles: todos.filter(i => (i.estado || 'Disponible') === 'Disponible'),
    noDisponibles: todos.filter(i => (i.estado || 'Disponible') !== 'Disponible' && i.publicar_web === 'si').length,
    adicional: sitio.ADICIONAL, ok: req.query.ok || '', error: req.query.error || '',
  });
}));
const volverSitio = (res, tipo, msg) => res.redirect('/sitio-web?' + tipo + '=' + encodeURIComponent(msg));
router.post('/sitio-web', h(async (req, res) => {
  if (!(await sitio.de()).activo) return volverSitio(res, 'error', 'El sitio web no está activo.');
  try { await sitio.guardarContenido(req.body); volverSitio(res, 'ok', 'Datos del sitio guardados.'); } catch (e) { volverSitio(res, 'error', e.message); }
}));
router.post('/sitio-web/publicar', h(async (req, res) => {
  if (!(await sitio.de()).activo) return volverSitio(res, 'error', 'El sitio web no está activo.');
  const marcados = new Set([].concat(req.body.publicar || []).map(String));
  const disponibles = (await repo.inmuebles.all()).filter(i => (i.estado || 'Disponible') === 'Disponible');
  let n = 0;
  for (const i of disponibles) {
    const quiere = marcados.has(String(i.id)) ? 'si' : '';
    if ((i.publicar_web || '') !== quiere) { await repo.inmuebles.update(i.id, { publicar_web: quiere }); n++; }
  }
  volverSitio(res, 'ok', n ? `Listo: ${n} inmueble${n === 1 ? '' : 's'} actualizado${n === 1 ? '' : 's'}.` : 'No hubo cambios.');
}));

// ---------- Plantillas editables ----------
const plantillas = require('../services/plantillas');
const documentos = require('../services/documentos');
const docxHeaders = (res, nombre) => res.set({
  'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'Content-Disposition': `attachment; filename="${String(nombre).replace(/[^\w.-]+/g, '_')}"`,
});
// Entrega un documento: vista para imprimir (PDF) o Word. En Word usa la plantilla propia si existe.
async function entregarDocumento(req, res, next, clave, d) {
  const doc = documentos.DOCS[clave];
  const propia = await plantillas.leer(clave);
  if (req.query.formato === 'word' && propia) return docxHeaders(res, d.nombre + '.docx').send(plantillas.llenar(propia.buf, documentos.paraWord(d)));
  word.salida(req, res, next, doc.vista, { ...documentos.paraVista(d), personalizada: !!propia }, d.nombre, doc.opciones);
}
const subirDocx = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /\.docx$/i.test(file.originalname)),
});
router.get('/plantillas', h(async (req, res) => {
  const lista = await Promise.all(Object.entries(plantillas.CATALOGO).map(async ([clave, p]) => {
    const propia = await plantillas.leer(clave);
    return { clave, ...p, actuales: documentos.valoresInmobiliaria(clave), propia: propia ? { fecha: propia.fecha, original: propia.original, desconocidos: plantillas.camposDesconocidos(clave, propia.buf) } : null };
  }));
  const empresaSvc = require('../services/empresa');
  res.render('plantillas/list', {
    lista, deInmobiliaria: documentos.DE_LA_INMOBILIARIA, logoPropio: !!((require('../services/logo').actualCargado() || {}).propio),
    empresaCampos: empresaSvc.CAMPOS, empresaValores: empresaSvc.valores(), empresaDefecto: empresaSvc.porDefecto(),
    parametros: await require('../services/parametros').cargar(), P: require('../services/parametros'),
    ok: req.query.ok || '', error: req.query.error || '',
  });
}));
// Plantilla base: el documento original con {campos} en lugar de los datos, listo para editar en Word.
router.get('/plantillas/:clave/base', h(async (req, res, next) => {
  const { clave } = req.params;
  if (!plantillas.existe(clave)) return res.status(404).send('Plantilla no encontrada');
  const doc = documentos.DOCS[clave];
  res.render(doc.vista, documentos.base(clave), async (err, html) => {
    if (err) return next(err);
    try {
      const buf = await word.htmlADocx(html, { titulo: 'Plantilla ' + doc.titulo, ...doc.opciones });
      docxHeaders(res, `Plantilla_${clave}.docx`).send(buf);
    } catch (e) { next(e); }
  });
}));
router.get('/plantillas/:clave/actual', h(async (req, res) => {
  const propia = await plantillas.leer(req.params.clave);
  if (!propia) return res.redirect('/plantillas');
  docxHeaders(res, `Plantilla_${req.params.clave}_actual.docx`).send(propia.buf);
}));
// Logo de la inmobiliaria: membrete de contratos y cartas, y menú del sistema.
const subirLogo = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 } });
router.post('/plantillas/logo', (req, res, next) => subirLogo.single('logo')(req, res, err => {
  if (err) return res.redirect('/plantillas?error=' + encodeURIComponent(err.code === 'LIMIT_FILE_SIZE' ? 'El logo pesa más de 1 MB.' : 'No se pudo recibir el logo.') + '#datos-inmobiliaria');
  next();
}), h(async (req, res) => {
  const logo = require('../services/logo');
  if (req.body.quitar) {
    await logo.quitar();
    return res.redirect('/plantillas?ok=' + encodeURIComponent('Se quitó el logo propio.') + '#datos-inmobiliaria');
  }
  if (!req.file) return res.redirect('/plantillas?error=' + encodeURIComponent('Elija una imagen PNG o JPG.') + '#datos-inmobiliaria');
  try { await logo.guardar(req.file.buffer, req.file.mimetype); } catch (e) {
    return res.redirect('/plantillas?error=' + encodeURIComponent(e.message) + '#datos-inmobiliaria');
  }
  res.redirect('/plantillas?ok=' + encodeURIComponent('Logo guardado. Ya sale en los contratos y las cartas.') + '#datos-inmobiliaria');
}));
// Datos de la inmobiliaria (nombre, NIT, representante, teléfonos…) que usan todos los documentos.
router.post('/plantillas/empresa', h(async (req, res) => {
  await require('../services/empresa').guardar(req.body);
  res.redirect('/plantillas?ok=' + encodeURIComponent('Datos de la inmobiliaria guardados. Ya se usan en todos los documentos.') + '#datos-inmobiliaria');
}));
// Recalcular la mora de los pagos ya registrados: primero muestra los cambios, luego los guarda.
router.get('/plantillas/parametros/recalcular', h(async (req, res) => {
  res.render('plantillas/recalcular', await repo.recalcularMora(false));
}));
router.post('/plantillas/parametros/recalcular', h(async (req, res) => {
  const { cambios } = await repo.recalcularMora(true);
  res.redirect('/plantillas?ok=' + encodeURIComponent(cambios.length ? `Mora recalculada: ${cambios.length} pago${cambios.length === 1 ? '' : 's'} actualizado${cambios.length === 1 ? '' : 's'}.` : 'No había pagos por recalcular.') + '#parametros');
}));
// Parámetros de cálculo: interés de mora, días de gracia, IPC y puntos adicionales.
router.post('/plantillas/parametros', h(async (req, res) => {
  try {
    await require('../services/parametros').guardar(req.body);
    res.redirect('/plantillas?ok=' + encodeURIComponent('Parámetros guardados.') + '#parametros');
  } catch (e) { res.redirect('/plantillas?error=' + encodeURIComponent(e.message) + '#parametros'); }
}));
router.post('/plantillas/:clave', (req, res, next) => subirDocx.single('archivo')(req, res, err => {
  if (err) return res.redirect('/plantillas?error=' + encodeURIComponent(err.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 5 MB.' : 'No se pudo recibir el archivo.'));
  next();
}), h(async (req, res) => {
  const { clave } = req.params;
  if (!plantillas.existe(clave)) return res.status(404).send('Plantilla no encontrada');
  if (!req.file) return res.redirect('/plantillas?error=' + encodeURIComponent('Elija un archivo de Word (.docx).'));
  const problema = plantillas.validar(clave, req.file.buffer);
  if (problema) return res.redirect('/plantillas?error=' + encodeURIComponent(problema));
  await plantillas.guardar(clave, req.file.buffer, req.file.originalname);
  res.redirect('/plantillas?ok=' + encodeURIComponent('Plantilla guardada. Desde ahora este documento en Word usa su diseño.'));
}));
router.post('/plantillas/:clave/restaurar', h(async (req, res) => {
  if (!plantillas.existe(req.params.clave)) return res.status(404).send('Plantilla no encontrada');
  await plantillas.restaurar(req.params.clave);
  res.redirect('/plantillas?ok=' + encodeURIComponent('Se restauró la plantilla original.'));
}));
// Aplica el incremento: recalcula el canon del contrato (regla de negocio, repo.aplicarIncremento).
router.post('/incrementos/:id/aplicar', h(async (req, res) => {
  await repo.aplicarIncremento(req.params.id);
  res.redirect('/incrementos');
}));
router.delete('/incrementos/:id', h(async (req, res) => {
  await repo.incrementos.remove(req.params.id);
  res.redirect('/incrementos');
}));

// ---------- Mantenimientos ----------
const ESTADOS_MANT = ['Pendiente', 'En proceso', 'Terminado', 'Cancelado'];
const TIPOS_ARREGLO = ['Eléctrico', 'Plomería', 'Pintura', 'Humedades', 'Cerrajería', 'Carpintería', 'Otro'];
router.get('/mantenimientos', h(async (req, res) => {
  res.render('mantenimientos/list', { items: await repo.mantenimientosDetallados() });
}));
router.get('/mantenimientos/nuevo', h(async (req, res) => {
  res.render('mantenimientos/form', { item: {}, action: '/mantenimientos', inmuebles: await repo.inmuebles.all(), tipos: TIPOS_ARREGLO, estados: ESTADOS_MANT });
}));
router.post('/mantenimientos', h(async (req, res) => {
  const d = { ...req.body, valor: Number(req.body.valor) || 0 };
  if (!ESTADOS_MANT.includes(d.estado)) d.estado = 'Pendiente';
  if (d.estado === 'Terminado' && !d.fecha_terminacion) d.fecha_terminacion = new Date().toISOString().slice(0, 10);
  await repo.crear('mantenimientos', d);
  res.redirect('/mantenimientos');
}));
router.get('/mantenimientos/:id/editar', h(async (req, res) => {
  res.render('mantenimientos/form', { item: await repo.mantenimientos.find(req.params.id), action: `/mantenimientos/${req.params.id}?_method=PUT`, inmuebles: await repo.inmuebles.all(), tipos: TIPOS_ARREGLO, estados: ESTADOS_MANT });
}));
router.put('/mantenimientos/:id', h(async (req, res) => {
  const d = { ...req.body, valor: Number(req.body.valor) || 0 };
  if (!ESTADOS_MANT.includes(d.estado)) delete d.estado;
  if (d.estado === 'Terminado' && !d.fecha_terminacion) d.fecha_terminacion = new Date().toISOString().slice(0, 10);
  await repo.mantenimientos.update(req.params.id, d);
  res.redirect('/mantenimientos');
}));
router.delete('/mantenimientos/:id', h(async (req, res) => {
  await repo.mantenimientos.remove(req.params.id);
  res.redirect('/mantenimientos');
}));

// ---------- Servicios públicos (bloqueo de financiación por inmueble) ----------
router.get('/servicios', h(async (req, res) => {
  res.render('servicios/list', { filas: await repo.serviciosPorInmueble() });
}));
router.get('/servicios/nuevo', h(async (req, res) => {
  const inmueblesAll = await repo.inmuebles.all();
  const existentes = await repo.servicios.all();
  const conRegistro = new Set(existentes.map(s => s.inmueble_id));
  res.render('servicios/form', {
    item: { inmueble_id: req.query.inmueble_id || '' }, action: '/servicios',
    inmuebles: inmueblesAll.filter(i => !conRegistro.has(i.id)),
  });
}));
router.post('/servicios', h(async (req, res) => {
  const existente = (await repo.servicios.all()).find(s => s.inmueble_id === req.body.inmueble_id);
  if (existente) await repo.servicios.update(existente.id, req.body);
  else await repo.crear('servicios', req.body);
  res.redirect('/servicios');
}));
router.get('/servicios/:id/editar', h(async (req, res) => {
  const item = await repo.servicios.find(req.params.id);
  res.render('servicios/form', { item, action: `/servicios/${req.params.id}?_method=PUT`, inmuebles: [await repo.inmuebles.find(item.inmueble_id)].filter(Boolean) });
}));
router.put('/servicios/:id', h(async (req, res) => {
  await repo.servicios.update(req.params.id, req.body);
  res.redirect('/servicios');
}));
router.delete('/servicios/:id', h(async (req, res) => {
  await repo.servicios.remove(req.params.id);
  res.redirect('/servicios');
}));

// ---------- Impuestos prediales ----------
function normalizarPredial(b) {
  const total = Number(b.valor_total) || 0;
  const pagado = Number(b.valor_pagado) || 0;
  const pendiente = Math.max(0, total - pagado);
  const paraVenta = b.para_venta === 'Sí';
  return {
    ...b, valor_total: total, valor_pagado: pagado, valor_pendiente: pendiente,
    estado: pendiente === 0 ? 'Pagado' : 'Pendiente',
    para_venta: paraVenta ? 'Sí' : 'No', valor_venta: paraVenta ? (Number(b.valor_venta) || 0) : 0,
  };
}
router.get('/prediales', h(async (req, res) => {
  res.render('prediales/list', { items: await repo.predialesDetallados() });
}));
router.get('/prediales/nuevo', h(async (req, res) => {
  res.render('prediales/form', { item: {}, action: '/prediales', inmuebles: await repo.inmuebles.all() });
}));
router.post('/prediales', h(async (req, res) => {
  await repo.crear('prediales', normalizarPredial(req.body));
  res.redirect('/prediales');
}));
router.get('/prediales/:id/editar', h(async (req, res) => {
  res.render('prediales/form', { item: await repo.prediales.find(req.params.id), action: `/prediales/${req.params.id}?_method=PUT`, inmuebles: await repo.inmuebles.all() });
}));
router.put('/prediales/:id', h(async (req, res) => {
  await repo.prediales.update(req.params.id, normalizarPredial(req.body));
  res.redirect('/prediales');
}));
router.delete('/prediales/:id', h(async (req, res) => {
  await repo.prediales.remove(req.params.id);
  res.redirect('/prediales');
}));

module.exports = router;
