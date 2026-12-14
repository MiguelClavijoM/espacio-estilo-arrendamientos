// Inmobiliarias de la plataforma (multi-inmobiliaria) y auditoría del SUPERUSUARIO.
// La principal (Espacio & Estilo) no es un documento: existe siempre con id «principal».
const store = require('../db/datastore');
const ctx = require('./contexto');
const auth = require('./auth');
const empresa = require('./empresa');

const repo = () => store.repos.inmobiliarias;
const cache = new Map(); // id → { estado, leidoEn }

// Estado de una inmobiliaria: 'activa', 'suspendida' o 'no-existe' (consultado como mucho una vez por minuto).
async function estado(id) {
  if (!id || id === ctx.PRINCIPAL) return 'activa';
  const c = cache.get(id);
  if (c && Date.now() - c.leidoEn < 60 * 1000) return c.estado;
  const r = await repo().find(id);
  const e = r ? (r.estado === 'suspendida' ? 'suspendida' : 'activa') : 'no-existe';
  cache.set(id, { estado: e, leidoEn: Date.now() });
  return e;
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
  const filas = [{ id: ctx.PRINCIPAL, nombre: await empresa.nombreDe(ctx.PRINCIPAL), nit: '', ciudad: '', estado: 'activa', principal: true, creado: '' }]
    .concat(creadas.sort((a, b) => String(a.creado).localeCompare(String(b.creado))));
  return filas.map(f => ({ ...f, admins: admins(f.id), contratos: cuenta(contratos, f.id), inmuebles: cuenta(inmuebles, f.id) }));
}

const limpiar = x => String(x == null ? '' : x).trim().slice(0, 200);

// Crea la inmobiliaria, sus datos básicos y su primer usuario administrador.
async function crear(datos, sesion) {
  const nombre = limpiar(datos.nombre);
  if (nombre.length < 3) throw new Error('Escriba el nombre de la inmobiliaria.');
  const id = await repo().create({ nombre, nit: limpiar(datos.nit), ciudad: limpiar(datos.ciudad), estado: 'activa', creado: new Date().toISOString(), creado_por: sesion.usuario });
  try {
    const r = await auth.crearUsuario({ usuario: datos.admin_usuario, nombre: datos.admin_nombre, clave: datos.admin_clave, inmobiliaria_id: id });
    await empresa.guardar({
      nombre, nombre_carta: nombre, nit: datos.nit, ciudad: datos.ciudad, direccion: datos.direccion, direccion_contrato: datos.direccion,
      direccion_pago: datos.direccion, telefono: datos.telefono, telefono_contrato: datos.telefono, celular_contrato: datos.telefono,
      correo_contrato: datos.correo, representante: datos.representante,
    }, id);
    await auditar(sesion, 'Crear inmobiliaria', id, `${nombre} · administrador ${limpiar(datos.admin_usuario).toLowerCase()}`);
    return { id, enlazado: r.enlazado };
  } catch (e) {
    await repo().remove(id); // si falla el usuario, no queda una inmobiliaria sin administrador
    throw e;
  }
}

async function cambiarEstado(id, nuevo, sesion) {
  if (id === ctx.PRINCIPAL) throw new Error('La inmobiliaria principal no se puede suspender.');
  const r = await repo().find(id);
  if (!r) throw new Error('Inmobiliaria no encontrada.');
  const e = nuevo === 'suspendida' ? 'suspendida' : 'activa';
  await repo().update(id, { estado: e });
  cache.delete(id);
  await auditar(sesion, e === 'suspendida' ? 'Suspender' : 'Activar', id, r.nombre);
}

async function nombre(id) {
  if (id === ctx.PRINCIPAL) return empresa.nombreDe(id);
  const r = await repo().find(id);
  return r ? r.nombre : '';
}
// Ids de todas las inmobiliarias (para tareas de arranque por inmobiliaria).
async function ids() { return [ctx.PRINCIPAL].concat((await repo().all()).map(r => r.id)); }

module.exports = { estado, auditar, auditoriaReciente, listar, crear, cambiarEstado, nombre, ids };
