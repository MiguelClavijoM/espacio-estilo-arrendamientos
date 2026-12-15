// Parámetros de cálculo de cada inmobiliaria: interés de mora, días de gracia, IPC y puntos adicionales.
// Se guardan en la colección «configuracion»: documento «parametros» (principal) o «parametros_<id>».
// Sin configurar, la mora es 1,5 % mensual (o la variable MORA_TASA_MENSUAL), como antes.
const store = require('../db/datastore');
const ctx = require('./contexto');

const repo = () => store.repos.configuracion;
const actual = () => ctx.inmobiliaria() || ctx.PRINCIPAL;
const docId = inm => (inm === ctx.PRINCIPAL ? 'parametros' : 'parametros_' + inm);
const TASA_DEFECTO = Number(process.env.MORA_TASA_MENSUAL || 1.5);

const cache = new Map(); // inmobiliaria → { datos, leidoEn }

// Número con coma o punto decimal ("2,1" o "2.1"); null si está vacío o no es válido.
function decimal(x) {
  const t = String(x == null ? '' : x).trim().replace(/\s|%/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function mezclar(g = {}) {
  const tasa = Number(g.tasa_mora);
  return {
    tasa_mora: Number.isFinite(tasa) && tasa >= 0 && g.tasa_mora !== '' && g.tasa_mora != null ? tasa : TASA_DEFECTO,
    tasa_propia: g.tasa_mora !== '' && g.tasa_mora != null && Number.isFinite(tasa),
    tasa_mora_fecha: g.tasa_mora_fecha || '',
    dias_gracia: Math.max(0, Math.min(30, parseInt(g.dias_gracia, 10) || 0)),
    ipc: g.ipc === '' || g.ipc == null || !Number.isFinite(Number(g.ipc)) ? null : Number(g.ipc),
    ipc_anio: g.ipc_anio || '',
    puntos_adicionales: g.puntos_adicionales === '' || g.puntos_adicionales == null || !Number.isFinite(Number(g.puntos_adicionales)) ? null : Number(g.puntos_adicionales),
  };
}

// Parámetros de la inmobiliaria en curso (leídos como mucho una vez por minuto).
async function cargar(inm = actual(), forzar = false) {
  const c = cache.get(inm);
  if (!forzar && c && Date.now() - c.leidoEn < 60 * 1000) return c.datos;
  const datos = mezclar((await repo().find(docId(inm))) || {});
  cache.set(inm, { datos, leidoEn: Date.now() });
  return datos;
}

const hoyCO = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

async function guardar(b, inm = actual()) {
  const tasa = decimal(b.tasa_mora), ipc = decimal(b.ipc), puntos = decimal(b.puntos_adicionales);
  const gracia = String(b.dias_gracia || '').trim() === '' ? 0 : Number(b.dias_gracia);
  if (tasa !== null && (Number.isNaN(tasa) || tasa < 0 || tasa > 10)) throw new Error('La tasa de mora debe ser un porcentaje mensual entre 0 y 10 (ej.: 2,1).');
  if (ipc !== null && (Number.isNaN(ipc) || ipc < -5 || ipc > 50)) throw new Error('El IPC debe ser un porcentaje entre -5 y 50 (ej.: 5,2).');
  if (puntos !== null && (Number.isNaN(puntos) || puntos < 0 || puntos > 20)) throw new Error('Los puntos adicionales deben estar entre 0 y 20.');
  if (!Number.isInteger(gracia) || gracia < 0 || gracia > 30) throw new Error('Los días de gracia deben ser un número entero entre 0 y 30.');
  const antes = await cargar(inm, true);
  const datos = {
    tasa_mora: tasa === null ? '' : tasa,
    dias_gracia: gracia,
    ipc: ipc === null ? '' : ipc,
    ipc_anio: ipc === null ? '' : String(b.ipc_anio || '').replace(/\D/g, '').slice(0, 4),
    puntos_adicionales: puntos === null ? '' : puntos,
  };
  // La fecha de la tasa cambia solo cuando cambia la tasa.
  const nuevaTasa = tasa === null ? TASA_DEFECTO : tasa;
  datos.tasa_mora_fecha = nuevaTasa !== antes.tasa_mora || (tasa !== null) !== antes.tasa_propia ? (tasa === null ? '' : hoyCO()) : antes.tasa_mora_fecha;
  await repo().update(docId(inm), datos);
  cache.delete(inm);
  return cargar(inm, true);
}

// Interés de mora estimado: canon × tasa mensual × días ÷ 30 (interés simple).
const interesMora = (valor, dias, tasa) => Math.round((Number(valor) || 0) * (tasa / 100) * ((Number(dias) || 0) / 30));

// Porcentaje sugerido para un incremento según su tipo (null si no hay dato o es pactado).
function porcentajeIncremento(p, tipo) {
  if (p.ipc == null) return null;
  if (tipo === 'IPC') return p.ipc;
  if (tipo === 'IPC + adicional') return Math.round((p.ipc + (p.puntos_adicionales || 0)) * 100) / 100;
  return null;
}

module.exports = { cargar, guardar, interesMora, porcentajeIncremento, TASA_DEFECTO };
