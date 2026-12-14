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

const ctx = require('./contexto');
const usaStorage = () => store.name === 'firestore';
// Cada inmobiliaria tiene sus plantillas; la principal conserva las rutas de antes.
const principal = () => (ctx.inmobiliaria() || ctx.PRINCIPAL) === ctx.PRINCIPAL;
const BASE_DIR = path.join(__dirname, '..', 'public', 'uploads', 'plantillas');
const dir = () => (principal() ? BASE_DIR : path.join(BASE_DIR, 'inmobiliarias', ctx.inmobiliaria()));

// Catálogo: los documentos descargables (contratos y cartas) con sus campos, ver services/documentos.js.
const documentos = require('./documentos');
const CATALOGO = documentos.DOCS;

const existe = clave => Object.prototype.hasOwnProperty.call(CATALOGO, clave);
const ruta = clave => (principal() ? '' : 'inmobiliarias/' + ctx.inmobiliaria() + '/') + 'plantillas/' + clave + '.docx';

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
    const archivo = path.join(dir(), clave + '.docx');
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
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(path.join(dir(), clave + '.docx'), buf);
    fs.writeFileSync(path.join(dir(), clave + '.docx.json'), JSON.stringify({ original }));
  }
}

async function restaurar(clave) {
  if (usaStorage()) await bucket().file(ruta(clave)).delete({ ignoreNotFound: true });
  else ['', '.json'].forEach(x => fs.rmSync(path.join(dir(), clave + '.docx' + x), { force: true }));
}

// El encabezado y el pie que arma html-to-docx usan el espacio de nombres de Word sin prefijo
// (<hdr xmlns="…main"><p><r><t>), y docxtemplater solo reconoce <w:p>/<w:t>. Se les pone el prefijo «w:»
// (Word lo hace solo al guardar, pero así funciona también con la plantilla base sin editar).
const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
function prefijarW(xml) {
  const pila = [];
  let raiz = true;
  return xml.replace(/<(\/?)([A-Za-z_][\w.-]*(?::[\w.-]+)?)([^>]*?)(\/?)>/g, (todo, cierre, nombre, attrs, auto) => {
    if (cierre) { const p = pila.pop(); return p ? `</${p}>` : todo; }
    const m = attrs.match(/\sxmlns="([^"]*)"/);
    const ns = m ? m[1] : (pila.length ? pila[pila.length - 1].ns : null);
    let n = nombre, a = attrs;
    if (!nombre.includes(':') && ns === NS_W) {
      n = 'w:' + nombre;
      a = attrs.replace(/\sxmlns="[^"]*"/, raiz ? ` xmlns:w="${NS_W}"` : '');
    }
    raiz = false;
    if (!auto) pila.push(Object.assign(new String(n), { ns }));
    return `<${n}${a}${auto}>`;
  });
}
function normalizar(buf) {
  const zip = new PizZip(buf);
  Object.keys(zip.files).filter(f => /^word\/(header|footer)\d*\.xml$/.test(f)).forEach(f => {
    const xml = zip.file(f).asText();
    if (new RegExp(`^(<\\?xml[^>]*>\\s*)?<(hdr|ftr) xmlns="${NS_W}"`).test(xml.trim())) zip.file(f, prefijarW(xml));
  });
  return zip;
}

// Llena una plantilla .docx con los datos. Los campos que no existan quedan vacíos.
function llenar(buf, datos) {
  const doc = new Docxtemplater(normalizar(buf), { paragraphLoop: true, linebreaks: true, nullGetter: () => '' });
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
    llenar(buf, documentos.ejemplo(clave));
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
    const texto = new Docxtemplater(normalizar(buf), { paragraphLoop: true, linebreaks: true }).getFullText();
    const usados = [...new Set((texto.match(/\{([^{}]+)\}/g) || []).map(t => t.slice(1, -1).trim()))];
    const conocidos = documentos.camposValidos(clave);
    return usados.filter(u => !conocidos.has(u));
  } catch (e) { return []; }
}

module.exports = { CATALOGO, existe, leer, guardar, restaurar, llenar, validar, camposDesconocidos };
