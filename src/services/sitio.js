// Adicional «Sitio web»: página pública de cada inmobiliaria con sus inmuebles publicados.
// Configuración en la colección «configuracion»: documento «sitio» (principal) o «sitio_<id>» (las demás).
//  - El SUPERUSUARIO activa el adicional y define la dirección (/sitio/<slug>) y el dominio propio.
//  - La inmobiliaria escribe su presentación y contacto, y elige qué inmuebles publicar.
// Solo se publican inmuebles marcados «Publicar en la web» y en estado Disponible; nunca la dirección exacta
// ni datos de propietarios, arrendatarios o contratos.
const store = require('../db/datastore');
const ctx = require('./contexto');

const repo = () => store.repos.configuracion;
const docId = inm => (inm === ctx.PRINCIPAL ? 'sitio' : 'sitio_' + inm);

// Precio del adicional (se muestra en /precios). Ajustable.
const ADICIONAL = { nombre: 'Sitio web', precioMensual: 39000, precioAnual: 390000, instalacionDominio: 80000 };
const OPERACIONES = ['Arriendo', 'Venta', 'Arriendo o venta'];

const limpiar = (x, n = 200) => String(x == null ? '' : x).trim().slice(0, n);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
// Dominio sin protocolo, ruta ni «www.» (se aceptan las dos formas al recibir visitas).
function normDominio(d) {
  let x = limpiar(d, 120).toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/\.$/, '');
  if (x.startsWith('www.')) x = x.slice(4);
  return x;
}
const DOMINIO = /^(?=.{4,120}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
// Direcciones de la propia plataforma: nunca se toman como dominio de una inmobiliaria.
const esPlataforma = h => !h || h === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(h) || /\.hosted\.app$|\.web\.app$|\.firebaseapp\.com$|\.run\.app$/.test(h)
  || (process.env.DOMINIO_PLATAFORMA || '').split(',').map(normDominio).filter(Boolean).includes(normDominio(h));

// ---- Lectura con caché (un minuto) ----
let todos = null; // { leidoEn, lista: [{ inm, ...config }] }
async function cargarTodos(forzar) {
  if (!forzar && todos && Date.now() - todos.leidoEn < 60 * 1000) return todos.lista;
  const ids = await require('./inmobiliarias').ids();
  const lista = await Promise.all(ids.map(async inm => ({ inm, ...((await repo().find(docId(inm))) || {}) })));
  todos = { leidoEn: Date.now(), lista };
  return lista;
}
const olvidar = () => { todos = null; };

const vacio = inm => ({ inm, activo: false, slug: '', dominio: '', presentacion: '', whatsapp: '', correo: '', horario: '' });
async function de(inm = ctx.inmobiliaria()) {
  const c = (await cargarTodos()).find(x => x.inm === inm);
  return { ...vacio(inm), ...(c || {}), activo: !!(c && c.activo) };
}
async function porSlug(slug) {
  const s = String(slug || '').toLowerCase();
  const c = (await cargarTodos()).find(x => x.activo && x.slug === s);
  return c ? { ...vacio(c.inm), ...c } : null;
}
async function porDominio(host) {
  const h = normDominio(host);
  if (esPlataforma(h)) return null;
  const c = (await cargarTodos()).find(x => x.activo && x.dominio && x.dominio === h);
  return c ? { ...vacio(c.inm), ...c } : null;
}
// ¿El dominio pertenece a alguna inmobiliaria (aunque el adicional esté apagado)? Para responder «no disponible».
async function dominioRegistrado(host) {
  const h = normDominio(host);
  if (esPlataforma(h)) return null;
  return (await cargarTodos()).find(x => x.dominio && x.dominio === h) || null;
}

// ---- Escritura ----
// SUPERUSUARIO: activa el adicional y fija dirección y dominio.
async function guardarAdmin(inm, datos, sesion) {
  const slug = limpiar(datos.slug, 40).toLowerCase();
  const dominio = normDominio(datos.dominio);
  const activo = datos.activo === 'si' || datos.activo === true;
  if (activo && !SLUG.test(slug)) throw new Error('La dirección del sitio debe tener entre 3 y 40 letras minúsculas, números o guiones (ej.: espacio-estilo).');
  if (slug && !SLUG.test(slug)) throw new Error('La dirección del sitio solo admite letras minúsculas, números y guiones.');
  if (dominio && !DOMINIO.test(dominio)) throw new Error('El dominio no es válido (ej.: espacioyestilo.com).');
  if (dominio && esPlataforma(dominio)) throw new Error('Ese dominio es de la plataforma; escriba el dominio propio de la inmobiliaria.');
  const otros = (await cargarTodos(true)).filter(x => x.inm !== inm);
  if (slug && otros.some(x => x.slug === slug)) throw new Error(`La dirección «${slug}» ya la usa otra inmobiliaria.`);
  if (dominio && otros.some(x => x.dominio === dominio)) throw new Error(`El dominio «${dominio}» ya lo usa otra inmobiliaria.`);
  await repo().update(docId(inm), { activo, slug, dominio });
  olvidar();
  const inmobiliarias = require('./inmobiliarias');
  await inmobiliarias.auditar(sesion, 'Sitio web', inm, [activo ? 'activo' : 'apagado', slug && '/sitio/' + slug, dominio].filter(Boolean).join(' · '));
}

// Inmobiliaria: presentación y contacto del sitio.
async function guardarContenido(datos, inm = ctx.inmobiliaria()) {
  const correo = limpiar(datos.correo, 120);
  if (correo && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) throw new Error('El correo no es válido.');
  const whatsapp = limpiar(datos.whatsapp, 20).replace(/[^\d+]/g, '');
  if (whatsapp && whatsapp.replace(/\D/g, '').length < 10) throw new Error('Escriba el WhatsApp con el indicativo del país (ej.: 573001234567).');
  await repo().update(docId(inm), { presentacion: limpiar(datos.presentacion, 600), whatsapp, correo, horario: limpiar(datos.horario, 120) });
  olvidar();
}

// ---- Inmuebles publicados ----
const publicable = i => i && i.publicar_web === 'si' && (i.estado || 'Disponible') === 'Disponible';
const precio = i => Number(String(i.precio_web || '').replace(/[^\d]/g, '')) || 0;
const cantidad = (i, clave) => ((i.caracteristicas || []).find(c => c.clave === clave) || {}).cantidad || 0;
// Datos que sí se pueden mostrar en público.
function publico(i) {
  const { CATALOGO } = require('./caracteristicas');
  const tipo = i.clase || i.tipo || 'Inmueble';
  const op = OPERACIONES.includes(i.operacion) ? i.operacion : 'Arriendo';
  const lugar = [i.barrio, i.ciudad].filter(Boolean).join(', ');
  const caracteristicas = (i.caracteristicas || []).map(c => {
    const k = CATALOGO.find(x => x.clave === c.clave);
    if (!k) return null;
    return k.tipo === 'cant' ? `${c.cantidad} ${c.cantidad === 1 ? k.s : k.p}` : k.s.charAt(0).toUpperCase() + k.s.slice(1);
  }).filter(Boolean).concat((i.caracteristicas_otras || []).map(o => (o.cantidad > 1 ? `${o.nombre} (${o.cantidad})` : o.nombre)));
  return {
    id: i.id, numero: i.numero || '', titulo: limpiar(i.titulo_web, 120) || `${tipo} en ${op.toLowerCase()}${i.barrio ? ' — ' + i.barrio : ''}`,
    tipo: i.tipo || '', operacion: op, lugar, precio: precio(i), area: Number(i.area) || 0, estrato: i.estrato || '',
    habitaciones: cantidad(i, 'habitaciones'), banos: cantidad(i, 'banos'), parqueaderos: cantidad(i, 'parqueaderos'),
    descripcion: limpiar(i.descripcion_web, 2000), caracteristicas, fotos: (i.fotos || []).filter(f => /^[\w.-]+$/.test(f)),
  };
}
async function inmuebles(inm) {
  return ctx.correr(inm, async () => (await require('./repo').inmuebles.all()).filter(publicable).map(publico)
    .sort((a, b) => String(b.numero).localeCompare(String(a.numero), 'es', { numeric: true })));
}

module.exports = {
  ADICIONAL, OPERACIONES, de, porSlug, porDominio, dominioRegistrado, guardarAdmin, guardarContenido,
  inmuebles, publicable, normDominio, esPlataforma, olvidar,
};
