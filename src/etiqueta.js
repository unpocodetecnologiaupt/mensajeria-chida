import { SERVICIOS } from './red.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Code 39: solo los caracteres que usan las guías (MCH + dígitos).
const CODE39 = {
  0: '000110100', 1: '100100001', 2: '001100001', 3: '101100000', 4: '000110001', 5: '100110000', 6: '001110000',
  7: '000100101', 8: '100100100', 9: '001100100', C: '101001000', H: '100001100', M: '101000010', '*': '010010100',
};
function codigoBarras(texto) {
  let x = 0, barras = '';
  for (const ch of `*${texto}*`) {
    [...CODE39[ch]].forEach((ancho, i) => {
      const w = ancho === '1' ? 3 : 1;
      if (i % 2 === 0) barras += `<rect x="${x}" width="${w}" height="60"/>`;
      x += w;
    });
    x += 1;
  }
  return `<svg viewBox="0 0 ${x - 1} 60" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Código de barras ${esc(texto)}">${barras}</svg>`;
}

export function etiquetaHtml(g) {
  const bloque = (titulo, p) => `<section><h2>${titulo}</h2><strong>${esc(p.nombre)}</strong><p>${esc(p.direccion || 'Sin dirección')}</p><p class="ciudad">${esc(p.ciudad)}</p><p>${esc(p.telefono)}</p></section>`;
  const { largo_cm: l, ancho_cm: a, alto_cm: h, peso_kg, contenido } = g.paquete;
  return `<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Etiqueta ${g.guia}</title>
<style>
@page{size:4in 6in;margin:0}*{box-sizing:border-box;margin:0}
body{font-family:Bahnschrift,"DIN Alternate","Segoe UI",sans-serif;background:#d9dde3;color:#000;padding:24px}
main{width:4in;height:6in;margin:auto;background:#fff;display:flex;flex-direction:column;border:2px solid #000;overflow:hidden}
header{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;font-weight:700;font-size:17px}
header span{background:#000;color:#fff;padding:4px 10px;text-transform:uppercase}
section{border-top:2px solid #000;padding:10px 14px}h2{font-size:11px;font-weight:400}section p{font-size:13px}
.destino{flex:1}.destino strong{font-size:20px}.destino .ciudad{font-size:28px;font-weight:700;line-height:1.1;margin:6px 0}
.datos{font-size:12px;display:flex;justify-content:space-between;gap:10px}
.codigo{text-align:center}.codigo svg{width:100%;height:76px;display:block}.codigo b{font-size:19px;letter-spacing:.12em}
small{display:block;text-align:center;padding:5px;border-top:2px solid #000;font-size:11px}
button{display:block;margin:0 auto 16px;font:inherit;padding:9px 18px;background:#14181f;color:#fff;border:0;border-radius:4px;cursor:pointer}
@media print{body{padding:0;background:#fff}button{display:none}}
</style><button onclick="print()">Imprimir etiqueta</button><main>
<header>Mensajería Chida<span>${esc(SERVICIOS[g.servicio].nombre)}</span></header>
${bloque('Remitente', g.remitente)}<div class="destino">${bloque('Destinatario', g.destinatario)}</div>
<section class="datos"><span>${esc(peso_kg)} kg${l && a && h ? ` · ${esc(l)}×${esc(a)}×${esc(h)} cm` : ''}</span><span>${esc(contenido)}</span><span>${esc(g.referencia)}</span></section>
<section class="codigo">${codigoBarras(g.guia)}<b>${g.guia}</b></section><small>Etiqueta de prueba, sin validez</small></main></html>`;
}
