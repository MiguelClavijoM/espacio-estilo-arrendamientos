// Datos de la empresa (tomados del RUT). Los datos de contacto comerciales van aquí;
// los datos personales del titular (NIT/cédula, representante, correo) se leen de
// src/config/empresa.privada.json, que NO se sube a GitHub (ver .gitignore).
// Son los valores por defecto: la inmobiliaria puede cambiarlos en Plantillas → Datos de la inmobiliaria
// (se guardan en la base de datos, ver services/empresa.js).
const fs = require('fs');
const path = require('path');

let privada = {};
try {
  privada = JSON.parse(process.env.EMPRESA_PRIVADA_JSON || fs.readFileSync(path.join(__dirname, 'empresa.privada.json'), 'utf8'));
} catch (e) { /* opcional */ }

module.exports = {
  nombre: 'ESPACIO & ESTILO INMOBILIARIA',
  nombre_carta: 'Espacio & Estilo Inmobiliaria', // como firma en las cartas
  actividad: 'Actividades inmobiliarias realizadas con bienes propios o arrendados (CIIU 6810)',
  direccion: 'Cra 13 # 17-39 Of. 01',
  ciudad: 'Armenia, Quindío',
  telefono: '320 667 9865',
  // Datos que aparecen en los contratos (membrete y notificaciones).
  matricula_mercantil: '283885',
  direccion_contrato: 'Carrera 13 Nro. 17-39 Local 1',
  direccion_pago: 'Carrera 13 Nro. 17-39 Local 1 pasaje comercial La Giralda',
  telefono_contrato: '323-3056-830',
  celular_contrato: '320-6679-865',
  correo_contrato: 'Espacio.Estilo.Inmobiliaria@gmail.com',
  lema: 'Compra y venta, arriendos, administración y asesorías de inmuebles',
  nit: privada.nit || '',
  cedula: privada.cedula || '',
  cedula_expedicion: privada.cedula_expedicion || 'Armenia, Quindío',
  representante: privada.representante || '',
  correo: privada.correo || '',
};
