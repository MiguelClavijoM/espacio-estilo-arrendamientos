// Planes de suscripción de la plataforma (igual que Nóminas MC, pero por inmuebles registrados).
// Código puro: sin base de datos. Fechas en texto AAAA-MM-DD, día de Colombia.

const PLANES = [
  { id: 'basico', nombre: 'Básico', maxInmuebles: 30, precioMensual: 59000, precioAnual: 590000 },
  { id: 'estandar', nombre: 'Estándar', maxInmuebles: 80, precioMensual: 99000, precioAnual: 990000 },
  { id: 'profesional', nombre: 'Profesional', maxInmuebles: 150, precioMensual: 159000, precioAnual: 1590000 },
  { id: 'empresarial', nombre: 'Empresarial', maxInmuebles: 300, precioMensual: 249000, precioAnual: 2490000 },
  { id: 'medida', nombre: 'A la medida', maxInmuebles: null, precioMensual: null, precioAnual: null },
];
const ESTADOS = { prueba: 'Prueba', activa: 'Activa', cortesia: 'Cortesía' };
const CICLOS = { mensual: 'Mensual', anual: 'Anual' };

const DIAS_PRUEBA = 30; // prueba gratis
const DIAS_GRACIA = 5;  // después del vencimiento de un periodo pagado
const DIAS_AVISO = 7;   // aviso a los usuarios antes del vencimiento

const plan = id => PLANES.find(p => p.id === id) || null;
const fechaValida = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) && !isNaN(Date.parse(f + 'T00:00:00Z'));

// Hoy en Colombia (UTC-5), sin depender de la zona del servidor.
const hoy = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const ms = f => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10));
const diasEntre = (desde, hasta) => Math.round((ms(hasta) - ms(desde)) / 86400000);
const sumarDias = (f, n) => new Date(ms(f) + n * 86400000).toISOString().slice(0, 10);
// Suma meses conservando el día (31 → último día del mes).
function sumarMeses(f, n) {
  const [a, m, d] = f.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
}
const finPeriodo = (desde, ciclo) => sumarMeses(desde, ciclo === 'anual' ? 12 : 1);

// Suscripción nueva: prueba (30 días), activa (un periodo desde hoy) o cortesía (no vence).
function nueva({ plan: elegido, ciclo, estado }, desde = hoy()) {
  const idPlan = elegido || 'basico'; // sin elegir: Básico
  if (!plan(idPlan)) throw new Error('Elija un plan válido.');
  const c = CICLOS[ciclo] ? ciclo : 'mensual';
  const e = ESTADOS[estado] ? estado : 'prueba';
  const s = { plan: idPlan, ciclo: c, estado: e, inicio: desde };
  if (e === 'prueba') s.vence = sumarDias(desde, DIAS_PRUEBA);
  if (e === 'activa') s.vence = finPeriodo(desde, c);
  return s;
}

// Renueva un periodo: desde el vencimiento si aún está vigente y pagada; si no, desde hoy.
function renovar(actual, ciclo, h = hoy()) {
  const c = CICLOS[ciclo] ? ciclo : (actual && actual.ciclo) || 'mensual';
  const desde = actual && actual.estado === 'activa' && actual.vence && actual.vence > h ? actual.vence : h;
  return {
    plan: (actual && plan(actual.plan) && actual.plan) || 'basico', ciclo: c, estado: 'activa',
    inicio: (actual && actual.inicio) || h, vence: finPeriodo(desde, c), ...(actual && actual.notas ? { notas: actual.notas } : {}),
  };
}

/**
 * ¿Pueden entrar hoy los usuarios de la inmobiliaria?
 * Sin suscripción registrada o cortesía: sí. Prueba: hasta el día de vencimiento. Activa: vencimiento + gracia.
 * La suspensión manual (botón «Suspender» del panel) se revisa aparte.
 */
function acceso(s, h = hoy()) {
  if (!s || s.estado === 'cortesia' || !s.vence) return { permitido: true };
  const dias = diasEntre(h, s.vence);
  if (s.estado === 'prueba') {
    return dias >= 0 ? { permitido: true, diasRestantes: dias, prueba: true }
      : { permitido: false, diasRestantes: dias, motivo: 'prueba', mensaje: 'Terminó el periodo de prueba de esta inmobiliaria. Comuníquese con Soporte para elegir un plan.' };
  }
  if (dias >= 0) return { permitido: true, diasRestantes: dias };
  if (dias >= -DIAS_GRACIA) return { permitido: true, diasRestantes: dias, enGracia: true };
  return { permitido: false, diasRestantes: dias, motivo: 'vencida', mensaje: 'La suscripción de esta inmobiliaria venció. Comuníquese con Soporte para renovarla.' };
}

// Aviso para los usuarios (null si no hay nada que avisar).
function aviso(s, h = hoy()) {
  const a = acceso(s, h);
  if (!a.permitido || a.diasRestantes == null) return null;
  if (a.enGracia) {
    const quedan = DIAS_GRACIA + a.diasRestantes;
    return `La suscripción venció el ${s.vence}. Tiene ${quedan} día${quedan === 1 ? '' : 's'} de gracia para renovarla antes de que se bloquee el acceso.`;
  }
  if (a.diasRestantes > DIAS_AVISO) return null;
  const cuando = a.diasRestantes === 0 ? 'hoy' : a.diasRestantes === 1 ? 'mañana' : `en ${a.diasRestantes} días`;
  return a.prueba ? `El periodo de prueba termina ${cuando} (${s.vence}). Comuníquese con Soporte para elegir un plan.`
    : `Su plan vence ${cuando} (${s.vence}). Comuníquese con Soporte para renovarlo.`;
}

// Límite de inmuebles del plan (null = sin límite).
const maxInmuebles = s => (s ? (plan(s.plan) || {}).maxInmuebles ?? null : null);
const cabeInmueble = (s, registrados) => { const max = maxInmuebles(s); return max == null || registrados < max; };

module.exports = {
  PLANES, ESTADOS, CICLOS, DIAS_PRUEBA, DIAS_GRACIA, DIAS_AVISO,
  plan, fechaValida, hoy, diasEntre, sumarDias, sumarMeses, finPeriodo, nueva, renovar, acceso, aviso, maxInmuebles, cabeInmueble,
};
