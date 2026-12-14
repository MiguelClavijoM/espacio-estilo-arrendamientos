// Documentos descargables (contratos y cartas) y sus campos.
// Cada documento se arma solo con campos de texto (f) y, si aplica, una lista repetible (codeudores).
// Así la misma vista sirve para:
//  - el documento real (campos con los datos del registro),
//  - la plantilla base en Word (campos escritos como {campo}), que la inmobiliaria puede editar.
const repo = require('./repo');
const L = require('./letras');
const E = require('../config/empresa');

const v = x => (x === undefined || x === null || String(x).trim() === '') ? '________' : String(x);
const sinPunto = x => v(x).replace(/\.\s*$/, '');
const cop = n => '$' + (Math.round(Number(n) || 0)).toLocaleString('es-CO');
const unir = (arr, sep) => arr.length ? arr.join(sep) : '________';
const hoyCol = () => new Date(Date.now() - 5 * 3600 * 1000); // hora de Colombia

// Datos de la inmobiliaria, comunes a los contratos.
const camposEmpresa = () => ({
  empresa_nombre: E.nombre || '',
  empresa_nit: String(E.nit || '').replace(/\./g, '') || '________',
  empresa_matricula: v(E.matricula_mercantil),
  empresa_lema: E.lema || '',
  empresa_direccion: v(E.direccion_contrato),
  empresa_direccion_pago: v(E.direccion_pago),
  empresa_telefono: v(E.telefono_contrato),
  empresa_celular: v(E.celular_contrato),
  empresa_correo: v(E.correo_contrato),
  representante: v(E.representante),
  representante_mayus: v(E.representante).toUpperCase(),
  representante_cedula: v(E.cedula),
  representante_expedicion: v(E.cedula_expedicion),
  representante_expedicion_ciudad: v(String(E.cedula_expedicion || '').split(',')[0]),
});
const CAMPOS_EMPRESA = [
  ['empresa_nombre', 'Nombre de la inmobiliaria', 'ESPACIO & ESTILO INMOBILIARIA'],
  ['empresa_nit', 'NIT de la inmobiliaria', '900000000'],
  ['empresa_matricula', 'Matrícula mercantil', '283885'],
  ['empresa_lema', 'Lema del pie de página', 'Compra y venta, arriendos…'],
  ['empresa_direccion', 'Dirección de la oficina', 'Carrera 13 Nro. 17-39 Local 1'],
  ['empresa_direccion_pago', 'Dirección donde se paga el canon', 'Carrera 13 Nro. 17-39 Local 1…'],
  ['empresa_telefono', 'Teléfono de la inmobiliaria', '323-3056-830'],
  ['empresa_celular', 'Celular de la inmobiliaria', '320-6679-865'],
  ['empresa_correo', 'Correo de la inmobiliaria', 'correo@ejemplo.com'],
  ['representante', 'Nombre del representante legal', 'Nombre Apellido'],
  ['representante_mayus', 'Nombre del representante en MAYÚSCULAS', 'NOMBRE APELLIDO'],
  ['representante_cedula', 'Cédula del representante', '00.000.000'],
  ['representante_expedicion', 'Lugar de expedición de la cédula', 'Armenia, Quindío'],
  ['representante_expedicion_ciudad', 'Ciudad de expedición (sin departamento)', 'Armenia'],
];

const DOCS = {
  'contrato-arrendamiento': {
    titulo: 'Contrato de arrendamiento',
    descripcion: 'Contrato de vivienda urbana con el arrendatario y sus codeudores. Se descarga desde Contratos.',
    vista: 'contratos/pdf/arrendamiento',
    opciones: {},
    campos: [
      ['contrato_numero', 'Número del contrato', 'C-003'],
      ['arrendatario_nombre', 'Nombre del arrendatario en MAYÚSCULAS', 'LAURA JIMÉNEZ ORTIZ'],
      ['arrendatario_documento', 'Documento del arrendatario', '1.094.556.221'],
      ['arrendatario_expedicion', 'Lugar de expedición del documento', 'Armenia'],
      ['arrendatario_telefono', 'Teléfono del arrendatario', '3112223344'],
      ['arrendatario_correo', 'Correo del arrendatario', 'laura@ejemplo.com'],
      ['inmueble_direccion', 'Dirección del inmueble', 'Cra 14 #12-30 Apto 301, Armenia'],
      ['inmueble_descripcion', 'Descripción del inmueble (lo que tiene)', 'tres habitaciones, dos baños…'],
      ['num_personas', 'Número de personas que lo habitarán', 'cuatro (4)'],
      ['duracion', 'Duración del contrato', 'un (1) año'],
      ['fecha_inicio', 'Fecha de inicio, en letras', 'Día cinco (5), mes uno (1) de dos mil veintiséis (2026)'],
      ['fecha_fin', 'Fecha de terminación, en letras', 'día veinticinco (25), mes uno (1) de dos mil veintisiete (2027)'],
      ['canon_letras', 'Canon en letras y números', 'NOVECIENTOS CINCUENTA MIL PESOS M/CTE ($950.000)'],
      ['fecha_firma', 'Fecha de firma, en letras', 'el día cinco (5) del mes uno (1) del año dos mil veintiséis (2026)'],
      ['y_codeudor', 'Texto « y EL CODEUDOR» si hay codeudores (vacío si no)', ' y EL CODEUDOR'],
    ].concat(CAMPOS_EMPRESA),
    lista: {
      nombre: 'codeudores',
      descripcion: 'Lo que está entre {#codeudores} y {/codeudores} se repite una vez por cada codeudor (y desaparece si no hay).',
      campos: [
        ['cod_titulo', 'Título del codeudor', 'CODEUDOR 1'],
        ['cod_titulo_el', 'Título con artículo', 'EL CODEUDOR 1'],
        ['cod_nombre', 'Nombre en MAYÚSCULAS', 'PEDRO PÉREZ'],
        ['cod_documento', 'Documento', '1.000.000'],
        ['cod_expedicion', 'Lugar de expedición', 'Armenia'],
        ['cod_telefono', 'Teléfono', '3000000000'],
        ['cod_correo', 'Correo', 'pedro@ejemplo.com'],
      ],
    },
  },
  'contrato-administracion': {
    titulo: 'Contrato de administración (mandato)',
    descripcion: 'Contrato con el propietario para administrar sus inmuebles en arrendamiento. Se descarga desde Contratos.',
    vista: 'contratos/pdf/mandato',
    opciones: {},
    campos: [
      ['contrato_numero', 'Número del contrato', 'MD-001'],
      ['propietario_nombre', 'Nombre del propietario en MAYÚSCULAS', 'CARLOS ANDRÉS RESTREPO'],
      ['propietario_documento', 'Documento del propietario', '18.345.221'],
      ['propietario_expedicion', 'Lugar de expedición del documento', 'Armenia'],
      ['propietario_direccion', 'Dirección del propietario', 'Cra 14 #12-30, Armenia'],
      ['propietario_telefono', 'Teléfono del propietario', '3104567890'],
      ['inmuebles_clases', 'Clase de los inmuebles', 'Apartamento'],
      ['inmuebles_direcciones', 'Direcciones de los inmuebles', 'Cra 14 #12-30 Apto 301'],
      ['inmuebles_matriculas', 'Matrículas inmobiliarias', '280-12345'],
      ['canon_inicial_letras', 'Canon inicial en letras y números', 'NOVECIENTOS MIL PESOS M/CTE ($900.000)'],
      ['comision', 'Comisión de administración', 'diez por ciento (10%)'],
      ['duracion', 'Duración del contrato', 'un (1) año'],
      ['lugar_pago', 'Lugar de pago al propietario', 'Oficina'],
      ['cuenta_pago', 'Cuenta bancaria del propietario', 'Ahorros 000-000000-00'],
      ['escritura_numero', 'Número de escritura pública', '1234'],
      ['escritura_fecha', 'Fecha de la escritura, en letras', 'día cinco (5), mes uno (1) de…'],
      ['notaria', 'Notaría', 'Primera'],
      ['servicio_agua', 'Contrato(s) de agua', '123456'],
      ['servicio_energia', 'Contrato(s) de energía', '654321'],
      ['servicio_gas', 'Contrato(s) de gas', '111222'],
      ['fecha_firma_letras', 'Fecha de firma, en letras', 'a los cinco (5) días del mes de enero del año dos mil veintiséis (2026)'],
    ].concat(CAMPOS_EMPRESA),
  },
  'carta-incremento': {
    titulo: 'Carta de incremento del canon',
    descripcion: 'Carta al arrendatario que notifica el nuevo canon. Se descarga desde Incrementos y desde el tablero.',
    vista: 'incrementos/carta',
    opciones: { numeroPagina: false, margenes: { top: 1020, right: 1250, bottom: 900, left: 1250, header: 400, footer: 400 } },
    campos: [
      ['ciudad', 'Ciudad de la inmobiliaria', 'Armenia'],
      ['fecha_hoy', 'Fecha en que se genera la carta', '14 de diciembre de 2026'],
      ['arrendatario_nombre', 'Nombre del arrendatario', 'Laura Jiménez Ortiz'],
      ['arrendatario_documento', 'Documento del arrendatario', '1.094.556.221'],
      ['inmueble_direccion', 'Dirección del inmueble', 'Cra 14 #12-30 Apto 301, Armenia'],
      ['contrato_numero', 'Número del contrato', 'C-003'],
      ['tipo_incremento', 'Tipo de incremento', 'IPC'],
      ['porcentaje', 'Porcentaje del incremento', '5,2'],
      ['texto_ipc', 'Aclaración del IPC (vacía si no es por IPC)', ' (valor IPC del año 2025)'],
      ['anio_ipc', 'Año del IPC aplicado', '2025'],
      ['fecha_efectiva', 'Fecha desde la que rige el nuevo canon', '05 de enero de 2027'],
      ['fecha_fin_vigencia', 'Fecha hasta la que rige', '4 de enero de 2028'],
      ['canon_anterior', 'Canon anterior', '$950.000'],
      ['canon_nuevo', 'Canon nuevo', '$999.400'],
      ['canon_nuevo_letras', 'Canon nuevo en letras', 'NOVECIENTOS NOVENTA Y NUEVE MIL CUATROCIENTOS PESOS M/CTE'],
      ['empresa_nombre', 'Nombre de la inmobiliaria', 'Espacio & Estilo Inmobiliaria'],
      ['empresa_telefono', 'Teléfono de la inmobiliaria', '3206679865'],
      ['representante', 'Nombre del representante que firma', 'Nombre Apellido'],
      ['representante_cedula', 'Cédula del representante', '00.000.000'],
      ['representante_expedicion', 'Lugar de expedición de la cédula', 'Armenia, Quindío'],
    ],
  },
};

// ---- Datos reales de cada documento ----

async function contratoArrendamiento(c) {
  const [arr, inm] = await Promise.all([repo.arrendatarios.find(c.arrendatario_id), repo.inmuebles.find(c.inmueble_id)]);
  const a = arr || {}, i = inm || {};
  const cods = (a.codeudores && a.codeudores.length) ? a.codeudores
    : (a.codeudor_nombre ? [{ nombre: a.codeudor_nombre, documento: a.codeudor_documento, expedicion: '', telefono: a.codeudor_telefono, correo: a.codeudor_correo }] : []);
  const plural = cods.length > 1;
  const f = {
    ...camposEmpresa(),
    contrato_numero: c.numero || '',
    arrendatario_nombre: v(a.nombre).toUpperCase(),
    arrendatario_documento: v(a.documento),
    arrendatario_expedicion: sinPunto(a.expedicion),
    arrendatario_telefono: v(a.telefono),
    arrendatario_correo: v(a.correo),
    inmueble_direccion: v(i.direccion),
    inmueble_descripcion: v(i.descripcion),
    num_personas: c.num_personas ? L.numConDigitos(Number(c.num_personas)) : '________ ( )',
    duracion: L.duracion(c.fecha_inicio, c.fecha_fin, c.duracion_meses),
    fecha_inicio: L.fechaContrato(c.fecha_inicio),
    fecha_fin: L.fechaContrato(c.fecha_fin).replace(/^Día/, 'día'),
    canon_letras: L.pesosEnLetras(c.canon),
    fecha_firma: L.fechaFirma(c.fecha_firma || c.fecha_inicio),
    y_codeudor: cods.length ? ' y EL CODEUDOR' : '',
  };
  const codeudores = cods.map((cd, n) => ({
    cod_titulo: plural ? 'CODEUDOR ' + (n + 1) : 'CODEUDOR',
    cod_titulo_el: plural ? 'EL CODEUDOR ' + (n + 1) : 'EL CODEUDOR',
    cod_nombre: v(cd.nombre).toUpperCase(),
    cod_documento: v(cd.documento),
    cod_expedicion: sinPunto(cd.expedicion),
    cod_telefono: v(cd.telefono),
    cod_correo: v(cd.correo),
  }));
  const aviso = i.tipo && i.tipo !== 'Vivienda urbana' ? i.tipo : '';
  return { f, codeudores, extra: { avisoTipo: aviso }, nombre: `Contrato_Arrendamiento_${c.numero || c.id}` };
}

async function contratoAdministracion(c) {
  const [prop, todosInm, servs] = await Promise.all([repo.propietarios.find(c.propietario_id), repo.inmuebles.all(), repo.servicios.all()]);
  const p = prop || {};
  const ids = c.inmuebles_ids || [];
  const inms = ids.map(id => todosInm.find(x => x.id === id)).filter(Boolean);
  const servicios = servs.filter(s => ids.includes(s.inmueble_id));
  const serv = k => unir(servicios.map(s => s[k + '_contrato']).filter(Boolean), ' / ');
  const com = Number(c.comision) || 0;
  const ff = L.partesFecha(c.fecha_firma || c.fecha_inicio);
  const f = {
    ...camposEmpresa(),
    contrato_numero: c.numero || '',
    propietario_nombre: v(p.nombre).toUpperCase(),
    propietario_documento: v(p.documento),
    propietario_expedicion: v(p.expedicion),
    propietario_direccion: v(p.direccion),
    propietario_telefono: v(p.telefono),
    inmuebles_clases: unir([...new Set(inms.map(x => x.clase).filter(Boolean))], ', '),
    inmuebles_direcciones: unir(inms.map(x => x.direccion).filter(Boolean), ' y '),
    inmuebles_matriculas: unir(inms.map(x => x.matricula).filter(Boolean), ' y '),
    canon_inicial_letras: c.canon_inicial ? L.pesosEnLetras(c.canon_inicial) : '________ PESOS M/CTE ($________)',
    comision: com ? `${L.numeroALetras(com)} por ciento (${com}%)` : '________ por ciento (__%)',
    duracion: L.duracion(c.fecha_inicio, c.fecha_fin, c.duracion_meses),
    lugar_pago: v(c.lugar_pago),
    cuenta_pago: v(c.cuenta_pago),
    escritura_numero: v(c.escritura_numero),
    escritura_fecha: c.escritura_fecha ? L.fechaContrato(c.escritura_fecha).replace(/^Día/, 'día') : '________',
    notaria: v(c.notaria),
    servicio_agua: serv('agua'),
    servicio_energia: serv('energia'),
    servicio_gas: serv('gas'),
    fecha_firma_letras: ff ? ('a los ' + L.numConDigitos(ff.d) + ' días del mes de ' + L.MESES[ff.m - 1] + ' del año ' + L.anioEnLetras(ff.a)) : 'a los ( ) días del mes de ________ del año ______',
  };
  return { f, codeudores: [], extra: {}, nombre: `Contrato_Administracion_${c.numero || c.id}` };
}

async function cartaIncremento(inc) {
  const contrato = await repo.contratos.find(inc.contrato_id);
  const [arr, inm] = await Promise.all([
    contrato ? repo.arrendatarios.find(contrato.arrendatario_id) : null,
    contrato ? repo.inmuebles.find(contrato.inmueble_id) : null,
  ]);
  const fmt = (d, pad = true) => `${pad ? String(d.getUTCDate()).padStart(2, '0') : d.getUTCDate()} de ${L.MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
  const ini = new Date(inc.fecha + 'T12:00:00Z');
  const fin = new Date(ini); fin.setUTCFullYear(fin.getUTCFullYear() + 1); fin.setUTCDate(fin.getUTCDate() - 1);
  const ciudad = String(E.ciudad || 'Armenia').split(',')[0].trim();
  const anioIPC = ini.getUTCFullYear() - 1;
  const f = {
    ciudad,
    fecha_hoy: fmt(hoyCol()),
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
    canon_nuevo_letras: String(L.pesosEnLetras(inc.canon_nuevo)).replace(/\s*\(\$.*$/, '').toUpperCase(),
    empresa_nombre: E.nombre_carta || E.nombre || '',
    empresa_telefono: String(E.telefono || '').replace(/\D/g, ''),
    representante: v(E.representante),
    representante_cedula: v(E.cedula),
    representante_expedicion: v(E.cedula_expedicion || ciudad + ', Quindío'),
  };
  const diasAnticipacion = Math.round((new Date(inc.fecha).getTime() - Date.now()) / 86400000);
  return { f, codeudores: [], extra: { diasAnticipacion }, nombre: `Carta_Incremento_${inc.numero || inc.id}` };
}

// Variables que recibe la vista. «marca» pone los delimitadores de la lista solo en la plantilla base.
function paraVista(d, base = false) {
  return { f: d.f, codeudores: d.codeudores, ini: base ? '{#codeudores}' : '', fin: base ? '{/codeudores}' : '', avisoTipo: '', diasAnticipacion: 99, personalizada: false, ...d.extra };
}
// Datos para llenar una plantilla Word con docxtemplater.
const paraWord = d => ({ ...d.f, codeudores: d.codeudores });

// Plantilla base: cada campo escrito como {campo} y una sola vuelta de la lista.
function base(clave) {
  const doc = DOCS[clave];
  const f = Object.fromEntries(doc.campos.map(([k]) => [k, '{' + k + '}']));
  const codeudores = doc.lista ? [Object.fromEntries(doc.lista.campos.map(([k]) => [k, '{' + k + '}']))] : [];
  return paraVista({ f, codeudores, extra: {} }, true);
}

// Datos de ejemplo para validar una plantilla subida.
function ejemplo(clave) {
  const doc = DOCS[clave];
  const f = Object.fromEntries(doc.campos.map(([k, , e]) => [k, e]));
  if (doc.lista) f[doc.lista.nombre] = [Object.fromEntries(doc.lista.campos.map(([k, , e]) => [k, e]))];
  return f;
}

// Campos que una plantilla puede usar (incluye los de la lista y sus marcas).
function camposValidos(clave) {
  const doc = DOCS[clave];
  const s = new Set(doc.campos.map(c => c[0]));
  if (doc.lista) { doc.lista.campos.forEach(c => s.add(c[0])); s.add('#' + doc.lista.nombre); s.add('/' + doc.lista.nombre); }
  return s;
}

// Campos que salen de «Datos de la inmobiliaria» (los demás vienen del contrato, persona o incremento).
const DE_LA_INMOBILIARIA = new Set(CAMPOS_EMPRESA.map(c => c[0]).concat(['ciudad']));
// Valor actual de esos campos, para mostrarlo en Plantillas.
function valoresInmobiliaria(clave) {
  const f = clave === 'carta-incremento'
    ? { ...camposEmpresa(), ciudad: String(E.ciudad || '').split(',')[0].trim(), empresa_nombre: E.nombre_carta || E.nombre || '', empresa_telefono: String(E.telefono || '').replace(/\D/g, ''), representante_expedicion: v(E.cedula_expedicion) }
    : camposEmpresa();
  return f;
}

module.exports = { DE_LA_INMOBILIARIA, valoresInmobiliaria, DOCS, contratoArrendamiento, contratoAdministracion, cartaIncremento, paraVista, paraWord, base, ejemplo, camposValidos };
