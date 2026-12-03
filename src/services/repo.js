const store = require('../db/datastore');

const propietarios = store.repos.propietarios;
const arrendatarios = store.repos.arrendatarios;
const inmuebles = store.repos.inmuebles;
const contratos = store.repos.contratos;
const pagos = store.repos.pagos;
const incrementos = store.repos.incrementos;
const mantenimientos = store.repos.mantenimientos;
const servicios = store.repos.servicios;
const prediales = store.repos.prediales;

// ---- Consultas "enriquecidas" (equivalentes a los JOIN de SQL) ----
// Firestore es una base de datos documental sin JOIN nativo; estas
// funciones resuelven las relaciones en memoria, sobre los documentos
// ya traídos de cada colección.

async function inmueblesConPropietario() {
  const [items, props] = await Promise.all([inmuebles.all(), propietarios.all()]);
  const byId = Object.fromEntries(props.map(p => [p.id, p]));
  return items.map(inm => ({ ...inm, propietario_nombre: byId[inm.propietario_id]?.nombre || '—' }));
}

async function contratosDetallados() {
  const [items, inms, arrs, props] = await Promise.all([
    contratos.all(), inmuebles.all(), arrendatarios.all(), propietarios.all(),
  ]);
  const inmById = Object.fromEntries(inms.map(i => [i.id, i]));
  const arrById = Object.fromEntries(arrs.map(a => [a.id, a]));
  const propById = Object.fromEntries(props.map(p => [p.id, p]));
  return items.map(c => {
    const tipo_contrato = c.tipo_contrato || 'Arrendamiento';
    // Mandato: cubre varios inmuebles del propietario y no tiene arrendatario.
    const inmueble = tipo_contrato === 'Mandato'
      ? ((c.inmuebles_ids || []).map(id => inmById[id]?.direccion).filter(Boolean).join(' | ') || '—')
      : (inmById[c.inmueble_id]?.direccion || '—'); // arrendamiento y corretaje: un solo inmueble
    return {
      ...c,
      tipo_contrato,
      inmueble,
      arrendatario: tipo_contrato !== 'Arrendamiento' ? '—' : (arrById[c.arrendatario_id]?.nombre || '—'),
      propietario: propById[c.propietario_id]?.nombre || '—',
    };
  });
}

// Solo contratos de arrendamiento (los pagos e incrementos aplican a estos).
async function contratosArrendamiento() {
  return (await contratosDetallados()).filter(c => c.tipo_contrato === 'Arrendamiento');
}

async function pagosDetallados() {
  const [items, cons, arrs, inms, props] = await Promise.all([
    pagos.all(), contratos.all(), arrendatarios.all(), inmuebles.all(), propietarios.all(),
  ]);
  const conById = Object.fromEntries(cons.map(c => [c.id, c]));
  const arrById = Object.fromEntries(arrs.map(a => [a.id, a]));
  const inmById = Object.fromEntries(inms.map(i => [i.id, i]));
  const propById = Object.fromEntries(props.map(p => [p.id, p]));
  return items.map(pg => {
    const contrato = conById[pg.contrato_id];
    const arrendatario = contrato ? (arrById[contrato.arrendatario_id]?.nombre || '—') : '—';
    const propietario = contrato ? (propById[contrato.propietario_id]?.nombre || '—') : '—';
    const parte = pg.parte || 'Arrendatario';
    return {
      ...pg,
      valor: Number(pg.valor) || 0,
      dias_mora: Number(pg.dias_mora) || 0,
      contrato_id: pg.contrato_id,
      contrato_numero: contrato?.numero || '—',
      arrendatario,
      propietario,
      parte,
      tipo_movimiento: pg.tipo_movimiento || 'Crédito',
      parte_nombre: parte === 'Propietario' ? propietario : arrendatario,
      inmueble: contrato ? (inmById[contrato.inmueble_id]?.direccion || '—') : '—',
    };
  });
}

async function incrementosDetallados() {
  const [items, cons, arrs, inms] = await Promise.all([
    incrementos.all(), contratos.all(), arrendatarios.all(), inmuebles.all(),
  ]);
  const conById = Object.fromEntries(cons.map(c => [c.id, c]));
  const arrById = Object.fromEntries(arrs.map(a => [a.id, a]));
  const inmById = Object.fromEntries(inms.map(i => [i.id, i]));
  return items.map(inc => {
    const contrato = conById[inc.contrato_id];
    return {
      ...inc,
      porcentaje: Number(inc.porcentaje) || 0,
      canon_anterior: Number(inc.canon_anterior) || 0,
      canon_nuevo: Number(inc.canon_nuevo) || 0,
      aplicado: Number(inc.aplicado) ? 1 : 0,
      contrato_id: inc.contrato_id,
      contrato_numero: contrato?.numero || '—',
      arrendatario: contrato ? (arrById[contrato.arrendatario_id]?.nombre || '—') : '—',
      inmueble: contrato ? (inmById[contrato.inmueble_id]?.direccion || '—') : '—',
    };
  });
}

async function mantenimientosDetallados() {
  const [items, inms] = await Promise.all([mantenimientos.all(), inmuebles.all()]);
  const inmById = Object.fromEntries(inms.map(i => [i.id, i]));
  return items.map(m => ({
    ...m,
    inmueble: inmById[m.inmueble_id]?.direccion || '—',
    estado: m.estado || (m.fecha_terminacion ? 'Terminado' : 'En proceso'),
  }));
}

async function predialesDetallados() {
  const [items, inms] = await Promise.all([prediales.all(), inmuebles.all()]);
  const inmById = Object.fromEntries(inms.map(i => [i.id, i]));
  return items.map(p => ({ ...p, inmueble: inmById[p.inmueble_id]?.direccion || '—' }));
}

// Servicios públicos: una fila por inmueble (con o sin registro).
async function serviciosPorInmueble() {
  const [inms, regs] = await Promise.all([inmuebles.all(), servicios.all()]);
  const porInm = Object.fromEntries(regs.map(r => [r.inmueble_id, r]));
  return inms
    .sort((a, b) => String(a.numero || '').localeCompare(String(b.numero || '')))
    .map(i => ({ inmueble: i, registro: porInm[i.id] || null }));
}

// ---- Numeración legible (P-001, A-001, I-001, C-001, PG-001, IN-001) ----
// El ID interno de Firestore es una cadena aleatoria; el usuario trabaja
// con un número consecutivo por tipo de registro.

const PREFIJOS = {
  propietarios: 'P', arrendatarios: 'A', inmuebles: 'I',
  contratos: 'C', pagos: 'PG', incrementos: 'IN',
  mantenimientos: 'MT', servicios: 'SP', prediales: 'PR',
};
const REPOS = { propietarios, arrendatarios, inmuebles, contratos, pagos, incrementos, mantenimientos, servicios, prediales };

function prefijoDe(entidad, data) {
  // Numeración por tipo: arrendamiento C-001, mandato MD-001, corretaje CR-001.
  if (entidad === 'contratos' && data && data.tipo_contrato === 'Mandato') return 'MD';
  if (entidad === 'contratos' && data && data.tipo_contrato === 'Corretaje') return 'CR';
  return PREFIJOS[entidad];
}

async function siguienteNumero(entidad, prefijo = PREFIJOS[entidad]) {
  const todos = await REPOS[entidad].all();
  const max = todos
    .filter(r => String(r.numero || '').startsWith(prefijo + '-'))
    .reduce((m, r) => {
      const n = parseInt(String(r.numero).replace(/\D/g, ''), 10);
      return Number.isNaN(n) ? m : Math.max(m, n);
    }, 0);
  return prefijo + '-' + String(max + 1).padStart(3, '0');
}

async function crear(entidad, data) {
  const prefijo = prefijoDe(entidad, data);
  return REPOS[entidad].create({ ...data, numero: await siguienteNumero(entidad, prefijo) });
}

// Asigna número a los registros existentes que aún no lo tienen
// (se ejecuta al iniciar el servidor).
async function numerarExistentes() {
  for (const entidad of Object.keys(REPOS)) {
    const todos = await REPOS[entidad].all();
    const clave = r => String(r.fecha_inicio || r.fecha || r.periodo || r.nombre || r.direccion || r.id);
    const sin = todos.filter(r => !r.numero).sort((x, y) => clave(x).localeCompare(clave(y)));
    for (const r of sin) {
      await REPOS[entidad].update(r.id, { numero: await siguienteNumero(entidad, prefijoDe(entidad, r)) });
    }
  }
}

// ---- Reglas de negocio ----

// Al registrar un pago, calcula automáticamente los días de mora
// (si fecha_pago es posterior al día de pago pactado del contrato) y
// el estado resultante ('Pagado', 'Pendiente' o 'En mora').
async function registrarPago(data) {
  const contrato = await contratos.find(data.contrato_id);
  let dias_mora = 0;
  let estado = data.estado || 'Pendiente';
  const parte = data.parte || 'Arrendatario';

  // La mora solo aplica al arrendatario; un movimiento al propietario no genera mora.
  if (parte === 'Propietario') {
    estado = data.fecha_pago ? 'Pagado' : 'Pendiente';
  } else if (contrato && data.fecha_pago) {
    const [anio, mes] = data.periodo.split('-').map(Number);
    const diaPago = contrato.dia_pago || 5;
    const fechaLimite = new Date(Date.UTC(anio, mes - 1, diaPago));
    const fechaPago = new Date(data.fecha_pago);
    const diffMs = fechaPago.getTime() - fechaLimite.getTime();
    dias_mora = Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
    estado = dias_mora > 0 ? 'En mora' : 'Pagado';
  } else if (!data.fecha_pago) {
    estado = 'Pendiente';
  }

  return crear('pagos', { ...data, parte, tipo_movimiento: data.tipo_movimiento || 'Crédito', dias_mora, estado });
}

// Al aplicar un incremento, recalcula el canon vigente del contrato
// asociado y marca el incremento como aplicado.
async function aplicarIncremento(id) {
  const inc = await incrementos.find(id);
  if (!inc) return null;
  const canonNuevo = Math.round(Number(inc.canon_anterior) * (1 + Number(inc.porcentaje) / 100));
  await incrementos.update(id, { aplicado: 1, canon_nuevo: canonNuevo });
  await contratos.update(inc.contrato_id, { canon: canonNuevo });
  return canonNuevo;
}

module.exports = {
  propietarios, arrendatarios, inmuebles, contratos, pagos, incrementos,
  inmueblesConPropietario, contratosDetallados, contratosArrendamiento, pagosDetallados, incrementosDetallados,
  mantenimientosDetallados, predialesDetallados, serviciosPorInmueble,
  mantenimientos, servicios, prediales,
  registrarPago, aplicarIncremento, crear, numerarExistentes,
};
