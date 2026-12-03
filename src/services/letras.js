// Utilidades para redactar contratos: números y fechas en letras (español de Colombia).
const UNI = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiún', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DEC = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CEN = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function menorMil(n) {
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100), r = n % 100;
  let t = CEN[c];
  if (r === 0) return t;
  let resto;
  if (r < 30) resto = UNI[r];
  else { const d = Math.floor(r / 10), u = r % 10; resto = DEC[d] + (u ? ' y ' + UNI[u] : ''); }
  return (t ? t + ' ' : '') + resto;
}

// Número entero a letras en minúscula. 'uno' final -> 'un' cuando precede sustantivo (apocope).
function numeroALetras(n) {
  n = Math.floor(Number(n) || 0);
  if (n === 0) return 'cero';
  const partes = [];
  const billones = Math.floor(n / 1e12); n %= 1e12;
  const milesMillon = Math.floor(n / 1e9); n %= 1e9;
  const millones = Math.floor(n / 1e6); n %= 1e6;
  const miles = Math.floor(n / 1e3); const resto = n % 1e3;
  const apocope = s => s.replace(/uno$/, 'un').replace(/veintiuno$/, 'veintiún');
  if (billones) partes.push(billones === 1 ? 'un billón' : apocope(menorMil(billones)) + ' billones');
  const mm = milesMillon * 1000 + millones; // millones totales (hasta 999.999)
  if (mm) {
    const m = mm >= 1000 ? apocope(numeroALetras(Math.floor(mm / 1000))) + ' mil' + (mm % 1000 ? ' ' + apocope(menorMil(mm % 1000)) : '') : apocope(menorMil(mm));
    partes.push(mm === 1 ? 'un millón' : m + ' millones');
  }
  if (miles) partes.push(miles === 1 ? 'mil' : apocope(menorMil(miles)) + ' mil');
  if (resto) partes.push(menorMil(resto));
  return partes.join(' ');
}

const mayus = s => s.toUpperCase();
const capitalizar = s => s.charAt(0).toUpperCase() + s.slice(1);

// "NOVECIENTOS MIL PESOS M/CTE ($900.000)"
function pesosEnLetras(n) {
  const v = Math.floor(Number(n) || 0);
  const pesos = (v % 1e6 === 0 && v !== 0) ? 'DE PESOS' : 'PESOS';
  return `${mayus(numeroALetras(v))} ${pesos} M/CTE ($${v.toLocaleString('es-CO')})`;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function partesFecha(iso) {
  const [a, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  if (!a || !m || !d) return null;
  return { a, m, d };
}

// "cuatro (4)" / año: "dos mil veintiséis (2026)"
const numConDigitos = n => `${numeroALetras(n)} (${n})`;
const anioEnLetras = a => `${numeroALetras(a)} (${a})`;

// Día cuatro (4), mes once (11) de dos mil veintiséis (2026)
function fechaContrato(iso) {
  const f = partesFecha(iso);
  if (!f) return '________';
  return `Día ${numConDigitos(f.d)}, mes ${numConDigitos(f.m)} de ${anioEnLetras(f.a)}`;
}
// "tres (3) del mes once (11) del año dos mil veintiséis (2026)"
function fechaFirma(iso) {
  const f = partesFecha(iso);
  if (!f) return 'el día ____ del mes ____ del año ______';
  return `el día ${numConDigitos(f.d)} del mes ${numConDigitos(f.m)} del año ${anioEnLetras(f.a)}`;
}

// Duración aproximada entre dos fechas: "un (1) año", "dos (2) años" o "seis (6) meses".
function duracion(inicio, fin, mesesFijos) {
  // Si el contrato trae la duración elegida a mano (en meses), se usa tal cual.
  const fijos = Math.round(Number(mesesFijos));
  if (fijos > 0) {
    if (fijos % 12 === 0) { const y = fijos / 12; return y === 1 ? 'un (1) año' : `${numeroALetras(y)} (${y}) años`; }
    return fijos === 1 ? 'un (1) mes' : `${numeroALetras(fijos)} (${fijos}) meses`;
  }
  const i = partesFecha(inicio), f = partesFecha(fin);
  if (!i || !f) return '________';
  const dias = (Date.UTC(f.a, f.m - 1, f.d) - Date.UTC(i.a, i.m - 1, i.d)) / 86400000 + 1;
  const meses = Math.round(dias / 30.4375);
  if (meses >= 12 && Math.abs(meses - Math.round(meses / 12) * 12) <= 1) {
    const y = Math.round(meses / 12);
    return y === 1 ? 'un (1) año' : `${numeroALetras(y)} (${y}) años`;
  }
  return meses === 1 ? 'un (1) mes' : `${numeroALetras(meses)} (${meses}) meses`;
}

module.exports = { numeroALetras, pesosEnLetras, fechaContrato, fechaFirma, duracion, numConDigitos, anioEnLetras, MESES, mayus, capitalizar, partesFecha };
