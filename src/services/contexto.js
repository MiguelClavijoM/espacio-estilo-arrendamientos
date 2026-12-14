// Inmobiliaria de la petición en curso (multi-inmobiliaria).
// Cada petición corre "dentro" de su inmobiliaria (AsyncLocalStorage): los repositorios filtran solos
// por ella, sin tener que pasarla a mano por todas las rutas y servicios.
// Los registros antiguos no tienen inmobiliaria_id: pertenecen a la inmobiliaria «principal»
// (Espacio & Estilo), así los datos existentes no se migran.
const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();
const PRINCIPAL = 'principal';

const inmobiliaria = () => { const s = als.getStore(); return s ? s.inm : null; };
const correr = (inm, fn) => als.run({ inm }, fn);

// Inmobiliaria con la que trabaja la sesión: la del usuario, o la que el SUPERUSUARIO abrió como soporte.
function deSesion(s) {
  if (!s || !s.uid) return null;
  if (s.plataforma) return s.soporte || null;
  return s.inm || PRINCIPAL; // sesiones anteriores a multi-inmobiliaria: principal
}
const deRegistro = r => (r && r.inmobiliaria_id) || PRINCIPAL;

module.exports = { PRINCIPAL, inmobiliaria, correr, deSesion, deRegistro };
