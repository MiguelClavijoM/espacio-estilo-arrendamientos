const express = require('express');
const path = require('path');
const bodyParser = require('body-parser');
const methodOverride = require('method-override');
const cookieSession = require('cookie-session');
const crypto = require('crypto');

const store = require('./db/datastore');

const app = express();
const PORT = process.env.PORT || 4000;

app.locals.empresa = require('./config/empresa');
// Formato único de dinero (COP): $1.500.000. Acepta números o texto (datos guardados como texto).
app.locals.cop = n => '$' + (Math.round(Number(String(n == null ? 0 : n).replace(/[^\d.-]/g, '')) || 0)).toLocaleString('es-CO');
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(bodyParser.urlencoded({ extended: true }));
app.use(methodOverride('_method'));
// Sesión en cookie firmada (HttpOnly). Caduca a las 2 h sin actividad.
// En producción defina SESSION_SECRET; si no, se genera uno al iniciar (las sesiones se cierran al reiniciar).
const PROD = process.env.NODE_ENV === 'production';
if (PROD) app.set('trust proxy', 1);
app.use(cookieSession({
  name: 'ee_sesion',
  keys: [process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex')],
  maxAge: 2 * 60 * 60 * 1000,
  httpOnly: true, sameSite: 'lax', secure: PROD,
}));
app.use((req, res, next) => { if (req.session && req.session.uid) req.session.ping = Math.floor(Date.now() / 60000); next(); }); // renueva la cookie
app.use((req, res, next) => { res.locals.usuario = req.session && req.session.uid ? req.session : null; res.locals.ruta = req.path; next(); });

// Las fotos de inmuebles solo se ven con sesión; CSS e imágenes del sitio son públicos (los usa el login).
const requiereSesion = (req, res, next) => (req.session && req.session.uid ? next() : res.redirect('/login?next=' + encodeURIComponent(req.originalUrl)));
app.use('/uploads', requiereSesion);
app.use(express.static(path.join(__dirname, 'public')));

app.use('/', require('./routes/auth'));
app.use(requiereSesion);
// Datos de la inmobiliaria editables (Plantillas → Datos de la inmobiliaria); se releen como mucho cada minuto.
const empresaSvc = require('./services/empresa');
app.use((req, res, next) => { empresaSvc.cargar().then(() => next(), next); });
app.use('/', require('./routes'));

// Manejador de errores básico (captura rechazos de promesas de las rutas async).
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send(`<pre>Error: ${err.message}</pre>`);
});

async function start() {
  // En Firestore los datos de ejemplo solo se insertan con SEED_DATOS=si (evita que reaparezcan al vaciar las colecciones).
  if (store.name.startsWith('mock') || process.env.SEED_DATOS === 'si') await store.seedIfEmpty();
  if (store.name.startsWith('mock')) {
    const auth = require('./services/auth');
    if (!(await auth.hayUsuarios())) {
      await auth.guardarAdmin({ usuario: 'admin', nombre: 'Administrador (demo)', clave: 'Demo-2026-ee' });
      console.log('[demo] Usuario de prueba: admin / Demo-2026-ee (solo modo mock).');
    }
  }
  await require('./services/repo').numerarExistentes();
  await empresaSvc.cargar(true);
  app.listen(PORT, () => {
    console.log(`Prototipo ESPACIO & ESTILO INMOBILIARIA corriendo en http://localhost:${PORT}`);
    console.log(`Motor de datos activo: ${store.name} (DB_DRIVER=${process.env.DB_DRIVER || 'mock'})`);
  });
}

start().catch(err => {
  console.error('No se pudo iniciar el servidor:', err);
  process.exit(1);
});
