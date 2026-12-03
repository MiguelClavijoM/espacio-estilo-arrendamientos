// Autenticación de un único usuario administrador.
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

module.exports = { guardarAdmin, hayUsuarios, validar, bloqueado, fallo, exito, norm };
