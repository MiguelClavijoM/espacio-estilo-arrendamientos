// Crea (o restablece la contraseña de) el usuario administrador.
// Uso: npm run crear-admin   (usa Firestore; defina GOOGLE_APPLICATION_CREDENTIALS)
const readline = require('readline');
const auth = require('../src/services/auth');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
let mudo = false;
const escribir = rl._writeToOutput;
rl._writeToOutput = function (s) { if (!mudo || /[\r\n]/.test(s)) escribir.call(rl, s); };

const preguntar = (texto, oculto) => new Promise(resolve => {
  mudo = false;
  rl.question(texto, r => { mudo = false; resolve(r); });
  mudo = !!oculto; // lo que se escriba a partir de aquí no se muestra
});

(async () => {
  console.log('== Crear usuario administrador ==');
  const usuario = (await preguntar('Usuario: ')).trim();
  const nombre = (await preguntar('Nombre completo: ')).trim();
  const c1 = await preguntar('Contraseña (mín. 10 caracteres): ', true);
  const c2 = await preguntar('Repita la contraseña: ', true);
  rl.close();
  if (usuario.length < 3) throw new Error('El usuario debe tener al menos 3 caracteres.');
  if (c1.length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres.');
  if (c1 !== c2) throw new Error('Las contraseñas no coinciden.');
  const r = await auth.guardarAdmin({ usuario, nombre, clave: c1 });
  console.log(r.creado ? 'Usuario creado.' : 'Usuario ya existía: contraseña actualizada.');
  process.exit(0);
})().catch(e => { console.error('Error:', e.message); process.exit(1); });
