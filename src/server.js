const express = require('express');
const path = require('path');
const bodyParser = require('body-parser');
const methodOverride = require('method-override');
const cookieSession = require('cookie-session');
const crypto = require('crypto');

const store = require('./db/datastore');

const app = express();
const PORT = process.env.PORT || 4000;

// Datos de la inmobiliaria de la petición en curso (ver services/empresa.js).
app.locals.empresa = require('./services/empresa').E;
// Formato único de dinero (COP): $1.500.000. Acepta números o texto (datos guardados como texto).
app.locals.cop = n => '$' + (Math.round(Number(String(n == null ? 0 : n).replace(/[^\d.-]/g, '')) || 0)).toLocaleString('es-CO');
// Dinero abreviado para tablas anchas: $8.527.400 → 8,53 M; $893.000 → 893 mil.
app.locals.copCorto = n => {
  const v = Math.round(Number(String(n == null ? 0 : n).replace(/[^\d.-]/g, '')) || 0), a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 2 }) + ' M';
  if (a >= 1e3) return Math.round(v / 1e3).toLocaleString('es-CO') + ' mil';
  return v.toLocaleString('es-CO');
};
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

// ---- Sitios web públicos de las inmobiliarias (adicional «Sitio web»), sin sesión ----
const sitioSvc = require('./services/sitio');
const sitioRouter = require('./routes/sitio');
// Dominio propio: si la visita llega por el dominio de una inmobiliaria, se muestra su sitio (CSS e imágenes pasan).
app.use((req, res, next) => {
  if (/^\/(css|img|js)\//.test(req.path) || sitioSvc.esPlataforma(sitioSvc.normDominio(req.hostname))) return next();
  (async () => {
    const s = await sitioSvc.porDominio(req.hostname);
    if (!s) {
      if (await sitioSvc.dominioRegistrado(req.hostname)) return res.status(404).render('sitio/no-disponible');
      return next();
    }
    req.sitio = s;
    res.locals.base = '';
    sitioRouter(req, res, next);
  })().catch(next);
});
// Dirección de la plataforma: /sitio/<slug>
app.use('/sitio/:slug', (req, res, next) => {
  sitioSvc.porSlug(req.params.slug).then(s => {
    if (!s) return res.status(404).render('sitio/no-disponible');
    req.sitio = s;
    res.locals.base = '/sitio/' + s.slug;
    next();
  }).catch(next);
}, sitioRouter);

// Las fotos de inmuebles solo se ven con sesión; CSS e imágenes del sitio son públicos (los usa el login).
const requiereSesion = (req, res, next) => (req.session && req.session.uid ? next() : res.redirect('/login?next=' + encodeURIComponent(req.originalUrl)));
app.use('/uploads', requiereSesion);
app.use(express.static(path.join(__dirname, 'public')));

app.use('/', require('./routes/auth'));
app.use(requiereSesion);

// ---- Multi-inmobiliaria ----
const ctx = require('./services/contexto');
const empresaSvc = require('./services/empresa');
const logoSvc = require('./services/logo');
const inmobiliariasSvc = require('./services/inmobiliarias');
// SUPERUSUARIO: sin inmobiliaria abierta solo ve el panel de la plataforma; los demás no entran a él.
app.use((req, res, next) => {
  const s = req.session;
  const enPanel = req.path === '/plataforma' || req.path.startsWith('/plataforma/');
  if (s.plataforma && !s.soporte && !enPanel) return res.redirect('/plataforma');
  if (!s.plataforma && enPanel) return res.status(403).send('No autorizado');
  next();
});
// Cada petición corre dentro de su inmobiliaria: los repositorios, los datos, el logo y las plantillas son los suyos.
app.use((req, res, next) => {
  const inm = ctx.deSesion(req.session);
  if (!inm) { res.locals.logo = null; return next(); }
  ctx.correr(inm, async () => {
    try {
      // Suspendida, prueba terminada o plan vencido: se cierra la sesión (el SUPERUSUARIO en soporte sí entra).
      const acceso = await inmobiliariasSvc.acceso(inm);
      if (!req.session.plataforma && !acceso.permitido) {
        req.session = null;
        return res.redirect('/login?bloqueo=' + encodeURIComponent(acceso.motivo || 'suspendida'));
      }
      res.locals.avisoPlan = acceso.aviso || (req.session.plataforma && !acceso.permitido ? acceso.mensaje : null);
      res.locals.contactoSoporte = res.locals.avisoPlan && !req.session.plataforma ? await inmobiliariasSvc.contacto() : null;
      await Promise.all([empresaSvc.cargar(), logoSvc.cargar()]);
      res.locals.logo = logoSvc.url();
      next();
    } catch (e) { next(e); }
  });
});
app.get('/logo', (req, res, next) => logoSvc.enviar(req, res).catch(next));
app.use('/plataforma', require('./routes/plataforma'));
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
  if (store.name.startsWith('mock')) {
    const auth = require('./services/auth');
    if (!(await auth.todos()).some(u => u.rol === 'plataforma')) {
      await auth.crearUsuario({ usuario: 'super', nombre: 'Superusuario (demo)', clave: 'Super-2026-ee', rol: 'plataforma' });
      console.log('[demo] SUPERUSUARIO de prueba: super / Super-2026-ee (solo modo mock).');
    }
  }
  // Numeración legible de registros sin número, dentro de cada inmobiliaria.
  for (const inm of await require('./services/inmobiliarias').ids()) {
    await ctx.correr(inm, () => require('./services/repo').numerarExistentes());
  }
  app.listen(PORT, () => {
    console.log(`Prototipo ESPACIO & ESTILO INMOBILIARIA corriendo en http://localhost:${PORT}`);
    console.log(`Motor de datos activo: ${store.name} (DB_DRIVER=${process.env.DB_DRIVER || 'mock'})`);
  });
}

start().catch(err => {
  console.error('No se pudo iniciar el servidor:', err);
  process.exit(1);
});
