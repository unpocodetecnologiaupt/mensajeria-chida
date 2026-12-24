const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pesos = (n) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const fecha = (f, o = { dateStyle: 'medium' }) => new Date(f).toLocaleString('es-MX', o);

const ESTADOS = {
  creada: ['Creada', '#5a6270'], recolectada: ['Recolectada', '#6a4bc4'], en_transito: ['En tránsito', '#1f5fbf'],
  en_centro_local: ['En centro local', '#007487'], en_ruta: ['En ruta de entrega', '#d6006f'], entregada: ['Entregada', '#187a48'],
  incidencia: ['Incidencia', '#b3261e'], en_devolucion: ['En devolución', '#a85800'], devuelta: ['Devuelta', '#7a4a1c'], cancelada: ['Cancelada', '#5a6270'],
};
const FINALES = ['entregada', 'cancelada', 'devuelta'];
const color = (e) => `style="--c:${ESTADOS[e][1]}"`;
const chip = (e) => `<span class="chip" ${color(e)}>${ESTADOS[e][0]}</span>`;

let red, envios = [], elegida = null, vista = 'inicio', pidiendo = null, firma = {};

async function api(ruta, metodo = 'GET', cuerpo) {
  const r = await fetch('/api' + ruta, { method: metodo, headers: cuerpo && { 'content-type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) });
  const datos = await r.json();
  if (!r.ok) throw new Error(datos.error);
  return datos;
}
let relojAviso;
function avisar(texto, error = false) {
  const a = $('#aviso');
  a.textContent = texto; a.className = 'visible' + (error ? ' error' : '');
  clearTimeout(relojAviso); relojAviso = setTimeout(() => (a.className = ''), error ? 6000 : 3000);
}
const intentar = (fn) => async (...a) => { try { await fn(...a); } catch (e) { avisar(e.message, true); } };
// Solo vuelve a pintar si cambió algo: así no se pierde el foco en cada consulta.
function cambio(clave, datos) { const n = JSON.stringify(datos); if (firma[clave] === n) return false; firma[clave] = n; return true; }

// --- Mapa ---
const punto = ([lat, lon]) => [(lon + 118) * 30, (33.5 - lat) * 32];
const ETIQUETA = { 'Hermosillo': [10, -12], 'León': [-8, -16, 'end'], 'Querétaro': [10, -14], 'Toluca': [-14, 2, 'end'], 'Ciudad de México': [-6, 28, 'end'], 'Puebla': [-2, 30, 'middle'], 'Veracruz': [10, -14], 'Guadalajara': [-14, 6, 'end'], 'Culiacán': [-14, 6, 'end'], 'Oaxaca': [-12, 20, 'end'], 'Villahermosa': [0, 32, 'middle'], 'Mérida': [-14, -12, 'end'], 'Cancún': [-4, -18, 'middle'] };
function pintarRed() {
  const lineas = red.tramos.map(([a, b]) => { const [x1, y1] = punto(red.ciudades[a]), [x2, y2] = punto(red.ciudades[b]); return `<line data-t="${a}|${b}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; });
  const nodos = Object.entries(red.ciudades).map(([c, p]) => { const [x, y] = punto(p), [dx, dy, ancla = 'start'] = ETIQUETA[c] ?? [14, 5]; return `<circle class="ciudad" cx="${x}" cy="${y}" r="7"/><text x="${x + dx}" y="${y + dy}" text-anchor="${ancla}">${c}</text>`; });
  $('#mapa').innerHTML = lineas.join('') + nodos.join('') + '<g id="paquetes"></g>';
}
function pintarPaquetes(activos) {
  const g = $('#paquetes'), vivos = new Set(), enCiudad = {};
  for (const e of [...activos].reverse()) {
    vivos.add(e.guia);
    let n = g.querySelector(`[data-guia="${e.guia}"]`);
    if (!n) {
      n = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      n.dataset.guia = e.guia;
      n.innerHTML = '<title></title><rect x="-8" y="-8" width="16" height="16" rx="2"/>';
      n.onclick = () => abrir(e.guia);
      g.append(n);
    }
    const i = (enCiudad[e.ciudad_actual] = (enCiudad[e.ciudad_actual] ?? -1) + 1);
    const [x, y] = punto(red.ciudades[e.ciudad_actual]);
    // Espiral para que los paquetes de una misma ciudad no se encimen.
    const r = i ? 11 * Math.sqrt(i) + 5 : 0, ang = i * 2.4;
    n.style.transform = `translate(${x + r * Math.cos(ang)}px,${y + r * Math.sin(ang)}px)`;
    n.setAttribute('class', 'paquete' + (e.guia === elegida ? ' elegido' : ''));
    $('title', n).textContent = `${e.guia}: ${ESTADOS[e.estado][0]}, ${e.ciudad_actual}`;
    $('rect', n).setAttribute('fill', ESTADOS[e.estado][1]);
  }
  for (const n of [...g.children]) if (!vivos.has(n.dataset.guia)) n.remove();
}
function marcarRuta(eventos = []) {
  const c = eventos.map((e) => e.ciudad);
  const usados = new Set(c.slice(1).flatMap((x, i) => [`${x}|${c[i]}`, `${c[i]}|${x}`]));
  document.querySelectorAll('#mapa line').forEach((l) => l.classList.toggle('ruta', usados.has(l.dataset.t)));
}

// --- Tabla ---
function pintarTabla() {
  if (!cambio('tabla', [envios, elegida])) return;
  const foco = document.activeElement?.dataset?.foco;
  $('#filas').innerHTML = envios.map((e) => `<tr data-guia="${e.guia}" class="${e.guia === elegida ? 'elegida' : ''}">
    <td><button class="enlace" data-abrir="${e.guia}" data-foco="a${e.guia}">${e.guia}</button></td>
    <td>${e.origen} → ${e.destino}</td><td>${esc(e.destinatario.nombre)}</td><td>${chip(e.estado)}</td><td>${e.ciudad_actual}</td>
    <td>${FINALES.includes(e.estado) || e.estado === 'incidencia' ? '' : `<button data-avanzar="${e.guia}" data-foco="m${e.guia}">Avanzar</button>`}</td></tr>`).join('')
    || `<tr><td colspan="6" class="vacio">${$('#buscar').value || $('#estado').value ? 'Ningún envío coincide con el filtro.' : 'Todavía no hay envíos. Crea una guía o genera 5 de prueba.'}</td></tr>`;
  if (foco) $(`[data-foco="${foco}"]`)?.focus();
}

// --- Panel ---
const ACCIONES = {
  cancelar: ['Cancelar envío', 'motivo', 'Motivo de cancelación', 'Envío cancelado'],
  devolver: ['Devolver', 'motivo', 'Motivo de devolución', 'Devolución iniciada'],
  incidencia: ['Reportar incidencia', 'motivo', 'Qué pasó', 'Incidencia reportada'],
  resolver: ['Resolver incidencia', 'nota', 'Cómo se resolvió', 'Incidencia resuelta'],
  recoleccion: ['Programar recolección', 'fecha', '', 'Recolección programada'],
};
function accionesDe(e) {
  if (FINALES.includes(e.estado)) return [];
  if (e.estado === 'incidencia') return ['resolver'];
  return [...(e.estado === 'creada' ? ['recoleccion'] : []), 'incidencia',
    ...(['creada', 'recolectada'].includes(e.estado) ? ['cancelar'] : e.estado === 'en_devolucion' ? [] : ['devolver'])];
}
function pintarDetalle(e) {
  marcarRuta(e.eventos);
  if (!cambio('panel', [e, pidiendo])) return;
  const previo = $('#panel .motivo input')?.value;
  const p = e.paquete, a = accionesDe(e), pide = pidiendo && a.includes(pidiendo) && ACCIONES[pidiendo];
  $('#panel').innerHTML = `<div class="cabeza"><h2>${e.guia}</h2><button data-cerrar>Cerrar</button></div>
    ${chip(e.estado)} en ${e.ciudad_actual}
    <div class="avance" ${color(e.estado)}><i style="width:${(e.progreso.paso / e.progreso.total) * 100}%"></i></div>
    <div class="acciones">${FINALES.includes(e.estado) || e.estado === 'incidencia' ? '' : `<button class="principal" data-avanzar="${e.guia}">Avanzar a ${ESTADOS[e.siguiente.estado][0].toLowerCase()}</button>`}
      ${a.map((x) => `<button data-pedir="${x}" class="${x === 'cancelar' ? 'peligro' : ''}">${ACCIONES[x][0]}</button>`).join('')}
      <button data-etiqueta="${e.guia}">Ver etiqueta</button></div>
    ${pide ? `<form class="motivo"><input name="${pide[1]}" aria-label="${pide[2] || 'Fecha'}" placeholder="${pide[2]}" ${pidiendo === 'recoleccion' ? 'type="date" required' : ''}><button class="principal">Confirmar</button></form>` : ''}
    <dl><dt>Ruta</dt><dd>${e.origen} → ${e.destino}</dd>
      <dt>Remitente</dt><dd>${esc(e.remitente.nombre)}</dd>
      <dt>Destinatario</dt><dd>${esc(e.destinatario.nombre)}${e.destinatario.direccion ? `<br>${esc(e.destinatario.direccion)}` : ''}</dd>
      <dt>Paquete</dt><dd>${esc(p.peso_kg)} kg${p.contenido ? `, ${esc(p.contenido)}` : ''}</dd>
      <dt>Servicio</dt><dd>${red.servicios[e.servicio].nombre}, ${pesos(e.precio)}</dd>
      <dt>Entrega estimada</dt><dd>${fecha(e.entrega_estimada)}</dd>
      ${e.recoleccion ? `<dt>Recolección</dt><dd>${esc(e.recoleccion.fecha)} ${esc(e.recoleccion.horario)}</dd>` : ''}
      ${e.referencia ? `<dt>Referencia</dt><dd>${esc(e.referencia)}</dd>` : ''}</dl>
    <ol class="eventos">${e.eventos.map((v) => `<li ${color(v.estado)}>${esc(v.descripcion)}<small>${v.ciudad}, ${fecha(v.fecha, { dateStyle: 'short', timeStyle: 'medium' })}</small></li>`).join('')}</ol>`;
  const campo = $('#panel .motivo input');
  if (campo) { if (previo) campo.value = previo; campo.focus(); }
}
function pintarInicio() {
  vista = 'inicio'; elegida = null; pidiendo = null; firma.panel = null; marcarRuta();
  $('#panel').innerHTML = '<p class="vacio">Elige un envío en el mapa o en la tabla para ver su rastreo.</p>';
}
function pintarFormulario() {
  vista = 'nuevo'; elegida = null; pidiendo = null; firma.panel = null; marcarRuta();
  const ciudades = (sel) => Object.keys(red.ciudades).map((c) => `<option ${c === sel ? 'selected' : ''}>${c}</option>`).join('');
  const persona = (id, titulo, sel) => `<fieldset><legend>${titulo}</legend>
    <label>Nombre<input name="${id}.nombre" required></label><label>Ciudad<select name="${id}.ciudad">${ciudades(sel)}</select></label>
    <label>Dirección<input name="${id}.direccion"></label><label>Teléfono<input name="${id}.telefono" type="tel"></label></fieldset>`;
  $('#panel').innerHTML = `<div class="cabeza"><h2>Nueva guía</h2><button data-cerrar>Cerrar</button></div>
    <form class="formulario" id="alta">${persona('remitente', 'Remitente', 'Ciudad de México')}${persona('destinatario', 'Destinatario', 'Monterrey')}
    <fieldset class="tres"><legend>Paquete</legend>
      <label>Peso kg<input name="paquete.peso_kg" type="number" min="0.1" step="0.1" value="1" required></label>
      <label>Largo cm<input name="paquete.largo_cm" type="number" min="0" value="30"></label>
      <label>Ancho cm<input name="paquete.ancho_cm" type="number" min="0" value="20"></label>
      <label>Alto cm<input name="paquete.alto_cm" type="number" min="0" value="10"></label></fieldset>
    <fieldset><label>Contenido<input name="paquete.contenido"></label><label>Referencia<input name="referencia"></label></fieldset>
    <div class="opciones" id="opciones" role="radiogroup" aria-label="Servicio"></div>
    <button class="principal">Generar guía</button></form>`;
  $('#alta input').focus();
  cotizar();
}
function datosAlta() {
  const d = {};
  for (const [k, v] of new FormData($('#alta'))) {
    if (v === '') continue;
    const [a, b] = k.split('.');
    if (!b) d[a] = v; else (d[a] ??= {})[b] = /_(kg|cm)$/.test(b) ? Number(v) : v;
  }
  return d;
}
let turno = 0;
const cotizar = intentar(async () => {
  const d = datosAlta(), mio = ++turno;
  if (!(d.paquete?.peso_kg > 0)) return;
  const q = await api('/cotizar', 'POST', { origen: d.remitente.ciudad, destino: d.destinatario.ciudad, paquete: d.paquete });
  if (mio !== turno || !$('#opciones')) return;
  const marcada = q.opciones.some((o) => o.servicio === d.servicio) ? d.servicio : 'estandar';
  $('#opciones').innerHTML = q.opciones.map((o) => `<label class="opcion"><input type="radio" name="servicio" value="${o.servicio}" ${o.servicio === marcada ? 'checked' : ''}><span>${o.nombre}, ${o.dias_estimados ? `${o.dias_estimados} día${o.dias_estimados > 1 ? 's' : ''}` : 'hoy'}</span><b>${pesos(o.precio)}</b></label>`).join('');
});

// --- Datos ---
async function refrescar() {
  const filtro = new URLSearchParams({ limite: 200 });
  if ($('#buscar').value.trim()) filtro.set('buscar', $('#buscar').value.trim());
  if ($('#estado').value) filtro.set('estado', $('#estado').value);
  const pedida = elegida;
  const [lista, est, sim, detalle] = await Promise.all([api('/envios?' + filtro), api('/estadisticas'), api('/simulacion'),
    pedida && api('/envios/' + pedida).catch(() => null)]);
  envios = lista;
  pintarTabla();
  pintarPaquetes(envios.filter((e) => !FINALES.includes(e.estado)));
  $('#resumen').innerHTML = `<b>${est.activos}</b>${est.activos === 1 ? 'envío activo' : 'envíos activos'}<br>${est.por_estado.entregada ?? 0} entregados, ${est.por_estado.incidencia ?? 0} con incidencia<br>${pesos(est.ventas_mxn)} en guías`;
  if (cambio('sim', sim)) {
    $('#sim-activa').checked = sim.activa;
    for (const [id, v] of [['#sim-intervalo', sim.intervalo_seg], ['#sim-prob', sim.prob_incidencia]]) {
      const s = $(id);
      if (![...s.options].some((o) => +o.value === v)) s.add(new Option(id === '#sim-prob' ? `${Math.round(v * 100)} %` : `${v} s`, v));
      s.value = String(v);
    }
  }
  if (pedida && pedida === elegida) detalle ? pintarDetalle(detalle) : pintarInicio();
}
const actualizar = intentar(refrescar);
function abrir(guia) { vista = 'detalle'; elegida = guia; pidiendo = null; firma.panel = null; return actualizar(); }

// --- Eventos ---
document.addEventListener('click', intentar(async (ev) => {
  const b = ev.target.closest('button');
  if (!b) { const fila = ev.target.closest('#filas tr[data-guia]'); if (fila) await abrir(fila.dataset.guia); return; }
  const d = b.dataset;
  if (d.abrir) await abrir(d.abrir);
  else if (d.avanzar) { b.disabled = true; try { await api(`/envios/${d.avanzar}/avanzar`, 'POST'); } finally { b.disabled = false; } await refrescar(); }
  else if (d.pedir) { pidiendo = pidiendo === d.pedir ? null : d.pedir; await refrescar(); }
  else if (d.etiqueta) window.open('/etiqueta/' + d.etiqueta, '_blank');
  else if ('cerrar' in d) { pintarInicio(); await refrescar(); }
}));
$('#panel').addEventListener('submit', intentar(async (ev) => {
  ev.preventDefault();
  if (ev.target.id === 'alta') {
    const g = await api('/envios', 'POST', datosAlta());
    avisar(`Guía ${g.guia} generada`);
    return abrir(g.guia);
  }
  const accion = pidiendo;
  await api(`/envios/${elegida}/${accion}`, 'POST', Object.fromEntries(new FormData(ev.target)));
  avisar(ACCIONES[accion][3]);
  pidiendo = null;
  await refrescar();
}));
$('#panel').addEventListener('change', (ev) => { if (vista === 'nuevo' && ev.target.name !== 'servicio') cotizar(); });
$('#nuevo').onclick = () => { pintarFormulario(); actualizar(); };
$('#prueba').onclick = intentar(async () => { await api('/simulacion/prueba', 'POST', { cantidad: 5 }); avisar('5 envíos de prueba creados'); await refrescar(); });
$('#ciclo').onclick = intentar(async () => { const r = await api('/simulacion/ciclo', 'POST'); avisar(`${r.movidos} de ${r.activos} envíos se movieron`); await refrescar(); });
$('#borrar').onclick = intentar(async () => {
  const b = $('#borrar');
  if (!b.dataset.seguro) {
    b.dataset.seguro = '1'; b.textContent = 'Confirmar borrado';
    setTimeout(() => { delete b.dataset.seguro; b.textContent = 'Borrar todo'; }, 4000);
    return;
  }
  const r = await api('/envios', 'DELETE'); avisar(`${r.borrados} envíos borrados`); pintarInicio(); await refrescar();
});
$('#sim').onsubmit = (ev) => ev.preventDefault();
$('#sim').onchange = intentar(async () => { await api('/simulacion', 'PUT', { activa: $('#sim-activa').checked, intervalo_seg: +$('#sim-intervalo').value, prob_incidencia: +$('#sim-prob').value }); });
$('#buscar').oninput = actualizar;
$('#estado').onchange = actualizar;

$('#estado').innerHTML += Object.entries(ESTADOS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('');
await intentar(async () => { red = await api('/red'); pintarRed(); pintarInicio(); await refrescar(); })();
setInterval(() => refrescar().catch(() => avisar('Sin conexión con el servidor', true)), 2000);
