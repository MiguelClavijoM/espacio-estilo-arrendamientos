# Prototipo: Sistema de información para la gestión integral de arrendamientos

**ESPACIO & ESTILO INMOBILIARIA, Armenia (Quindío)**

Proyecto de Grado (Proyecto Aplicado), UNAD, Ingeniería de Sistemas · Fase 5
**Estudiantes:** Luis Miguel Clavijo Muñoz y Jazmín Jaramillo Salcedo
**Tutor:** Orlando Gómez Barboza

**Prototipo en línea:** https://espacio-estilo-arrendamientos--espacio-estilo-inmobiliaria.us-east4.hosted.app (requiere usuario y contraseña del administrador).

---

## 1. ¿Qué es este repositorio?

Es el **prototipo funcional (TRL 5)** del sistema descrito en el Documento Maestro del proyecto. Centraliza la información de arrendamientos de la inmobiliaria, que antes estaba dispersa en archivo físico, Excel, carpetas digitales y WhatsApp, y genera alertas automáticas de vencimientos, mora e incrementos.

**Tecnología:** Node.js + Express, vistas EJS renderizadas en el servidor y Firebase Firestore como base de datos. Arquitectura monolítica de tres capas (rutas, servicios con lógica de negocio y adaptador de datos). Despliegue en Firebase App Hosting.

## 2. ¿Qué hace el sistema?

El menú principal tiene diez secciones:

| Sección | Funcionalidad |
|---|---|
| Tablero | Alertas de contratos por vencer (hasta 90 días), arrendatarios en mora e incrementos pendientes. |
| Propietarios, arrendatarios e inmuebles | Crear, consultar, editar y eliminar (CRUD). Los inmuebles admiten fotografías. |
| Contratos | CRUD vinculando inmueble, arrendatario y propietario. Genera en Word el contrato de arrendamiento y el de administración (mandato). |
| Cánones / Mora | Registro de pagos con cálculo automático de días de mora, estado (Pagado, Pendiente, En mora), interés de mora (1,5 % mensual por defecto) y total a pagar. |
| Incrementos | Registro y aplicación. Al aplicar se recalcula el canon vigente del contrato. Genera en Word la carta de incremento al arrendatario. |
| Mantenimientos | Registro de arreglos por inmueble, con tipo, valor y estado. |
| Servicios públicos | Registro de los servicios de cada inmueble. |
| Prediales | Registro del impuesto predial por inmueble. |

**Acceso:** toda la aplicación requiere iniciar sesión. En la nube se usa Firebase Authentication (correo y contraseña) y el servidor mantiene la sesión en una cookie HttpOnly que caduca tras 2 horas sin actividad.

## 3. Cómo verlo funcionando (para el tutor)

**Requisito:** [Node.js](https://nodejs.org) 18 o superior. No se necesita cuenta de GitHub, de Firebase ni credenciales.

1. Descargar el código: botón verde **Code → Download ZIP** y descomprimirlo (o `git clone https://github.com/MiguelClavijoM/espacio-estilo-arrendamientos.git`).
2. Abrir una terminal en la carpeta del proyecto (la que contiene `package.json`) e instalar dependencias:

   ```bash
   npm install
   ```

3. Iniciar el prototipo en **modo demostración** (datos de ejemplo en memoria):

   ```bash
   npm run start:mock
   ```

4. Abrir **http://localhost:4000** e iniciar sesión con el usuario de prueba del modo demostración:

   - Usuario: `admin`
   - Contraseña: `Demo-2026-ee`

   (Este usuario solo existe en modo demostración. Los datos viven en memoria y se reinician al cerrar el servidor.)

   Para ver el panel de varias inmobiliarias, entre como SUPERUSUARIO: usuario `super`, contraseña `Super-2026-ee`.

**Recorrido sugerido (5 minutos):**
1. Ver el **tablero** con sus tres alertas.
2. Entrar a **Cánones / Mora → Nuevo** y registrar un pago con fecha posterior al día pactado: el sistema calcula los días de mora y lo marca "En mora".
3. Entrar a **Incrementos**, descargar la carta de un incremento pendiente y aplicarlo. Revisar en **Contratos** que el canon se actualizó.
4. En **Contratos**, descargar el contrato en Word.
5. Volver al **tablero** y comprobar que las alertas reflejan los cambios.

## 4. Modos de ejecución

El motor de datos se elige con la variable `DB_DRIVER`. La lógica de negocio y las vistas son idénticas en ambos modos; solo cambia el adaptador de persistencia, que implementa la misma interfaz (`all`, `find`, `create`, `update`, `remove`).

| Modo | Comando | Datos |
|---|---|---|
| Demostración | `npm run start:mock` | En memoria, se pierden al reiniciar. Sin credenciales. Usuario de prueba `admin`. |
| Firestore | `npm run start:firestore` | Persistentes en un proyecto de Firebase. Requiere credenciales (sección 5). |

## 5. Ejecutar con Firestore (opcional)

Las credenciales del proyecto de los estudiantes **no** se incluyen en el repositorio por seguridad. Para usar Firestore con otro proyecto:

1. Crear un proyecto en [Firebase Console](https://console.firebase.google.com) y habilitar **Firestore Database**.
2. En **Configuración del proyecto → Cuentas de servicio**, generar una clave privada y guardarla en la raíz como `serviceAccountKey.json` (ya está en `.gitignore`).
3. Indicar la ruta de la clave y ejecutar:

   - Windows (PowerShell):
     ```powershell
     $env:GOOGLE_APPLICATION_CREDENTIALS = "$PWD\serviceAccountKey.json"
     npm run start:firestore
     ```
   - Linux/macOS:
     ```bash
     export GOOGLE_APPLICATION_CREDENTIALS=serviceAccountKey.json
     npm run start:firestore
     ```

4. Sin configuración web de Firebase, el acceso usa el login local. Para crear o restablecer el usuario administrador: `npm run crear-admin`.
5. Para crear el SUPERUSUARIO (dueño de la plataforma, administra las inmobiliarias en `/plataforma`): `npm run superusuario`. Con Firebase Authentication el usuario es un correo; si ya tiene cuenta en Firebase se enlaza.

**Varias inmobiliarias.** Cada registro guarda `inmobiliaria_id`; los que no lo tienen son de la inmobiliaria principal (Espacio & Estilo), así los datos existentes no se migran. El SUPERUSUARIO crea inmobiliarias con su primer administrador, las suspende o activa, y puede «Entrar como soporte» (queda en la colección `auditoria`). Cada inmobiliaria tiene sus propios datos (colección `configuracion`), logo y plantillas.

**Planes y suscripción** (`src/services/planes.js`). Cada inmobiliaria creada tiene un plan por cantidad de inmuebles registrados (Básico 30, Estándar 80, Profesional 150, Empresarial 300 y A la medida) con ciclo mensual o anual (el anual cuesta 10 meses). Estados: prueba (30 días gratis), activa (vence al final del periodo pagado, con 5 días de gracia) y cortesía (no vence; la principal siempre es de cortesía). Desde 7 días antes del vencimiento los usuarios ven un aviso; al vencer no pueden entrar. Al llegar al límite del plan no se registran más inmuebles. El SUPERUSUARIO registra los pagos con «Registrar pago» y corrige el plan con «Cambiar plan». Los precios se cambian en `PLANES` y se publican en `/precios`. El contacto de Soporte que ven las inmobiliarias se edita en el panel.

**Adicional «Sitio web»** (`src/services/sitio.js`, `src/routes/sitio.js`). Página pública de cada inmobiliaria con los inmuebles que marque «Publicar en la web» y estén en estado Disponible (sin dirección exacta ni datos de personas). El SUPERUSUARIO lo activa en el panel y define la dirección `/sitio/<slug>` y, si la hay, el dominio propio de la inmobiliaria; la inmobiliaria escribe su presentación y WhatsApp en «Sitio web» y elige qué publicar. Para un dominio propio: agregarlo en App Hosting → Configuración → Dominios y crear en el DNS de la inmobiliaria los registros que indique Firebase; el servidor reconoce el dominio y muestra ese sitio (con o sin `www.`). Si la plataforma usa un dominio propio, se puede declarar en la variable `DOMINIO_PLATAFORMA` para que nunca se tome como sitio de una inmobiliaria.

Variables de entorno opcionales: `SESSION_SECRET` (firma de la cookie de sesión), `MORA_TASA_MENSUAL` (tasa de interés de mora, 1,5 por defecto), `SEED_DATOS=si` (carga datos de ejemplo en Firestore) y `STORAGE_BUCKET` (almacenamiento de fotos).

Los datos personales de la empresa (`src/config/empresa.privada.json`) y la configuración web de Firebase (`src/config/firebase.web.json`) no se suben a GitHub. Hay archivos `*.ejemplo.json` como guía.

## 6. Estructura del proyecto

```
├── src/
│   ├── server.js                # Punto de entrada (Express, puerto 4000), sesión y acceso
│   ├── routes/                  # Rutas HTTP (index.js: módulos, auth.js: inicio de sesión)
│   ├── services/
│   │   ├── repo.js              # Reglas de negocio (mora, incrementos)
│   │   ├── dashboard.js         # Consultas del tablero de alertas
│   │   ├── auth.js              # Acceso local (contraseñas con scrypt)
│   │   ├── word.js, letras.js   # Generación de documentos Word y números en letras
│   │   └── fotos.js             # Fotografías de inmuebles
│   ├── db/
│   │   ├── datastore.js         # Selector de adaptador (mock | firestore)
│   │   ├── mockAdapter.js       # Adaptador en memoria
│   │   ├── firestoreAdapter.js  # Adaptador Firestore
│   │   └── seedData.js          # Datos de ejemplo (ficticios)
│   ├── views/                   # Plantillas EJS de cada módulo y de los documentos
│   └── public/                  # Estilos e imágenes
├── scripts/crear-admin.js       # Crea o restablece el usuario administrador
├── scripts/superusuario.js      # Crea el SUPERUSUARIO de la plataforma
├── apphosting.yaml              # Configuración de Firebase App Hosting
├── package.json
└── .gitignore
```

## 7. Relación con el Documento Maestro

- **Diseño de la solución:** diagramas de casos de uso, clases, entidad-relación y wireframe.
- **Desarrollo del prototipo:** Sprint Review y matriz de pruebas funcionales de caja negra.
- **Anexo 3:** enlaces a este repositorio, al prototipo y a los videos.

Los datos incluidos en el repositorio son ficticios y solo sirven para demostración.
