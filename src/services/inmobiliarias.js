// Inmobiliarias de la plataforma (multi-inmobiliaria) y auditoría del SUPERUSUARIO.
// La principal (Espacio & Estilo) existe siempre con id «principal». Su plan, pagos y suspensión se guardan
// (si el SUPERUSUARIO los cambia) en un documento «principal» de la misma colección; sin él es de cortesía.
const store = require('../db/datastore');
const ctx = require('./contexto');
const auth = require('./auth');
const empresa = require('./empresa');

const planes = require('./planes');

const repo = () => store.repos.inmobiliarias;
const cache = new Map(); // id → { r, leidoEn } (registro leído como mucho una vez por minuto)

async function registro(id) {
  const c = cache.get(id);
  if (c && Date.now() - c.leidoEn < 60 * 1000) return c.r;
  const r = await repo().find(id);
  cache.set(id, { r: r || null, leidoEn: Date.now() });
  return r || null;
}

// Estado de una inmobiliaria: 'activa', 'suspendida' o 'no-existe'.
async function estado(id) {
  if (!id) return 'activa';
  const r = await registro(id);
  if (id === ctx.PRINCIPAL) return r && r.estado === 'suspendida' ? 'suspendida' : 'activa';
  return r ? (r.estado === 'suspendida' ? 'suspendida' : 'activa') : 'no-existe';
}

// Suscripción de una inmobiliaria (la principal es de cortesía: no vence ni tiene límite).
const CORTESIA = { estado: 'cortesia', plan: 'medida', ciclo: 'mensual', inicio: '' };
async function suscripcion(id) {
  if (!id) return CORTESIA;
  const r = await registro(id);
  if (id === ctx.PRINCIPAL) return (r && r.suscripcion) || CORTESIA;
  return (r && r.suscripcion) || null;
}

// ¿Pueden entrar hoy sus usuarios? Junta la suspensión manual y la suscripción.
async function acceso(id) {
  const e = await estado(id);
  if (e === 'suspendida') return { permitido: false, motivo: 'suspendida', mensaje: 'El acceso de esta inmobiliaria está suspendido. Comuníquese con Soporte.' };
  if (e === 'no-existe') return { permitido: false, motivo: 'no-existe', mensaje: 'Este usuario no tiene una inmobiliaria activa. Comuníquese con Soporte.' };
  const s = await suscripcion(id);
  return { ...planes.acceso(s), aviso: planes.aviso(s) };
}

// Uso del plan de la inmobiliaria en curso: inmuebles registrados frente al máximo del plan.
async function usoInmuebles(id = ctx.inmobiliaria()) {
  const s = await suscripcion(id);
  const usados = (await require('./repo').inmuebles.all()).length;
  const max = planes.maxInmuebles(s);
  return { usados, max, cabe: max == null || usados < max, plan: s ? planes.plan(s.plan) : null };
}

async function auditar(sesion, accion, inmobiliaria_id, detalle = '') {
  try {
    await store.repos.auditoria.create({
      fecha: new Date().toISOString(), usuario: (sesion && sesion.usuario) || '', accion,
      inmobiliaria_id: inmobiliaria_id || '', detalle: String(detalle).slice(0, 300),
    });
  } catch (e) { console.warn('[auditoria] No se pudo registrar:', e.message); }
}
async function auditoriaReciente(n = 30) {
  return (await store.repos.auditoria.all()).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, n);
}

// Lista para el panel: principal + las creadas, con su administrador y conteos.
async function listar() {
  const repoDatos = require('./repo');
  const [creadas, usuarios, contratos, inmuebles] = await Promise.all([
    repo().all(), auth.todos(), repoDatos.sinFiltro.contratos.all(), repoDatos.sinFiltro.inmuebles.all(),
  ]);
  const cuenta = (lista, id) => lista.filter(r => ctx.deRegistro(r) === id).length;
  const admins = id => usuarios.filter(u => u.rol !== 'plataforma' && (u.inmobiliaria_id || ctx.PRINCIPAL) === id).map(u => u.usuario);
  const filas = [{ id: ctx.PRINCIPAL, nombre: await empresa.nombreDe(ctx.PRINCIPAL), nit: '', ciudad: '', estado: await estado(ctx.PRINCIPAL), principal: true, creado: '', suscripcion: await suscripcion(ctx.PRINCIPAL) }]
    .concat(creadas.filter(r => r.id !== ctx.PRINCIPAL).sort((a, b) => String(a.creado).localeCompare(String(b.creado))));
  return filas.map(f => {
    const s = f.suscripcion || null;
    return {
      ...f, admins: admins(f.id), contratos: cuenta(contratos, f.id), inmuebles: cuenta(inmuebles, f.id),
      plan: s ? planes.plan(s.plan) : null, max: planes.maxInmuebles(s), acceso: planes.acceso(s),
    };
  });
}

const limpiar = x => String(x == null ? '' : x).trim().slice(0, 200);

// Crea la inmobiliaria, sus datos básicos y su primer usuario administrador.
async function crear(datos, sesion) {
  const nombre = limpiar(datos.nombre);
  if (nombre.length < 3) throw new Error('Escriba el nombre de la inmobiliaria.');
  const sus = planes.nueva({ plan: datos.plan, ciclo: datos.ciclo, estado: datos.estado_suscripcion });
  const id = await repo().create({ nombre, nit: limpiar(datos.nit), ciudad: limpiar(datos.ciudad), estado: 'activa', suscripcion: sus, creado: new Date().toISOString(), creado_por: sesion.usuario });
  try {
    const r = await auth.crearUsuario({ usuario: datos.admin_usuario, nombre: datos.admin_nombre, clave: datos.admin_clave, inmobiliaria_id: id });
    await empresa.guardar({
      nombre, nombre_carta: nombre, nit: datos.nit, ciudad: datos.ciudad, direccion: datos.direccion, direccion_contrato: datos.direccion,
      direccion_pago: datos.direccion, telefono: datos.telefono, telefono_contrato: datos.telefono, celular_contrato: datos.telefono,
      correo_contrato: datos.correo, representante: datos.representante,
    }, id);
    await auditar(sesion, 'Crear inmobiliaria', id, `${nombre} · administrador ${limpiar(datos.admin_usuario).toLowerCase()} · ${resumen(sus)}`);
    return { id, enlazado: r.enlazado };
  } catch (e) {
    await repo().remove(id); // si falla el usuario, no queda una inmobiliaria sin administrador
    throw e;
  }
}

async function cambiarEstado(id, nuevo, sesion) {
  const r = await editable(id);
  if (!r) throw new Error('Inmobiliaria no encontrada.');
  const e = nuevo === 'suspendida' ? 'suspendida' : 'activa';
  await repo().update(id, { estado: e });
  cache.delete(id);
  await auditar(sesion, e === 'suspendida' ? 'Suspender' : 'Activar', id, r.nombre);
}

// Texto corto de una suscripción para la auditoría.
function resumen(s) {
  if (!s) return 'sin plan';
  const p = planes.plan(s.plan);
  return [p ? p.nombre : s.plan, planes.CICLOS[s.ciclo] || s.ciclo, planes.ESTADOS[s.estado] || s.estado, s.vence ? 'vence ' + s.vence : 'no vence'].join(' · ');
}

async function editable(id) {
  const r = await repo().find(id);
  if (id === ctx.PRINCIPAL) return { ...(r || {}), id, nombre: await empresa.nombreDe(id) };
  if (!r) throw new Error('Inmobiliaria no encontrada.');
  return r;
}
async function guardarSuscripcion(r, nueva, sesion, accion) {
  await repo().update(r.id, { suscripcion: nueva });
  cache.delete(r.id);
  await auditar(sesion, accion, r.id, `${r.nombre}: ${resumen(r.suscripcion)} → ${resumen(nueva)}`);
  return nueva;
}

// Cambia plan, ciclo, estado o fecha de vencimiento (corrección manual del SUPERUSUARIO).
async function cambiarSuscripcion(id, datos, sesion) {
  const r = await editable(id);
  if (!planes.plan(datos.plan)) throw new Error('Elija un plan válido.');
  if (!planes.ESTADOS[datos.estado]) throw new Error('Elija un estado válido.');
  const actual = r.suscripcion || {};
  const nueva = { plan: datos.plan, ciclo: planes.CICLOS[datos.ciclo] ? datos.ciclo : 'mensual', estado: datos.estado, inicio: actual.inicio || planes.hoy() };
  if (datos.estado !== 'cortesia') {
    const vence = String(datos.vence || '').trim();
    if (vence && !planes.fechaValida(vence)) throw new Error('La fecha de vencimiento no es válida.');
    nueva.vence = vence || (datos.estado === 'prueba' ? planes.sumarDias(planes.hoy(), planes.DIAS_PRUEBA) : planes.finPeriodo(planes.hoy(), nueva.ciclo));
  }
  const notas = limpiar(datos.notas).slice(0, 300);
  if (notas) nueva.notas = notas;
  return guardarSuscripcion(r, nueva, sesion, 'Cambiar suscripción');
}

// Registra un pago: suma un mes o un año (desde el vencimiento si aún está vigente).
async function renovar(id, ciclo, sesion) {
  const r = await editable(id);
  return guardarSuscripcion(r, planes.renovar(r.suscripcion, ciclo), sesion, 'Renovar');
}

// Contacto de Soporte (lo muestran los mensajes de bloqueo y la página de precios).
const CONTACTO = ['nombre', 'correo', 'whatsapp'];
async function contacto() {
  const d = (await store.repos.configuracion.find('plataforma')) || {};
  return { nombre: d.nombre || 'Soporte', correo: d.correo || '', whatsapp: d.whatsapp || '' };
}
async function guardarContacto(datos, sesion) {
  const limpio = {};
  CONTACTO.forEach(k => { limpio[k] = limpiar(datos[k]).slice(0, 120); });
  limpio.whatsapp = limpio.whatsapp.replace(/[^\d+]/g, '');
  if (limpio.correo && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpio.correo)) throw new Error('El correo de Soporte no es válido.');
  await store.repos.configuracion.update('plataforma', limpio);
  await auditar(sesion, 'Cambiar contacto de Soporte', '', [limpio.nombre, limpio.correo, limpio.whatsapp].filter(Boolean).join(' · '));
}

async function nombre(id) {
  if (id === ctx.PRINCIPAL) return empresa.nombreDe(id);
  const r = await repo().find(id);
  return r ? r.nombre : '';
}
// Ids de todas las inmobiliarias (para tareas de arranque por inmobiliaria).
async function ids() { return [ctx.PRINCIPAL].concat((await repo().all()).map(r => r.id).filter(id => id !== ctx.PRINCIPAL)); }

module.exports = {
  estado, suscripcion, acceso, usoInmuebles, auditar, auditoriaReciente, listar, crear, cambiarEstado,
  cambiarSuscripcion, renovar, contacto, guardarContacto, nombre, ids,
};
