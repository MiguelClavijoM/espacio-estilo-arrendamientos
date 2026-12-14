// Plantillas Word editables por la inmobiliaria (sin depender del programador).
// La inmobiliaria descarga la plantilla base (un .docx con campos como {arrendatario_nombre}),
// la modifica en Word y la vuelve a subir. Al generar el documento, el sistema llena los campos.
//  - Firestore (producción): Firebase Storage, carpeta plantillas/.
//  - Mock (desarrollo): disco local en src/public/uploads/plantillas (protegido por sesión, fuera de git).
const path = require('path');
const fs = require('fs');
const PizZip = require('pizzip');
const Docxtemplater = require('docxtemplater');
const store = require('../db/datastore');

const usaStorage = () => store.name === 'firestore';
const DIR = path.join(__dirname, '..', 'public', 'uploads', 'plantillas');

// Catálogo de plantillas: clave → título y campos disponibles [campo, descripción, ejemplo].
const CATALOGO = {
  'carta-incremento': {
    titulo: 'Carta de incremento del canon',
    descripcion: 'Carta al arrendatario que notifica el nuevo canon. Se descarga desde Incrementos y desde el tablero.',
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

const existe = clave => Object.prototype.hasOwnProperty.call(CATALOGO, clave);
const ruta = clave => 'plantillas/' + clave + '.docx';

function bucket() { return require('./fotos').bucket(); }

async function leer(clave) {
  if (!existe(clave)) return null;
  try {
    if (usaStorage()) {
      const f = bucket().file(ruta(clave));
      const [hay] = await f.exists();
      if (!hay) return null;
      const [[buf], [meta]] = await Promise.all([f.download(), f.getMetadata()]);
      return { buf, fecha: meta.updated || meta.timeCreated, original: (meta.metadata && meta.metadata.original) || '' };
    }
    const archivo = path.join(DIR, clave + '.docx');
    if (!fs.existsSync(archivo)) return null;
    const meta = fs.existsSync(archivo + '.json') ? JSON.parse(fs.readFileSync(archivo + '.json', 'utf8')) : {};
    return { buf: fs.readFileSync(archivo), fecha: fs.statSync(archivo).mtime.toISOString(), original: meta.original || '' };
  } catch (e) {
    console.warn('[plantillas] No se pudo leer', clave, e.message);
    return null;
  }
}

async function guardar(clave, buf, original) {
  if (usaStorage()) {
    await bucket().file(ruta(clave)).save(buf, {
      resumable: false,
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      metadata: { metadata: { original: String(original || '').slice(0, 200) } },
    });
  } else {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, clave + '.docx'), buf);
    fs.writeFileSync(path.join(DIR, clave + '.docx.json'), JSON.stringify({ original }));
  }
}

async function restaurar(clave) {
  if (usaStorage()) await bucket().file(ruta(clave)).delete({ ignoreNotFound: true });
  else ['', '.json'].forEach(x => fs.rmSync(path.join(DIR, clave + '.docx' + x), { force: true }));
}

// Llena una plantilla .docx con los datos. Los campos que no existan quedan vacíos.
function llenar(buf, datos) {
  const doc = new Docxtemplater(new PizZip(buf), { paragraphLoop: true, linebreaks: true, nullGetter: () => '' });
  doc.render(datos);
  return doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// Revisa que el archivo sea un Word válido y que sus campos estén bien escritos.
// Devuelve null si está bien, o un mensaje con los problemas encontrados.
function validar(clave, buf) {
  let zip;
  try { zip = new PizZip(buf); } catch (e) { return 'El archivo no es un documento de Word (.docx) válido.'; }
  if (!zip.file('word/document.xml')) return 'El archivo no es un documento de Word (.docx) válido.';
  try {
    const ejemplo = Object.fromEntries(CATALOGO[clave].campos.map(c => [c[0], c[2]]));
    llenar(buf, ejemplo);
    return null;
  } catch (e) {
    const errores = (e.properties && e.properties.errors) || [e];
    const TXT = {
      unclosed_tag: t => `falta cerrar «{${t}»`, unopened_tag: t => `falta abrir «${t}}»`,
      duplicate_open_tag: t => `llave de apertura repetida en «${t}»`, duplicate_close_tag: t => `llave de cierre repetida en «${t}»`,
    };
    const detalle = errores.slice(0, 5).map(x => {
      const pr = x.properties || {};
      const t = String(pr.xtag || pr.context || '').replace(/[{}]/g, '').slice(0, 40);
      return TXT[pr.id] ? TXT[pr.id](t) : 'campo «' + t + '» con formato no válido';
    }).join(' · ');
    return 'La plantilla tiene campos mal escritos. Revise que cada campo tenga sus dos llaves, por ejemplo {arrendatario_nombre}. Detalle: ' + detalle;
  }
}

// Campos que la plantilla usa y que el sistema no conoce (posibles errores de escritura).
function camposDesconocidos(clave, buf) {
  try {
    const texto = new Docxtemplater(new PizZip(buf), { paragraphLoop: true, linebreaks: true }).getFullText();
    const usados = [...new Set((texto.match(/\{([^{}]+)\}/g) || []).map(t => t.slice(1, -1).trim()))];
    const conocidos = new Set(CATALOGO[clave].campos.map(c => c[0]));
    return usados.filter(u => !conocidos.has(u));
  } catch (e) { return []; }
}

module.exports = { CATALOGO, existe, leer, guardar, restaurar, llenar, validar, camposDesconocidos };
