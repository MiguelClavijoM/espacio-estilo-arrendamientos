// Crea el SUPERUSUARIO (dueño de la plataforma): administra las inmobiliarias desde /plataforma.
// Uso: npm run superusuario   (usa Firestore; defina GOOGLE_APPLICATION_CREDENTIALS)
// Con Firebase Authentication configurado (src/config/firebase.web.json), el usuario es un correo:
// si ya tiene cuenta en Firebase se enlaza; si no, se crea con la contraseña que escriba.
const readline = require('readline');
const store = require('../src/db/datastore');
const auth = require('../src/services/auth');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
let mudo = false;
const escribir = rl._writeToOutput;
rl._writeToOutput = function (s) { if (!mudo || /[\r\n]/.test(s)) escribir.call(rl, s); };
const preguntar = (texto, oculto) => new Promise(resolve => {
  mudo = false;
  rl.question(texto, r => { mudo = false; resolve(r); });
  mudo = !!oculto;
});

(async () => {
  console.log(`== Crear SUPERUSUARIO (${store.name}) ==`);
  const usuario = (await preguntar(auth.usaFirebase() ? 'Correo: ' : 'Usuario: ')).trim();
  const nombre = (await preguntar('Nombre completo: ')).trim();
  const c1 = await preguntar('Contraseña (mín. 10 caracteres; vacía si el correo ya tiene cuenta en Firebase): ', true);
  const c2 = c1 ? await preguntar('Repita la contraseña: ', true) : '';
  rl.close();
  if (c1 !== c2) throw new Error('Las contraseñas no coinciden.');
  const r = await auth.crearUsuario({ usuario, nombre, clave: c1, rol: 'plataforma' });
  console.log(r.enlazado ? 'SUPERUSUARIO creado (enlazado a la cuenta de Firebase existente).' : 'SUPERUSUARIO creado.');
  process.exit(0);
})().catch(e => { console.error('Error:', e.message); process.exit(1); });
