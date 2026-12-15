// Consulta dinámica de cánones y mora: una matriz con filas a elección (contrato, arrendatario o inmueble)
// y una columna por mes. Cada celda resume los pagos del periodo; también marca los meses en que el canon
// ya debía pagarse y no hay ningún pago registrado ("Sin registro").
const repo = require('./repo');

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const DIMENSIONES = { contrato: 'Contrato', arrendatario: 'Arrendatario', inmueble: 'Inmueble' };
const ESTADOS = ['Pagado', 'Pendiente', 'En mora', 'Sin registro'];
const GRAVEDAD = { Pagado: 1, Pendiente: 2, 'Sin registro': 3, 'En mora': 4 }; // la celda muestra el peor estado

const hoyISO = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); // hora de Colombia

function opciones(q, anioActual) {
  const anio = /^\d{4}$/.test(String(q.anio || '')) ? Number(q.anio) : anioActual;
  const filas = DIMENSIONES[q.filas] ? q.filas : 'contrato';
  let desde = Math.min(Math.max(parseInt(q.desde, 10) || 1, 1), 12);
  let hasta = Math.min(Math.max(parseInt(q.hasta, 10) || 12, 1), 12);
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  const estado = ESTADOS.includes(q.estado) ? q.estado : '';
  const parte = ['Arrendatario', 'Propietario', 'Todos'].includes(q.parte) ? q.parte : 'Arrendatario';
  return { anio, filas, desde, hasta, estado, parte };
}

async function matriz(q = {}) {
  const hoy = hoyISO();
  const op = opciones(q, Number(hoy.slice(0, 4)));
  const [pagos, contratos] = await Promise.all([repo.pagosDetallados(), repo.contratosArrendamiento()]);
  const conById = Object.fromEntries(contratos.map(c => [c.id, c]));
  const meses = [];
  for (let m = op.desde; m <= op.hasta; m++) meses.push({ n: m, periodo: `${op.anio}-${String(m).padStart(2, '0')}`, nombre: MESES[m - 1] });

  // Clave y etiqueta de la fila según la dimensión elegida.
  const filaDe = c => {
    if (op.filas === 'arrendatario') return { clave: 'a:' + (c.arrendatario_id || '-'), etiqueta: c.arrendatario || '—', sub: '' };
    if (op.filas === 'inmueble') return { clave: 'i:' + (c.inmueble_id || '-'), etiqueta: c.inmueble || '—', sub: '' };
    return { clave: 'c:' + c.id, etiqueta: c.numero || '—', sub: [c.arrendatario, c.inmueble].filter(x => x && x !== '—').join(' · ') };
  };
  const filas = new Map();
  const fila = c => {
    const f = filaDe(c);
    if (!filas.has(f.clave)) filas.set(f.clave, { ...f, busqueda: [], celdas: Object.fromEntries(meses.map(m => [m.periodo, { valor: 0, pagado: 0, pagos: 0, ids: [], estados: new Set() }])) });
    const r = filas.get(f.clave);
    if (c.numero && !r.busqueda.includes(c.numero)) r.busqueda.push(c.numero);
    return r;
  };

  // 1) Pagos registrados del año.
  pagos
    .filter(p => conById[p.contrato_id] && meses.some(m => m.periodo === p.periodo))
    .filter(p => op.parte === 'Todos' || p.parte === op.parte)
    .forEach(p => {
      const celda = fila(conById[p.contrato_id]).celdas[p.periodo];
      celda.valor += p.valor; celda.pagos += 1; celda.ids.push(p.id); celda.estados.add(p.estado || 'Pendiente');
      if (p.estado === 'Pagado') celda.pagado += p.valor;
    });

  // 2) Meses que ya debían pagarse (dentro del contrato y hasta hoy) sin ningún pago del arrendatario.
  if (op.parte !== 'Propietario') {
    contratos.forEach(c => {
      const ini = String(c.fecha_inicio || '').slice(0, 7), fin = String(c.fecha_fin || '').slice(0, 7);
      meses.forEach(m => {
        if (!ini || m.periodo < ini || (fin && m.periodo > fin)) return;
        const limite = `${m.periodo}-${String(Math.min(Number(c.dia_pago) || 5, 28)).padStart(2, '0')}`;
        if (limite > hoy) return; // aún no vence
        const hay = pagos.some(p => p.contrato_id === c.id && p.periodo === m.periodo && p.parte === 'Arrendatario');
        if (!hay) fila(c).celdas[m.periodo].estados.add('Sin registro');
      });
    });
  }

  // Estado de cada celda (el más grave) y totales.
  const lista = [...filas.values()].map(r => {
    let recaudado = 0, porCobrar = 0;
    meses.forEach(m => {
      const c = r.celdas[m.periodo];
      c.estado = [...c.estados].sort((a, b) => GRAVEDAD[b] - GRAVEDAD[a])[0] || '';
      delete c.estados;
      recaudado += c.pagado; porCobrar += c.valor - c.pagado;
    });
    return { ...r, recaudado, porCobrar };
  })
    .filter(r => !op.estado || meses.some(m => r.celdas[m.periodo].estado === op.estado))
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es', { numeric: true }));

  const totales = Object.fromEntries(meses.map(m => [m.periodo, lista.reduce((s, r) => s + r.celdas[m.periodo].pagado, 0)]));
  const conteo = Object.fromEntries(ESTADOS.map(e => [e, lista.reduce((s, r) => s + meses.filter(m => r.celdas[m.periodo].estado === e).length, 0)]));
  const anios = [...new Set(pagos.map(p => Number(String(p.periodo || '').slice(0, 4))).filter(Boolean).concat(op.anio, Number(hoy.slice(0, 4))))].sort();
  return { op, meses, filas: lista, totales, recaudado: lista.reduce((s, r) => s + r.recaudado, 0), porCobrar: lista.reduce((s, r) => s + r.porCobrar, 0), conteo, anios, dimensiones: DIMENSIONES, estados: ESTADOS, MESES };
}

// CSV para Excel (separador ';' y BOM para que abra bien las tildes en Excel en español).
function csv(m, cop) {
  const esc = v => { const t = String(v == null ? '' : v); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const cab = [m.dimensiones[m.op.filas]].concat(m.op.filas === 'contrato' ? ['Arrendatario · Inmueble'] : [], m.meses.map(x => x.nombre + ' ' + m.op.anio), ['Recaudado', 'Por cobrar']);
  const lineas = [cab];
  m.filas.forEach(r => {
    lineas.push([r.etiqueta].concat(m.op.filas === 'contrato' ? [r.sub] : [], m.meses.map(x => {
      const c = r.celdas[x.periodo];
      return c.estado ? (c.valor ? cop(c.valor) + ' ' : '') + '(' + c.estado + ')' : '';
    }), [cop(r.recaudado), cop(r.porCobrar)]));
  });
  lineas.push(['Total recaudado'].concat(m.op.filas === 'contrato' ? [''] : [], m.meses.map(x => cop(m.totales[x.periodo])), [cop(m.recaudado), cop(m.porCobrar)]));
  return '﻿' + lineas.map(l => l.map(esc).join(';')).join('\r\n');
}

module.exports = { matriz, csv };
