// Convierte las vistas HTML de los documentos (contratos, cartas) en un archivo Word (.docx) editable.
const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');

const LOGO = path.join(__dirname, '..', 'public', 'img', 'logo.png');
function logoDataUri() {
  try { return 'data:image/png;base64,' + fs.readFileSync(LOGO).toString('base64'); } catch (e) { return ''; }
}
const mm = n => Math.round(n * 56.7); // milímetros → twips

async function htmlADocx(html, opciones = {}) {
  const HTMLtoDOCX = require('html-to-docx');
  const $ = cheerio.load(html);
  const logo = logoDataUri();

  $('.no-print, .aviso, script, link, style, title, .marca').remove();
  $('img').each((_, el) => {
    const $i = $(el);
    $i.attr('src', logo);
    const alto = $i.closest('.pie').length ? 45 : 76; // px aprox.; el ancho se calcula solo
    $i.removeAttr('width').removeAttr('height').attr('style', 'height:' + alto + 'px');
  });

  // Encabezado y pie (en el PDF se repiten en cada hoja con thead/tfoot).
  let encabezado = '', pie = '';
  const tabla = $('table.hoja').first();
  if (tabla.length) {
    const enc = tabla.find('thead .enc').first();
    if (enc.length) encabezado = '<p style="text-align:center"><strong>' + enc.html() + '</strong></p>';
    const p = tabla.find('tfoot .pie').first();
    if (p.length) {
      const txt = p.find('.txt').html() || '';
      const img = p.find('img').first().toString();
      pie = '<p style="text-align:center">' + img + '</p><p style="text-align:center;font-size:9pt">' + txt + '</p>';
    }
  }
  let cuerpo = tabla.length ? tabla.find('tbody td').first() : $('body');
  cuerpo.find('.enc, .pie').remove();

  // Párrafos justificados, como en el PDF.
  cuerpo.find('p').each((_, el) => {
    const $p = $(el);
    if ($p.closest('.datos').length || $p.hasClass('izq')) return;
    if (!/text-align/.test($p.attr('style') || '')) $p.attr('style', ($p.attr('style') || '') + ';text-align:justify');
  });
  cuerpo.find('.titulo').each((_, el) => { $(el).replaceWith('<p style="text-align:center"><strong>' + $(el).html() + '</strong></p>'); });
  cuerpo.find('.enc-logo, .logo').each((_, el) => { $(el).replaceWith('<p style="text-align:right">' + $(el).html() + '</p>'); });

  // Bloques de firma: en el PDF usan flex; en Word se pasan a una tabla de 2 columnas.
  cuerpo.find('.firmas').each((_, el) => {
    const firmas = $(el).children('.firma').toArray();
    let filas = '';
    for (let i = 0; i < firmas.length; i += 2) {
      const celda = f => {
        if (!f) return '<td></td>';
        const $f = $(f);
        const titulo = $f.find('b').first().text();
        const datos = $f.find('.linea').first().html() || '';
        return '<td style="width:50%;vertical-align:top;border:none"><p><strong>' + titulo + '</strong></p><p>&nbsp;</p><p>&nbsp;</p><p>&nbsp;</p><p>______________________________</p><p style="text-align:left">' + datos + '</p><p style="text-align:left;font-size:8pt">Huella</p></td>';
      };
      filas += '<tr>' + celda(firmas[i]) + celda(firmas[i + 1]) + '</tr>';
    }
    $(el).replaceWith('<table border="0" style="width:100%;border:none">' + filas + '</table>');
  });
  // Línea de firma de la carta.
  cuerpo.find('.linea-f').each((_, el) => { $(el).replaceWith('<p>______________________________</p>'); });
  cuerpo.find('.firma-c > div').each((_, el) => { const $d = $(el); $d.replaceWith('<p style="text-align:left;margin:0">' + $d.html() + '</p>'); });

  // El primer <div> suelto se vuelve párrafo para que Word lo respete.
  cuerpo.find('div').each((_, el) => { const $d = $(el); if (!$d.find('p,table,div,ul,ol').length) $d.replaceWith('<p style="text-align:left">' + $d.html() + '</p>'); });

  cuerpo.find('br').each((_, el) => { const sig = el.nextSibling; if (sig && sig.type === 'text') sig.data = sig.data.replace(/^\s+/, ''); });
  const contenido = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' + cuerpo.html() + '</body></html>';
  const buf = await HTMLtoDOCX(contenido, encabezado ? '<!DOCTYPE html><html><body>' + encabezado + '</body></html>' : null, {
    header: !!encabezado,
    footer: !!pie || opciones.numeroPagina !== false,
    pageNumber: opciones.numeroPagina !== false,
    font: 'Arial',
    fontSize: 21,
    lineHeight: 1.15,
    table: { row: { cantSplit: true } },
    margins: opciones.margenes || { top: mm(14), right: mm(16), bottom: mm(14), left: mm(16), header: mm(8), footer: mm(8) },
    title: opciones.titulo || 'Documento',
    creator: 'ESPACIO & ESTILO INMOBILIARIA',
  }, pie ? '<!DOCTYPE html><html><body>' + pie + '</body></html>' : undefined);
  return Buffer.from(buf);
}

// Renderiza la vista y responde en HTML (PDF por impresión) o en Word según ?formato=word.
function salida(req, res, next, vista, datos, nombreArchivo, opciones) {
  if (req.query.formato !== 'word') return res.render(vista, datos);
  res.render(vista, datos, async (err, html) => {
    if (err) return next(err);
    try {
      const buf = await htmlADocx(html, { titulo: nombreArchivo, ...opciones });
      const limpio = String(nombreArchivo).replace(/[^\w.-]+/g, '_');
      res.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${limpio}.docx"`,
      });
      res.send(buf);
    } catch (e) { next(e); }
  });
}

module.exports = { htmlADocx, salida };
