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
const h = fn => (req, res, next) => fn(req, res, next).catch(next);

// ---------- Tablero / Dashboard ----------
router.get('/', h(async (req, res) => {
  const [totales, vencimientos, moras, incrementosPendientes, proximos] = await Promise.all([
    dash.resumen(), dash.contratosProximosAVencer(0, 90), dash.arrendatariosEnMora(), dash.incrementosPendientes(), repo.proximosPagos(),
  ]);
  const pagosProximos = proximos.filter(p => p.dias <= 7); // atrasados, hoy y los próximos 7 días
  res.render('dashboard', { totales, vencimientos, moras, incrementosPendientes, pagosProximos, tasaMora: dash.TASA_MORA_MENSUAL });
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
  res.render('inmuebles/list', { items: await repo.inmueblesConPropietario() });
}));
const { desdeFormulario, CATALOGO } = require('../services/caracteristicas');
const limpiarCar = b => { const { sel, cant, otras, descripcion_extra, ...r } = b; return r; };
router.get('/inmuebles/nuevo', h(async (req, res) => {
  res.render('inmuebles/form', { catalogo: CATALOGO, item: {}, propietarios: await repo.propietarios.all(), action: '/inmuebles' });
}));
router.post('/inmuebles', upload.array('fotos', 10), h(async (req, res) => {
  const nombres = await fotos.guardar(req.files);
  await repo.crear('inmuebles', { ...limpiarCar(req.body), ...desdeFormulario(req.body), fotos: nombres });
  res.redirect('/inmuebles');
}));
router.get('/inmuebles/:id/editar', h(async (req, res) => {
  res.render('inmuebles/form', {
    catalogo: CATALOGO,
    item: await repo.inmuebles.find(req.params.id),
    propietarios: await repo.propietarios.all(),
    action: `/inmuebles/${req.params.id}?_method=PUT`,
  });
}));
router.put('/inmuebles/:id', upload.array('fotos', 10), h(async (req, res) => {
  const actual = await repo.inmuebles.find(req.params.id);
  const nuevas = await fotos.guardar(req.files);
  await repo.inmuebles.update(req.params.id, { ...limpiarCar(req.body), ...desdeFormulario(req.body), fotos: [...((actual && actual.fotos) || []), ...nuevas] });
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

// ---------- PDF de contratos (arrendamiento y administración/mandato) ----------
router.get('/contratos/:id/pdf', h(async (req, res, next) => {
  const c = await repo.contratos.find(req.params.id);
  if (!c) return res.status(404).send('Contrato no encontrado');
  const L = require('../services/letras');
  const E = require('../config/empresa');
  const tipo = c.tipo_contrato || 'Arrendamiento';
  if (tipo === 'Mandato') {
    const [prop, todosInm, servs] = await Promise.all([repo.propietarios.find(c.propietario_id), repo.inmuebles.all(), repo.servicios.all()]);
    const inms = (c.inmuebles_ids || []).map(id => todosInm.find(i => i.id === id)).filter(Boolean);
    const servicios = servs.filter(s => (c.inmuebles_ids || []).includes(s.inmueble_id));
    return word.salida(req, res, next, 'contratos/pdf/mandato', { c, prop: prop || {}, inms, servicios, L, E }, `Contrato_Administracion_${c.numero || c.id}`);
  }
  if (tipo === 'Arrendamiento') {
    const [arr, inm] = await Promise.all([repo.arrendatarios.find(c.arrendatario_id), repo.inmuebles.find(c.inmueble_id)]);
    const a = arr || {};
    const cods = (a.codeudores && a.codeudores.length) ? a.codeudores
      : (a.codeudor_nombre ? [{ nombre: a.codeudor_nombre, documento: a.codeudor_documento, expedicion: '', telefono: a.codeudor_telefono, correo: a.codeudor_correo }] : []);
    return word.salida(req, res, next, 'contratos/pdf/arrendamiento', { c, arr: a, inm: inm || {}, cods, L, E }, `Contrato_Arrendamiento_${c.numero || c.id}`);
  }
  res.status(404).send('Aún no hay formato de PDF para este tipo de contrato.');
}));

// ---------- Pagos (cánones y mora) ----------
router.get('/pagos', h(async (req, res) => {
  res.render('pagos/list', { items: await repo.pagosDetallados() });
}));
// Consulta dinámica: filas a elección × meses del año, con totales y exportación a Excel.
const consulta = require('../services/consulta');
router.get('/pagos/consulta', h(async (req, res) => {
  res.render('pagos/consulta', { m: await consulta.matriz(req.query), qs: new URLSearchParams(req.query).toString() });
}));
router.get('/pagos/consulta.csv', h(async (req, res) => {
  const m = await consulta.matriz(req.query);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="consulta-canones-${m.op.anio}.csv"`);
  res.send(consulta.csv(m, req.app.locals.cop));
}));
router.get('/pagos/nuevo', h(async (req, res) => {
  const contratos = await repo.contratosArrendamiento();
  // Desde el tablero (Próximos pagos) llega el contrato y el periodo para dejar el formulario prellenado.
  const c = contratos.find(k => k.id === String(req.query.contrato_id || ''));
  const periodo = /^\d{4}-\d{2}$/.test(String(req.query.periodo || '')) ? String(req.query.periodo) : '';
  const item = c ? { contrato_id: c.id, periodo, valor: c.canon_vigente || '' } : {};
  res.render('pagos/form', { item, action: '/pagos', contratos });
}));
router.post('/pagos', h(async (req, res) => {
  // Registrar un pago aplica automáticamente la regla de negocio de mora (repo.registrarPago).
  await repo.registrarPago(numeros(req.body, ['valor', 'dias_mora']));
  res.redirect('/pagos');
}));
router.get('/pagos/:id/editar', h(async (req, res) => {
  res.render('pagos/form', { item: await repo.pagos.find(req.params.id), action: `/pagos/${req.params.id}?_method=PUT`, contratos: await repo.contratosArrendamiento() });
}));
router.put('/pagos/:id', h(async (req, res) => {
  await repo.pagos.update(req.params.id, numeros(req.body, ['valor', 'dias_mora']));
  res.redirect('/pagos');
}));
router.delete('/pagos/:id', h(async (req, res) => {
  await repo.pagos.remove(req.params.id);
  res.redirect('/pagos');
}));

// ---------- Incrementos ----------
router.get('/incrementos', h(async (req, res) => {
  res.render('incrementos/list', { items: await repo.incrementosDetallados() });
}));
router.get('/incrementos/nuevo', h(async (req, res) => {
  res.render('incrementos/form', { item: {}, action: '/incrementos', contratos: await repo.contratosArrendamiento() });
}));
router.post('/incrementos', h(async (req, res) => {
  await repo.crear('incrementos', numeros(req.body, ['porcentaje', 'canon_anterior', 'canon_nuevo', 'aplicado']));
  res.redirect('/incrementos');
}));
router.get('/incrementos/:id/editar', h(async (req, res) => {
  res.render('incrementos/form', { item: await repo.incrementos.find(req.params.id), action: `/incrementos/${req.params.id}?_method=PUT`, contratos: await repo.contratosArrendamiento() });
}));
router.put('/incrementos/:id', h(async (req, res) => {
  const d = numeros(req.body, ['porcentaje', 'canon_anterior', 'canon_nuevo', 'aplicado']);
  d.aplicado = Number(d.aplicado) ? 1 : 0;
  await repo.incrementos.update(req.params.id, d);
  // El canon vigente se calcula desde los incrementos aplicados (rige desde la fecha de cada uno).
  res.redirect('/incrementos');
}));
// Carta de comunicación del incremento al arrendatario (imprimible).
// Campos de la carta de incremento (los mismos que ofrece la plantilla editable, ver services/plantillas.js).
async function camposCarta(inc) {
  const contrato = await repo.contratos.find(inc.contrato_id);
  const [arr, inm] = await Promise.all([
    contrato ? repo.arrendatarios.find(contrato.arrendatario_id) : null,
    contrato ? repo.inmuebles.find(contrato.inmueble_id) : null,
  ]);
  const empresa = require('../config/empresa');
  const LT = require('../services/letras');
  const v = x => (x === undefined || x === null || String(x).trim() === '') ? '________' : String(x);
  const fmt = (d, pad = true) => `${pad ? String(d.getUTCDate()).padStart(2, '0') : d.getUTCDate()} de ${LT.MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
  const ini = new Date(inc.fecha + 'T12:00:00Z');
  const fin = new Date(ini); fin.setUTCFullYear(fin.getUTCFullYear() + 1); fin.setUTCDate(fin.getUTCDate() - 1);
  const hoyD = new Date(Date.now() - 5 * 3600 * 1000); // hora de Colombia
  const ciudad = String(empresa.ciudad || 'Armenia').split(',')[0].trim();
  const anioIPC = ini.getUTCFullYear() - 1;
  const cop = n => '$' + (Math.round(Number(n) || 0)).toLocaleString('es-CO');
  return {
    ciudad,
    fecha_hoy: fmt(hoyD),
    arrendatario_nombre: v(arr && arr.nombre),
    arrendatario_documento: v(arr && arr.documento),
    inmueble_direccion: v(inm && inm.direccion),
    contrato_numero: v(contrato && contrato.numero),
    tipo_incremento: v(inc.tipo),
    porcentaje: String(inc.porcentaje),
    texto_ipc: /IPC/i.test(inc.tipo || '') ? ` (valor IPC del año ${anioIPC})` : '',
    anio_ipc: String(anioIPC),
    fecha_efectiva: fmt(ini),
    fecha_fin_vigencia: fmt(fin, false),
    canon_anterior: cop(inc.canon_anterior),
    canon_nuevo: cop(inc.canon_nuevo),
    canon_nuevo_letras: String(LT.pesosEnLetras(inc.canon_nuevo)).replace(/\s*\(\$.*$/, '').toUpperCase(),
    empresa_nombre: empresa.nombre ? 'Espacio & Estilo Inmobiliaria' : '',
    empresa_telefono: String(empresa.telefono || '').replace(/\D/g, ''),
    representante: v(empresa.representante),
    representante_cedula: v(empresa.cedula),
    representante_expedicion: v(empresa.cedula_expedicion || ciudad + ', Quindío'),
  };
}
const OPC_CARTA = { numeroPagina: false, margenes: { top: 1020, right: 1250, bottom: 900, left: 1250, header: 400, footer: 400 } };

router.get('/incrementos/:id/carta', h(async (req, res, next) => {
  const inc = await repo.incrementos.find(req.params.id);
  if (!inc) return res.status(404).send('Incremento no encontrado');
  const c = await camposCarta(inc);
  const nombre = `Carta_Incremento_${inc.numero || inc.id}`;
  const propia = await plantillas.leer('carta-incremento');
  // Word con la plantilla que subió la inmobiliaria (si hay una); si no, el diseño original.
  if (req.query.formato === 'word' && propia) {
    const buf = plantillas.llenar(propia.buf, c);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${nombre.replace(/[^\w.-]+/g, '_')}.docx"`,
    });
    return res.send(buf);
  }
  const diasAnticipacion = Math.round((new Date(inc.fecha).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  word.salida(req, res, next, 'incrementos/carta', { c, diasAnticipacion, personalizada: !!propia }, nombre, OPC_CARTA);
}));

// ---------- Plantillas editables ----------
const plantillas = require('../services/plantillas');
const subirDocx = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /\.docx$/i.test(file.originalname)),
});
const docxHeaders = (res, nombre) => res.set({
  'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'Content-Disposition': `attachment; filename="${nombre}"`,
});
router.get('/plantillas', h(async (req, res) => {
  const lista = await Promise.all(Object.entries(plantillas.CATALOGO).map(async ([clave, p]) => {
    const propia = await plantillas.leer(clave);
    return { clave, ...p, propia: propia ? { fecha: propia.fecha, original: propia.original, desconocidos: plantillas.camposDesconocidos(clave, propia.buf) } : null };
  }));
  res.render('plantillas/list', { lista, ok: req.query.ok || '', error: req.query.error || '' });
}));
// Plantilla base: la carta original con {campos} en lugar de los datos, lista para editar en Word.
router.get('/plantillas/:clave/base', h(async (req, res, next) => {
  if (req.params.clave !== 'carta-incremento') return res.status(404).send('Plantilla no encontrada');
  const c = Object.fromEntries(plantillas.CATALOGO['carta-incremento'].campos.map(([k]) => [k, '{' + k + '}']));
  res.render('incrementos/carta', { c, diasAnticipacion: 99, personalizada: false }, async (err, html) => {
    if (err) return next(err);
    try {
      const buf = await word.htmlADocx(html, { titulo: 'Plantilla carta de incremento', ...OPC_CARTA });
      docxHeaders(res, 'Plantilla_Carta_Incremento.docx').send(buf);
    } catch (e) { next(e); }
  });
}));
router.get('/plantillas/:clave/actual', h(async (req, res) => {
  const propia = await plantillas.leer(req.params.clave);
  if (!propia) return res.redirect('/plantillas');
  docxHeaders(res, `Plantilla_${req.params.clave}_actual.docx`).send(propia.buf);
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
  res.redirect('/plantillas?ok=' + encodeURIComponent('Plantilla guardada. Desde ahora la carta en Word usa su diseño.'));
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
