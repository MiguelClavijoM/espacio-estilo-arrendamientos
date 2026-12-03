// Catálogo de elementos del inmueble y generador de la frase para el contrato.
const { numeroALetras } = require('./letras');

// tipo 'cant' = lleva cantidad; 'si' = solo se marca (se asume uno).
const CATALOGO = [
  { clave: 'habitaciones', g: 'f', s: 'habitación', p: 'habitaciones', tipo: 'cant' },
  { clave: 'banos', g: 'm', s: 'baño', p: 'baños', tipo: 'cant' },
  { clave: 'cocina', g: 'f', s: 'cocina', p: 'cocinas', tipo: 'si' },
  { clave: 'sala_comedor', g: 'f', s: 'sala comedor', p: 'salas comedor', tipo: 'si' },
  { clave: 'zona_ropas', g: 'f', s: 'zona de ropas/lavado', p: 'zonas de ropas/lavado', tipo: 'si' },
  { clave: 'calentador', g: 'm', s: 'calentador', p: 'calentadores', tipo: 'si' },
  { clave: 'parqueaderos', g: 'm', s: 'parqueadero', p: 'parqueaderos', tipo: 'cant' },
  { clave: 'balcones', g: 'm', s: 'balcón', p: 'balcones', tipo: 'cant' },
  { clave: 'terrazas', g: 'f', s: 'terraza', p: 'terrazas', tipo: 'cant' },
  { clave: 'patio', g: 'm', s: 'patio', p: 'patios', tipo: 'si' },
  { clave: 'estudio', g: 'm', s: 'estudio', p: 'estudios', tipo: 'si' },
  { clave: 'deposito', g: 'm', s: 'depósito', p: 'depósitos', tipo: 'si' },
  { clave: 'cuarto_servicio', g: 'm', s: 'cuarto de servicio', p: 'cuartos de servicio', tipo: 'si' },
];

function cantidadLetras(n, g) {
  if (n === 1) return g === 'f' ? 'una (1)' : 'un (1)';
  let t = numeroALetras(n);
  if (g === 'f' && /uno$/.test(t)) t = t.replace(/uno$/, 'una');
  if (g === 'f' && /ún$/.test(t)) t = t.replace(/ún$/, 'una');
  return `${t} (${n})`;
}
const frase = (n, g, s, p) => `${cantidadLetras(n, g)} ${n === 1 ? s : p}`;

function unir(lista) {
  if (lista.length <= 1) return lista.join('');
  return lista.slice(0, -1).join(', ') + ' y ' + lista[lista.length - 1];
}

// items: [{clave,cantidad}], otras: [{nombre,cantidad}], extra: texto libre
function generarDescripcion(items = [], otras = [], extra = '') {
  const partes = [];
  CATALOGO.forEach(c => {
    const it = items.find(i => i.clave === c.clave);
    if (it) partes.push(frase(Math.max(1, it.cantidad || 1), c.g, c.s, c.p));
  });
  otras.forEach(o => { const n = Math.max(1, o.cantidad || 1); partes.push(n === 1 ? o.nombre : `${o.nombre} (${n})`); });
  const ex = (extra || '').trim().replace(/[.\s]+$/, '');
  if (ex) partes.push(ex);
  return unir(partes);
}

// Lee los campos del formulario (sel, cant, otras, descripcion_extra).
function desdeFormulario(body) {
  const sel = [].concat(body.sel || []);
  const cant = body.cant || {};
  const items = CATALOGO.filter(c => sel.includes(c.clave)).map(c => ({
    clave: c.clave,
    cantidad: c.tipo === 'cant' ? Math.min(99, Math.max(1, parseInt(cant[c.clave], 10) || 1)) : 1,
  }));
  const otrasRaw = body.otras ? (Array.isArray(body.otras) ? body.otras : Object.values(body.otras)) : [];
  const otras = otrasRaw
    .filter(o => o && String(o.nombre || '').trim())
    .map(o => ({ nombre: String(o.nombre).trim(), cantidad: Math.min(99, Math.max(1, parseInt(o.cantidad, 10) || 1)) }));
  const extra = (body.descripcion_extra || '').trim();
  return { caracteristicas: items, caracteristicas_otras: otras, descripcion_extra: extra, descripcion: generarDescripcion(items, otras, extra) };
}

module.exports = { CATALOGO, generarDescripcion, desdeFormulario };
