// Datos de la inmobiliaria que aparecen en contratos, cartas y en el sistema.
// Los valores por defecto están en config/empresa.js; lo que la inmobiliaria cambie en
// Plantillas → Datos de la inmobiliaria se guarda en la colección «configuracion» (documento «empresa»)
// y se aplica sobre el mismo objeto, así todo el sistema lo ve sin reiniciar.
const store = require('../db/datastore');
const E = require('../config/empresa');

const DEFECTO = { ...E };
const DOC = 'empresa';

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

let leidoEn = 0;
const repo = () => store.repos.configuracion;

// Trae los datos guardados (como mucho una vez por minuto, o siempre con forzar).
async function cargar(forzar = false) {
  if (!forzar && Date.now() - leidoEn < 60 * 1000) return E;
  leidoEn = Date.now();
  try {
    const guardado = (await repo().find(DOC)) || {};
    CLAVES.forEach(k => { E[k] = (guardado[k] !== undefined && String(guardado[k]).trim() !== '') ? String(guardado[k]) : DEFECTO[k]; });
  } catch (e) { console.error('[empresa] No se pudieron leer los datos:', e.message); }
  return E;
}

// Guarda los datos del formulario. Un campo vacío vuelve a su valor por defecto.
async function guardar(datos) {
  const limpio = {};
  CLAVES.forEach(k => { limpio[k] = String(datos[k] == null ? '' : datos[k]).trim().slice(0, 300); });
  await repo().update(DOC, limpio);
  return cargar(true);
}

const valores = () => Object.fromEntries(CLAVES.map(k => [k, E[k] || '']));
const porDefecto = () => Object.fromEntries(CLAVES.map(k => [k, DEFECTO[k] || '']));

module.exports = { CAMPOS, cargar, guardar, valores, porDefecto };
