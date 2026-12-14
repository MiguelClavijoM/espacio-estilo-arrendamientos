// Datos de cada inmobiliaria que aparecen en contratos, cartas y en el sistema.
// Se guardan en la colección «configuracion»: documento «empresa» (principal) o «empresa_<id>» (las demás).
// La principal (Espacio & Estilo) toma por defecto los valores de config/empresa.js; las demás empiezan vacías
// con lo que el SUPERUSUARIO escribió al crearlas.
// «E» es un objeto de solo lectura que siempre responde con los datos de la inmobiliaria de la petición en curso.
const store = require('../db/datastore');
const ctx = require('./contexto');
const DEF_PRINCIPAL = require('../config/empresa');

// [clave, etiqueta, ayuda]
const CAMPOS = [
  ['nombre', 'Nombre de la inmobiliaria', 'Como aparece en los contratos y en el sistema.'],
  ['nombre_carta', 'Nombre para las cartas', 'Como firma la inmobiliaria en las cartas.'],
  ['nit', 'NIT', ''],
  ['matricula_mercantil', 'Matrícula mercantil', 'Membrete del contrato de arrendamiento.'],
  ['representante', 'Representante legal', 'Firma los contratos y las cartas.'],
  ['cedula', 'Cédula del representante', ''],
  ['cedula_expedicion', 'Expedición de la cédula', 'Ejemplo: Armenia, Quindío'],
  ['ciudad', 'Ciudad', 'Ejemplo: Armenia, Quindío'],
  ['direccion', 'Dirección de la oficina (sistema)', 'Pie de página del sistema.'],
  ['telefono', 'Teléfono principal', 'Pie del sistema y cartas.'],
  ['direccion_contrato', 'Dirección en los contratos', 'Notificaciones y pie del contrato.'],
  ['direccion_pago', 'Dirección donde se paga el canon', 'Cláusula de lugar de pago.'],
  ['telefono_contrato', 'Teléfono en los contratos', ''],
  ['celular_contrato', 'Celular en los contratos', ''],
  ['correo_contrato', 'Correo en los contratos', ''],
  ['lema', 'Lema', 'Pie de página del contrato de arrendamiento.'],
];
const CLAVES = CAMPOS.map(c => c[0]);
const VACIO = Object.fromEntries(Object.keys(DEF_PRINCIPAL).concat(CLAVES).map(k => [k, '']));

const actual = () => ctx.inmobiliaria() || ctx.PRINCIPAL;
const defecto = inm => (inm === ctx.PRINCIPAL ? DEF_PRINCIPAL : VACIO);
const docId = inm => (inm === ctx.PRINCIPAL ? 'empresa' : 'empresa_' + inm);
const repo = () => store.repos.configuracion;

const cache = new Map(); // inmobiliaria → { datos, leidoEn }

function mezclar(inm, guardado) {
  const d = { ...defecto(inm) };
  CLAVES.forEach(k => { if (guardado && guardado[k] !== undefined && String(guardado[k]).trim() !== '') d[k] = String(guardado[k]); });
  if (!d.nombre_carta) d.nombre_carta = d.nombre;
  return d;
}

// Trae los datos de la inmobiliaria en curso (como mucho una vez por minuto, o siempre con forzar).
async function cargar(forzar = false) {
  const inm = actual();
  const c = cache.get(inm);
  if (!forzar && c && Date.now() - c.leidoEn < 60 * 1000) return c.datos;
  try {
    const datos = mezclar(inm, await repo().find(docId(inm)));
    cache.set(inm, { datos, leidoEn: Date.now() });
    return datos;
  } catch (e) {
    console.error('[empresa] No se pudieron leer los datos:', e.message);
    return c ? c.datos : mezclar(inm, null);
  }
}

const datosDe = inm => { const c = cache.get(inm); return c ? c.datos : mezclar(inm, null); };
const E = new Proxy({}, {
  get(_, k) { return typeof k === 'string' ? datosDe(actual())[k] : undefined; },
  set() { return false; },
});

// Guarda los datos del formulario. Un campo vacío vuelve a su valor por defecto.
async function guardar(datos, inm = actual()) {
  const limpio = {};
  CLAVES.forEach(k => { limpio[k] = String(datos[k] == null ? '' : datos[k]).trim().slice(0, 300); });
  await repo().update(docId(inm), limpio);
  cache.delete(inm);
  return ctx.correr(inm, () => cargar(true));
}

const valores = () => { const d = datosDe(actual()); return Object.fromEntries(CLAVES.map(k => [k, d[k] || ''])); };
const porDefecto = () => { const d = defecto(actual()); return Object.fromEntries(CLAVES.map(k => [k, d[k] || ''])); };
const nombreDe = async inm => ctx.correr(inm, async () => (await cargar()).nombre);

module.exports = { E, CAMPOS, cargar, guardar, valores, porDefecto, nombreDe };
