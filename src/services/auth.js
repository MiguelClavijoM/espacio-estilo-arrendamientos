// Autenticación de usuarios. Cada usuario pertenece a una inmobiliaria (inmobiliaria_id; sin el campo: la principal),
// salvo el SUPERUSUARIO (rol «plataforma»), que administra las inmobiliarias desde /plataforma.
// Contraseñas con scrypt (módulo crypto de Node): nunca se guardan en texto plano.
const crypto = require('crypto');
const store = require('../db/datastore');

const usuarios = store.repos.usuarios;
const norm = u => String(u || '').trim().toLowerCase();

function hashClave(clave) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(clave), salt, 64);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verificarClave(clave, guardado) {
  const [alg, saltHex, hashHex] = String(guardado || '').split(':');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  const calc = crypto.scryptSync(String(clave), Buffer.from(saltHex, 'hex'), esperado.length);
  return crypto.timingSafeEqual(calc, esperado);
}

const DUMMY = hashClave('relleno-para-igualar-tiempos');

async function buscar(usuario) {
  const todos = await usuarios.all();
  return todos.find(u => norm(u.usuario) === norm(usuario)) || null;
}

// Crea el usuario o, si ya existe, le cambia la contraseña.
async function guardarAdmin({ usuario, nombre, clave }) {
  const datos = { usuario: norm(usuario), nombre: String(nombre || usuario).trim(), clave_hash: hashClave(clave), activo: true };
  const existente = await buscar(usuario);
  if (existente) { await usuarios.update(existente.id, datos); return { creado: false }; }
  await usuarios.create({ ...datos, creado: new Date().toISOString() });
  return { creado: true };
}

// Crea un usuario nuevo (falla si ya existe). Con Firebase Authentication activo, la cuenta se crea
// (o se enlaza, si el correo ya existe) en Firebase y aquí solo se guarda a qué inmobiliaria pertenece.
const usaFirebase = () => { const fb = require('../config/firebaseWeb'); return !!fb && store.name === 'firestore'; };
async function crearUsuario({ usuario, nombre, clave, inmobiliaria_id, rol = 'admin' }) {
  const u = norm(usuario);
  if (u.length < 3) throw new Error('El usuario debe tener al menos 3 caracteres.');
  if (await buscar(u)) throw new Error(`El usuario «${u}» ya existe.`);
  const datos = { usuario: u, nombre: String(nombre || u).trim(), rol, activo: true, creado: new Date().toISOString() };
  if (rol !== 'plataforma') datos.inmobiliaria_id = inmobiliaria_id;
  let enlazado = false;
  if (usaFirebase()) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u)) throw new Error('El usuario debe ser un correo electrónico.');
    const fa = require('firebase-admin').auth();
    let cuenta = await fa.getUserByEmail(u).catch(() => null);
    if (cuenta) enlazado = true;
    else {
      if (String(clave || '').length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres.');
      cuenta = await fa.createUser({ email: u, password: String(clave), displayName: datos.nombre });
    }
    datos.firebase_uid = cuenta.uid;
  } else {
    if (String(clave || '').length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres.');
    datos.clave_hash = hashClave(clave);
  }
  const id = await usuarios.create(datos);
  return { id, enlazado };
}

// Datos de la sesión de un usuario.
function sesionDe(u, extra = {}) {
  const s = { uid: u.id, nombre: u.nombre, usuario: u.usuario, t: Date.now(), ...extra };
  if (u.rol === 'plataforma') s.plataforma = true;
  else s.inm = u.inmobiliaria_id || 'principal';
  return s;
}
async function buscarPorFirebase(uid) {
  return (await usuarios.all()).find(u => u.firebase_uid && u.firebase_uid === uid) || null;
}
async function todos() { return usuarios.all(); }

async function hayUsuarios() { return (await usuarios.all()).length > 0; }

async function validar(usuario, clave) {
  const u = await buscar(usuario);
  const ok = verificarClave(clave, u ? u.clave_hash : DUMMY);
  return u && u.activo !== false && ok ? u : null;
}

// Límite de intentos fallidos por IP: 5 intentos → bloqueo de 15 minutos.
const intentos = new Map();
const MAX = 5, BLOQUEO = 15 * 60 * 1000;
function bloqueado(ip) {
  const r = intentos.get(ip);
  if (!r) return 0;
  if (r.hasta && r.hasta > Date.now()) return Math.ceil((r.hasta - Date.now()) / 60000);
  if (r.hasta) intentos.delete(ip);
  return 0;
}
function fallo(ip) {
  const r = intentos.get(ip) || { n: 0 };
  r.n += 1;
  if (r.n >= MAX) { r.hasta = Date.now() + BLOQUEO; r.n = 0; }
  intentos.set(ip, r);
}
const exito = ip => intentos.delete(ip);

module.exports = { guardarAdmin, crearUsuario, sesionDe, buscarPorFirebase, todos, usaFirebase, hashClave, hayUsuarios, validar, bloqueado, fallo, exito, norm };
