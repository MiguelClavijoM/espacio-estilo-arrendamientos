// Parámetros de cálculo de cada inmobiliaria.
//  - Tasa de interés de mora mensual POR MES (la tasa de usura cambia cada mes): un atraso de marzo se
//    calcula con la tasa de marzo. Si un mes no tiene tasa, se usa la última anterior registrada.
//  - Días de gracia: la mora empieza a contar esos días después del día de pago pactado.
//  - IPC POR AÑO y puntos adicionales: llenan el porcentaje de los incrementos (IPC del año anterior a la fecha).
// Se guardan en la colección «configuracion»: documento «parametros» (principal) o «parametros_<id>».
// Las listas se guardan como arreglos (Firestore reemplaza arreglos completos; los mapas se mezclarían).
// Sin configurar, la mora es 1,5 % mensual (o la variable MORA_TASA_MENSUAL), como antes.
const store = require('../db/datastore');
const ctx = require('./contexto');

const repo = () => store.repos.configuracion;
const actual = () => ctx.inmobiliaria() || ctx.PRINCIPAL;
const docId = inm => (inm === ctx.PRINCIPAL ? 'parametros' : 'parametros_' + inm);
const TASA_DEFECTO = Number(process.env.MORA_TASA_MENSUAL || 1.5);
// IPC de Colombia (DANE, variación anual a diciembre). Solo se ofrecen para llenar; la inmobiliaria los verifica y guarda.
const IPC_DANE = { 2018: 3.18, 2019: 3.8, 2020: 1.61, 2021: 5.62, 2022: 13.12, 2023: 9.28, 2024: 5.2 };

const DIA_MS = 24 * 3600 * 1000;
const hoyCO = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const ANIO = /^(19|20)\d{2}$/;
const num = x => (x === '' || x == null || !Number.isFinite(Number(x)) ? null : Number(x));

// Número con coma o punto decimal ("2,1" o "2.1"); null si está vacío, NaN si no es válido.
function decimal(x) {
  const t = String(x == null ? '' : x).trim().replace(/\s|%/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function mezclar(g = {}) {
  let tasas = Array.isArray(g.tasas) ? g.tasas.filter(t => MES.test(t.mes) && num(t.valor) != null).map(t => ({ mes: t.mes, valor: Number(t.valor) })) : [];
  let ipcs = Array.isArray(g.ipcs) ? g.ipcs.filter(t => ANIO.test(String(t.anio)) && num(t.valor) != null).map(t => ({ anio: String(t.anio), valor: Number(t.valor) })) : [];
  // Versión anterior (un solo valor): se toma como la tasa desde el mes en que se guardó y el IPC de su año.
  if (!Array.isArray(g.tasas) && num(g.tasa_mora) != null) tasas = [{ mes: String(g.tasa_mora_fecha || hoyCO()).slice(0, 7), valor: Number(g.tasa_mora) }];
  if (!Array.isArray(g.ipcs) && num(g.ipc) != null && ANIO.test(String(g.ipc_anio))) ipcs = [{ anio: String(g.ipc_anio), valor: Number(g.ipc) }];
  tasas.sort((a, b) => a.mes.localeCompare(b.mes));
  ipcs.sort((a, b) => a.anio.localeCompare(b.anio));
  const p = {
    tasas, ipcs,
    dias_gracia: Math.max(0, Math.min(30, parseInt(g.dias_gracia, 10) || 0)),
    puntos_adicionales: num(g.puntos_adicionales),
    actualizado: g.actualizado || '',
  };
  p.tasa_actual = tasaMes(p, hoyCO().slice(0, 7));
  p.tasa_propia = tasas.length > 0;
  return p;
}

// Tasa mensual (%) de un mes AAAA-MM: la de ese mes o la última anterior; si no hay anterior, la primera registrada.
function tasaMes(p, mes) {
  if (!p.tasas.length) return TASA_DEFECTO;
  let t = null;
  for (const x of p.tasas) { if (x.mes <= mes) t = x.valor; else break; }
  return t == null ? p.tasas[0].valor : t;
}
const ipcAnio = (p, anio) => { const x = p.ipcs.find(i => i.anio === String(anio)); return x ? x.valor : null; };

// Parámetros de la inmobiliaria en curso (leídos como mucho una vez por minuto).
const cache = new Map();
async function cargar(inm = actual(), forzar = false) {
  const c = cache.get(inm);
  if (!forzar && c && Date.now() - c.leidoEn < 60 * 1000) return c.datos;
  const datos = mezclar((await repo().find(docId(inm))) || {});
  cache.set(inm, { datos, leidoEn: Date.now() });
  return datos;
}

// Guarda lo enviado por el formulario: tasa_mes[]/tasa_valor[], ipc_<año>, dias_gracia, puntos_adicionales.
async function guardar(b, inm = actual()) {
  const lista = x => (x == null ? [] : [].concat(x)); // un campo vacío llega como '' (no se debe perder)
  const meses = lista(b.tasa_mes), valores = lista(b.tasa_valor);
  const tasas = [];
  Array.from({ length: Math.max(meses.length, valores.length) }).forEach((_, i) => {
    const m = String(meses[i] || '').trim(), v = decimal(valores[i]);
    if (!m && v === null) return; // fila vacía
    if (!MES.test(m)) throw new Error('Cada tasa de mora necesita su mes (año y mes).');
    if (v === null || Number.isNaN(v) || v < 0 || v > 10) throw new Error(`La tasa de ${m} debe ser un porcentaje mensual entre 0 y 10 (ej.: 1,9).`);
    if (tasas.some(t => t.mes === m)) throw new Error(`El mes ${m} está repetido en las tasas de mora.`);
    tasas.push({ mes: m, valor: v });
  });
  const ipcs = [];
  Object.keys(b).filter(k => /^ipc_\d{4}$/.test(k)).forEach(k => {
    const v = decimal(b[k]);
    if (v === null) return;
    if (Number.isNaN(v) || v < -5 || v > 50) throw new Error(`El IPC de ${k.slice(4)} debe ser un porcentaje entre -5 y 50.`);
    ipcs.push({ anio: k.slice(4), valor: v });
  });
  const puntos = decimal(b.puntos_adicionales);
  if (puntos !== null && (Number.isNaN(puntos) || puntos < 0 || puntos > 20)) throw new Error('Los puntos adicionales deben estar entre 0 y 20.');
  const gracia = String(b.dias_gracia == null ? '' : b.dias_gracia).trim() === '' ? 0 : Number(b.dias_gracia);
  if (!Number.isInteger(gracia) || gracia < 0 || gracia > 30) throw new Error('Los días de gracia deben ser un número entero entre 0 y 30.');
  tasas.sort((a, c) => a.mes.localeCompare(c.mes));
  ipcs.sort((a, c) => a.anio.localeCompare(c.anio));
  await repo().update(docId(inm), {
    tasas, ipcs, dias_gracia: gracia, puntos_adicionales: puntos === null ? '' : puntos, actualizado: hoyCO(),
    tasa_mora: null, tasa_mora_fecha: null, ipc: null, ipc_anio: null, // la versión anterior queda reemplazada
  });
  cache.delete(inm);
  return cargar(inm, true);
}

// ---- Mora ----
const ms = f => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10));
const iso = t => new Date(t).toISOString().slice(0, 10);
// Fecha desde la que cuenta la mora de un periodo AAAA-MM: día de pago del contrato (ajustado al mes) + gracia.
function fechaLimite(periodo, diaPago, gracia) {
  if (!MES.test(String(periodo || ''))) return null;
  const [a, m] = periodo.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const dia = Math.min(Math.max(Number(diaPago) || 5, 1), ultimo);
  return iso(Date.UTC(a, m - 1, dia) + (gracia || 0) * DIA_MS);
}
const diasEntre = (desde, hasta) => Math.round((ms(hasta) - ms(desde)) / DIA_MS);

// Interés de mora (interés simple): cada día de atraso suma canon × (tasa de su mes ÷ 100 ÷ 30).
function interesMora(p, valor, desde, dias) {
  const v = Number(valor) || 0, n = Math.max(0, Math.round(Number(dias) || 0));
  if (!v || !n || !desde) return 0;
  let suma = 0;
  const base = ms(desde);
  for (let d = 1; d <= n; d++) suma += tasaMes(p, iso(base + d * DIA_MS).slice(0, 7)) / 100 / 30;
  return Math.round(v * suma);
}
// Tasa efectiva anual equivalente a una mensual (para comparar con la tasa de usura, que se publica anual).
const efectivaAnual = mensual => (Math.pow(1 + mensual / 100, 12) - 1) * 100;

// Porcentaje sugerido para un incremento: IPC del año anterior a su fecha (+ puntos si es «IPC + adicional»).
function porcentajeIncremento(p, tipo, fecha) {
  const anio = Number(String(fecha || hoyCO()).slice(0, 4)) - 1;
  const ipc = ipcAnio(p, anio);
  if (ipc == null) return null;
  if (tipo === 'IPC') return ipc;
  if (tipo === 'IPC + adicional') return Math.round((ipc + (p.puntos_adicionales || 0)) * 100) / 100;
  return null;
}

module.exports = {
  cargar, guardar, tasaMes, ipcAnio, fechaLimite, diasEntre, interesMora, efectivaAnual, porcentajeIncremento,
  hoyCO, TASA_DEFECTO, IPC_DANE,
};
