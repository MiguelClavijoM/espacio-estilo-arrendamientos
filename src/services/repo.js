const store = require('../db/datastore');
const ctx = require('./contexto');

// ---- Separación por inmobiliaria ----
// Cada repositorio solo ve, crea y modifica registros de la inmobiliaria de la petición en curso.
// Sin inmobiliaria en curso se rechaza la operación (evita mezclar datos por error).
function porInmobiliaria(base, nombre) {
  const actual = () => {
    const inm = ctx.inmobiliaria();
    if (!inm) throw new Error(`Operación sobre «${nombre}» sin inmobiliaria en curso.`);
    return inm;
  };
  const propio = (r, inm) => !!r && ctx.deRegistro(r) === inm;
  const sinMarca = data => { const d = { ...(data || {}) }; delete d.inmobiliaria_id; return d; };
  return {
    async all() { const inm = actual(); return (await base.all()).filter(r => propio(r, inm)); },
    async find(id) { const inm = actual(); const r = await base.find(id); return propio(r, inm) ? r : null; },
    async create(data) { const inm = actual(); return base.create({ ...sinMarca(data), inmobiliaria_id: inm }); },
    async update(id, data) { const inm = actual(); if (propio(await base.find(id), inm)) await base.update(id, sinMarca(data)); },
    async remove(id) { const inm = actual(); if (propio(await base.find(id), inm)) await base.remove(id); },
  };
}
const COLECCIONES = ['propietarios', 'arrendatarios', 'inmuebles', 'contratos', 'pagos', 'incrementos', 'mantenimientos', 'servicios', 'prediales'];
// Acceso sin filtro: solo para el panel del SUPERUSUARIO (conteos por inmobiliaria).
const sinFiltro = Object.fromEntries(COLECCIONES.map(c => [c, store.repos[c]]));
const [propietarios, arrendatarios, inmuebles, contratos, pagos, incrementos, mantenimientos, servicios, prediales] =
  COLECCIONES.map(c => porInmobiliaria(store.repos[c], c));

// ---- Consultas "enriquecidas" (equivalentes a los JOIN de SQL) ----
// Firestore es una base de datos documental sin JOIN nativo; estas
// funciones resuelven las relaciones en memoria, sobre los documentos
// ya traídos de cada colección.

// ---- Canon vigente ----
// El contrato conserva el canon pactado al firmar. Cada incremento «Aplicado» rige a partir de su fecha:
// el canon vigente es el del último incremento aplicado cuya fecha ya llegó (o el del contrato si no hay).
const hoyISO = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); // hora de Colombia
function canonVigente(contrato, incs, hoy = hoyISO()) {
  const vigentes = (incs || [])
    .filter(i => i.contrato_id === contrato.id && Number(i.aplicado) === 1 && String(i.fecha) <= hoy)
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const ult = vigentes[vigentes.length - 1];
  return ult ? (Number(ult.canon_nuevo) || 0) : (Number(contrato.canon) || 0);
}

// ---- Próxima fecha de pago ----
// Para un contrato de arrendamiento vigente: el periodo siguiente al último pago del arrendatario
// (con fecha de pago registrada), vencido el día de pago pactado. Sin pagos, el periodo de inicio del contrato.
const DIA_MS = 24 * 3600 * 1000;
function proximoPago(contrato, pagosContrato, hoy = hoyISO()) {
  if ((contrato.tipo_contrato || 'Arrendamiento') !== 'Arrendamiento' || contrato.estado !== 'Vigente') return null;
  const pagados = (pagosContrato || [])
    .filter(p => (p.parte || 'Arrendatario') === 'Arrendatario' && p.fecha_pago && /^\d{4}-\d{2}$/.test(String(p.periodo || '')))
    .map(p => String(p.periodo)).sort();
  let anio, mes; // mes 1-12
  if (pagados.length) {
    [anio, mes] = pagados[pagados.length - 1].split('-').map(Number);
    mes += 1; if (mes > 12) { mes = 1; anio += 1; }
  } else if (/^\d{4}-\d{2}/.test(String(contrato.fecha_inicio || ''))) {
    [anio, mes] = String(contrato.fecha_inicio).split('-').map(Number);
  } else return null;
  const diaPago = Math.min(Math.max(Number(contrato.dia_pago) || 5, 1), new Date(Date.UTC(anio, mes, 0)).getUTCDate());
  const fecha = `${anio}-${String(mes).padStart(2, '0')}-${String(diaPago).padStart(2, '0')}`;
  if (contrato.fecha_fin && fecha > String(contrato.fecha_fin)) return null; // ya no quedan cánones por cobrar
  const dias = Math.round((Date.parse(fecha) - Date.parse(hoy)) / DIA_MS);
  const estado = dias < 0 ? 'Atrasado' : dias === 0 ? 'Hoy' : dias <= 7 ? 'Próximo' : 'Al día';
  return { fecha, periodo: fecha.slice(0, 7), dias, estado };
}

async function proximosPagos() {
  const [cons, pgs, arrs, inms, incs] = await Promise.all([contratos.all(), pagos.all(), arrendatarios.all(), inmuebles.all(), incrementos.all()]);
  const arrById = Object.fromEntries(arrs.map(a => [a.id, a]));
  const inmById = Object.fromEntries(inms.map(i => [i.id, i]));
  const hoy = hoyISO();
  return cons
    .map(c => {
      const prox = proximoPago(c, pgs.filter(p => p.contrato_id === c.id), hoy);
      return prox && {
        ...prox, contrato_id: c.id, contrato_numero: c.numero || '—', arrendatario_id: c.arrendatario_id,
        arrendatario: arrById[c.arrendatario_id]?.nombre || '—', inmueble: inmById[c.inmueble_id]?.direccion || '—',
        canon: canonVigente(c, incs, hoy),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

async function inmueblesConPropietario() {
  const [items, props, cons, incs] = await Promise.all([inmuebles.all(), propietarios.all(), contratos.all(), incrementos.all()]);
  const byId = Object.fromEntries(props.map(p => [p.id, p]));
  return items.map(inm => {
    // Canon vigente del inmueble: el de su contrato de arrendamiento vigente (si lo tiene).
    const c = cons.find(k => (k.tipo_contrato || 'Arrendamiento') === 'Arrendamiento' && k.inmueble_id === inm.id && k.estado === 'Vigente');
    return { ...inm, propietario_nombre: byId[inm.propietario_id]?.nombre || '—', canon_vigente: c ? canonVigente(c, incs) : 0 };
  });
}

async function contratosDetallados() {
  const [items, inms, arrs, props, incs, pgs] = await Promise.all([
    contratos.all(), inmuebles.all(), arrendatarios.all(), propietarios.all(), incrementos.all(), pagos.all(),
  ]);
  const hoy = hoyISO();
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
      canon_vigente: tipo_contrato === 'Arrendamiento' ? canonVigente(c, incs) : 0,
      proximo_pago: proximoPago({ ...c, tipo_contrato }, pgs.filter(p => p.contrato_id === c.id), hoy),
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

// Mora de un pago del arrendatario:
//  - Sin fecha de pago y vencido (día de pago + gracia): mora EN CURSO, contada hasta hoy (estado «En mora»).
//  - Con fecha de pago: los días de mora guardados al registrarlo.
// «mora_desde» es el día desde el que corre la mora (para el interés por mes).
function moraDe(pg, contrato, par, hoy) {
  const P = require('./parametros');
  const parte = pg.parte || 'Arrendatario';
  const dias = Number(pg.dias_mora) || 0;
  if (parte !== 'Arrendatario' || !contrato) return { dias_mora: dias, estado: pg.estado, mora_desde: null, mora_en_curso: false };
  const limite = P.fechaLimite(pg.periodo, contrato.dia_pago, par.dias_gracia);
  if (!pg.fecha_pago) {
    if (pg.estado !== 'Pagado' && limite && limite < hoy) return { dias_mora: P.diasEntre(limite, hoy), estado: 'En mora', mora_desde: limite, mora_en_curso: true };
    return { dias_mora: dias, estado: pg.estado, mora_desde: limite, mora_en_curso: false };
  }
  const desde = dias ? new Date(Date.parse(String(pg.fecha_pago).slice(0, 10)) - dias * DIA_MS).toISOString().slice(0, 10) : limite;
  return { dias_mora: dias, estado: pg.estado, mora_desde: desde, mora_en_curso: false };
}

async function pagosDetallados() {
  const [items, cons, arrs, inms, props, par] = await Promise.all([
    pagos.all(), contratos.all(), arrendatarios.all(), inmuebles.all(), propietarios.all(), require('./parametros').cargar(),
  ]);
  const hoy = hoyISO();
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
      ...moraDe(pg, contrato, par, hoy),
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
  const hoy = hoyISO();
  const norm = items.map(inc => ({
    ...inc,
    porcentaje: Number(inc.porcentaje) || 0,
    canon_anterior: Number(inc.canon_anterior) || 0,
    canon_nuevo: Number(inc.canon_nuevo) || 0,
    aplicado: Number(inc.aplicado) ? 1 : 0,
  }));
  return norm.map(inc => {
    const contrato = conById[inc.contrato_id];
    // Historial: incrementos aplicados de todos los contratos de ese mismo inmueble (más reciente primero).
    const inmuebleId = contrato ? contrato.inmueble_id : null;
    const historial = norm
      .filter(o => o.aplicado === 1 && conById[o.contrato_id] && (o.contrato_id === inc.contrato_id || (inmuebleId && conById[o.contrato_id].inmueble_id === inmuebleId)))
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
      .map(o => ({ fecha: o.fecha, tipo: o.tipo, porcentaje: o.porcentaje, canon_anterior: o.canon_anterior, canon_nuevo: o.canon_nuevo, futuro: String(o.fecha) > hoy }));
    return {
      ...inc,
      contrato_id: inc.contrato_id,
      contrato_numero: contrato?.numero || '—',
      arrendatario: contrato ? (arrById[contrato.arrendatario_id]?.nombre || '—') : '—',
      inmueble: contrato ? (inmById[contrato.inmueble_id]?.direccion || '—') : '—',
      canon_vigente: contrato ? canonVigente(contrato, norm) : 0,
      historial,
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
// (se ejecuta al iniciar el servidor, dentro de cada inmobiliaria).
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
    // La mora empieza a contar después del día de pago más los días de gracia de la inmobiliaria (Parámetros).
    const P = require('./parametros');
    const limite = P.fechaLimite(`${anio}-${String(mes).padStart(2, '0')}`, contrato.dia_pago, (await P.cargar()).dias_gracia);
    dias_mora = Math.max(0, P.diasEntre(limite, String(data.fecha_pago).slice(0, 10)));
    estado = dias_mora > 0 ? 'En mora' : 'Pagado';
  } else if (!data.fecha_pago) {
    estado = 'Pendiente';
  }

  return crear('pagos', { ...data, parte, tipo_movimiento: data.tipo_movimiento || 'Crédito', dias_mora, estado });
}

// Recalcula los días de mora de los pagos del arrendatario ya pagados (con fecha de pago), con el día de pago
// del contrato y los días de gracia actuales. Sin «aplicar», solo devuelve lo que cambiaría.
async function recalcularMora(aplicar = false) {
  const P = require('./parametros');
  const [items, cons, par] = await Promise.all([pagos.all(), contratos.all(), P.cargar()]);
  const conById = Object.fromEntries(cons.map(c => [c.id, c]));
  const cambios = [];
  for (const pg of items) {
    const c = conById[pg.contrato_id];
    if ((pg.parte || 'Arrendatario') !== 'Arrendatario' || !c || !pg.fecha_pago) continue;
    const limite = P.fechaLimite(pg.periodo, c.dia_pago, par.dias_gracia);
    if (!limite) continue;
    const dias = Math.max(0, P.diasEntre(limite, String(pg.fecha_pago).slice(0, 10)));
    const estado = dias > 0 ? 'En mora' : 'Pagado';
    if (dias !== (Number(pg.dias_mora) || 0) || estado !== pg.estado) {
      cambios.push({ id: pg.id, numero: pg.numero || '', contrato: c.numero || '', periodo: pg.periodo, fecha_pago: pg.fecha_pago, antes: { dias: Number(pg.dias_mora) || 0, estado: pg.estado }, despues: { dias, estado } });
    }
  }
  if (aplicar) for (const x of cambios) await pagos.update(x.id, { dias_mora: x.despues.dias, estado: x.despues.estado });
  return { cambios, gracia: par.dias_gracia };
}

// Al aplicar un incremento, recalcula el canon vigente del contrato
// asociado y marca el incremento como aplicado.
async function aplicarIncremento(id) {
  const inc = await incrementos.find(id);
  if (!inc) return null;
  const canonNuevo = Math.round(Number(inc.canon_anterior) * (1 + Number(inc.porcentaje) / 100));
  // Se guarda como incremento aplicado; rige desde su fecha (ver canonVigente). El canon pactado del contrato no se pisa.
  await incrementos.update(id, { aplicado: 1, canon_nuevo: canonNuevo });
  return canonNuevo;
}

module.exports = {
  recalcularMora,
  sinFiltro, COLECCIONES,
  propietarios, arrendatarios, inmuebles, contratos, pagos, incrementos,
  inmueblesConPropietario, contratosDetallados, contratosArrendamiento, pagosDetallados, incrementosDetallados,
  mantenimientosDetallados, predialesDetallados, serviciosPorInmueble,
  mantenimientos, servicios, prediales,
  registrarPago, aplicarIncremento, crear, numerarExistentes, canonVigente, proximoPago, proximosPagos,
};
