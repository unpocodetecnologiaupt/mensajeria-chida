import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErrorNegocio, calcularRuta, cotizar, CIUDADES } from './red.js';

const RUTA_DB = process.env.DB_PATH ?? fileURLToPath(new URL('../data/mensajeria.db', import.meta.url));
if (RUTA_DB !== ':memory:') mkdirSync(dirname(RUTA_DB), { recursive: true });

const db = new DatabaseSync(RUTA_DB);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS envios (
    id INTEGER PRIMARY KEY,
    guia TEXT NOT NULL UNIQUE,
    referencia TEXT,
    estado TEXT NOT NULL,
    estado_previo TEXT,              -- estado al que vuelve tras una incidencia
    ciudad_actual TEXT NOT NULL,
    origen TEXT NOT NULL,
    destino TEXT NOT NULL,
    remitente TEXT NOT NULL,         -- JSON
    destinatario TEXT NOT NULL,      -- JSON
    paquete TEXT NOT NULL,           -- JSON
    servicio TEXT NOT NULL,
    precio REAL NOT NULL,
    plan TEXT NOT NULL,              -- JSON: pasos que recorrerá el envío
    paso INTEGER NOT NULL DEFAULT 0,
    recoleccion TEXT,                -- JSON
    entrega_estimada TEXT NOT NULL,
    creado_en TEXT NOT NULL,
    actualizado_en TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY,
    envio_id INTEGER NOT NULL REFERENCES envios(id) ON DELETE CASCADE,
    estado TEXT NOT NULL,
    ciudad TEXT NOT NULL,
    descripcion TEXT NOT NULL,
    fecha TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS eventos_envio ON eventos(envio_id);
  CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
`);

const FINALES = ['entregada', 'cancelada', 'devuelta'];
const ahora = () => new Date().toISOString();

function transaccion(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

function fila(guia) {
  const f = db.prepare('SELECT * FROM envios WHERE guia = ?').get(String(guia).trim().toUpperCase());
  if (!f) throw new ErrorNegocio(`No existe la guía ${guia}`);
  return f;
}

function presentar(f) {
  const plan = JSON.parse(f.plan);
  return {
    guia: f.guia, referencia: f.referencia, estado: f.estado, ciudad_actual: f.ciudad_actual,
    origen: f.origen, destino: f.destino,
    remitente: JSON.parse(f.remitente), destinatario: JSON.parse(f.destinatario), paquete: JSON.parse(f.paquete),
    servicio: f.servicio, precio: f.precio, moneda: 'MXN',
    recoleccion: f.recoleccion && JSON.parse(f.recoleccion),
    progreso: { paso: f.paso, total: plan.length - 1 },
    siguiente: FINALES.includes(f.estado) ? null : (plan[f.paso + 1] ?? null),
    entrega_estimada: f.entrega_estimada, creado_en: f.creado_en, actualizado_en: f.actualizado_en,
  };
}

// Cambia columnas del envío y registra el evento correspondiente.
function mover(f, { estado, ciudad = f.ciudad_actual, descripcion, paso = f.paso, plan = f.plan, previo = null }) {
  const t = ahora();
  db.prepare('UPDATE envios SET estado=?, ciudad_actual=?, paso=?, plan=?, estado_previo=?, actualizado_en=? WHERE id=?')
    .run(estado, ciudad, paso, plan, previo, t, f.id);
  db.prepare('INSERT INTO eventos (envio_id, estado, ciudad, descripcion, fecha) VALUES (?,?,?,?,?)')
    .run(f.id, estado, ciudad, descripcion, t);
}

function crearPlan(ruta) {
  const origen = ruta[0], destino = ruta.at(-1);
  const pasos = [
    { estado: 'creada', ciudad: origen, descripcion: 'Guía generada, en espera de recolección' },
    { estado: 'recolectada', ciudad: origen, descripcion: 'Paquete recolectado' },
  ];
  if (ruta.length > 1) pasos.push({ estado: 'en_transito', ciudad: origen, descripcion: `Salió de ${origen} con destino a ${destino}` });
  for (const c of ruta.slice(1, -1)) pasos.push({ estado: 'en_transito', ciudad: c, descripcion: `Escaneado en centro de distribución ${c}` });
  pasos.push(
    { estado: 'en_centro_local', ciudad: destino, descripcion: `Llegó al centro local de ${destino}` },
    { estado: 'en_ruta', ciudad: destino, descripcion: 'En ruta de entrega con el repartidor' },
    { estado: 'entregada', ciudad: destino, descripcion: 'Paquete entregado' },
  );
  return pasos;
}

export function crearGuia({ remitente, destinatario, paquete, servicio = 'estandar', referencia }) {
  const c = cotizar({ origen: remitente.ciudad, destino: destinatario.ciudad, paquete });
  const opcion = c.opciones.find((o) => o.servicio === servicio);
  if (!opcion) throw new ErrorNegocio(`El servicio ${servicio} no está disponible de ${c.origen} a ${c.destino} (${c.distancia_km} km). Opciones: ${c.opciones.map((o) => o.servicio).join(', ')}`);
  const plan = crearPlan(c.ruta), t = ahora();
  return transaccion(() => {
    let guia;
    do guia = 'MCH' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    while (db.prepare('SELECT 1 FROM envios WHERE guia = ?').get(guia));
    const { lastInsertRowid } = db.prepare(`INSERT INTO envios
      (guia, referencia, estado, ciudad_actual, origen, destino, remitente, destinatario, paquete, servicio, precio, plan, entrega_estimada, creado_en, actualizado_en)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      guia, referencia || null, 'creada', c.origen, c.origen, c.destino,
      JSON.stringify({ ...remitente, ciudad: c.origen }), JSON.stringify({ ...destinatario, ciudad: c.destino }),
      JSON.stringify(paquete), servicio, opcion.precio, JSON.stringify(plan), opcion.entrega_estimada, t, t);
    db.prepare('INSERT INTO eventos (envio_id, estado, ciudad, descripcion, fecha) VALUES (?,?,?,?,?)')
      .run(lastInsertRowid, 'creada', c.origen, plan[0].descripcion, t);
    return rastrear(guia);
  });
}

export function rastrear(guia) {
  const f = fila(guia);
  const eventos = db.prepare('SELECT estado, ciudad, descripcion, fecha FROM eventos WHERE envio_id = ? ORDER BY id DESC').all(f.id);
  return { ...presentar(f), eventos };
}

export function listar({ estado, buscar, limite = 100 } = {}) {
  const cond = [], args = [];
  if (estado) { cond.push('estado = ?'); args.push(estado); }
  if (buscar) {
    cond.push("instr(lower(guia||' '||ifnull(referencia,'')||' '||origen||' '||destino||' '||remitente||' '||destinatario), lower(?)) > 0");
    args.push(buscar);
  }
  return db.prepare(`SELECT * FROM envios ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`)
    .all(...args, limite).map(presentar);
}

export function avanzar(guia) {
  return transaccion(() => {
    const f = fila(guia);
    if (FINALES.includes(f.estado)) throw new ErrorNegocio(`La guía ${f.guia} ya terminó (${f.estado})`);
    if (f.estado === 'incidencia') throw new ErrorNegocio(`La guía ${f.guia} tiene una incidencia abierta; resuélvela primero`);
    const paso = f.paso + 1;
    mover(f, { ...JSON.parse(f.plan)[paso], paso });
    return rastrear(f.guia);
  });
}

export function cancelar(guia, motivo) {
  return transaccion(() => {
    const f = fila(guia);
    if (!['creada', 'recolectada'].includes(f.estado)) {
      throw new ErrorNegocio(`No se puede cancelar ${f.guia} en estado ${f.estado}: solo antes de salir a tránsito.${FINALES.includes(f.estado) || f.estado === 'en_devolucion' ? '' : ' Puedes iniciar una devolución.'}`);
    }
    mover(f, { estado: 'cancelada', descripcion: `Envío cancelado${motivo ? `: ${motivo}` : ''}` });
    return rastrear(f.guia);
  });
}

export function devolver(guia, motivo) {
  return transaccion(() => {
    const f = fila(guia);
    const base = f.estado === 'incidencia' ? f.estado_previo : f.estado;
    if (!['en_transito', 'en_centro_local', 'en_ruta'].includes(base)) {
      throw new ErrorNegocio(`No se puede devolver ${f.guia} en estado ${f.estado}${['creada', 'recolectada'].includes(base) ? ': todavía se puede cancelar' : ''}`);
    }
    const regreso = calcularRuta(f.ciudad_actual, f.origen).ciudades;
    const plan = [
      { estado: 'en_devolucion', ciudad: f.ciudad_actual, descripcion: `Devolución al remitente iniciada${motivo ? `: ${motivo}` : ''}` },
      ...regreso.slice(1).map((c) => ({ estado: 'en_devolucion', ciudad: c, descripcion: `En devolución, escaneado en ${c}` })),
      { estado: 'devuelta', ciudad: f.origen, descripcion: 'Paquete devuelto al remitente' },
    ];
    mover(f, { ...plan[0], paso: 0, plan: JSON.stringify(plan) });
    return rastrear(f.guia);
  });
}

export function reportarIncidencia(guia, motivo) {
  return transaccion(() => {
    const f = fila(guia);
    if (FINALES.includes(f.estado) || f.estado === 'incidencia') throw new ErrorNegocio(`No se puede reportar una incidencia en estado ${f.estado}`);
    mover(f, { estado: 'incidencia', descripcion: `Incidencia: ${motivo || 'sin detalle'}`, previo: f.estado });
    return rastrear(f.guia);
  });
}

export function resolverIncidencia(guia, nota) {
  return transaccion(() => {
    const f = fila(guia);
    if (f.estado !== 'incidencia') throw new ErrorNegocio(`La guía ${f.guia} no tiene incidencia abierta`);
    mover(f, { estado: f.estado_previo, descripcion: `Incidencia resuelta${nota ? `: ${nota}` : ''}` });
    return rastrear(f.guia);
  });
}

export function programarRecoleccion(guia, { fecha, horario }) {
  return transaccion(() => {
    const f = fila(guia);
    if (f.estado !== 'creada') throw new ErrorNegocio(`Solo se programa recolección en estado creada; ${f.guia} está ${f.estado}`);
    db.prepare('UPDATE envios SET recoleccion = ? WHERE id = ?').run(JSON.stringify({ fecha, horario }), f.id);
    mover(f, { estado: 'creada', descripcion: `Recolección programada para ${fecha}${horario ? `, ${horario}` : ''}` });
    return rastrear(f.guia);
  });
}

export function estadisticas() {
  const por_estado = Object.fromEntries(db.prepare('SELECT estado, count(*) n FROM envios GROUP BY estado').all().map((r) => [r.estado, r.n]));
  const total = Object.values(por_estado).reduce((a, b) => a + b, 0);
  const activos = total - FINALES.reduce((a, e) => a + (por_estado[e] ?? 0), 0);
  const { ventas } = db.prepare("SELECT round(ifnull(sum(precio),0),2) ventas FROM envios WHERE estado <> 'cancelada'").get();
  return { total, activos, por_estado, ventas_mxn: ventas };
}

// --- Simulación ---
export function leerConfig() {
  const c = Object.fromEntries(db.prepare('SELECT * FROM config').all().map((r) => [r.clave, JSON.parse(r.valor)]));
  return { activa: false, intervalo_seg: 5, prob_incidencia: 0.03, ...c };
}

export function guardarConfig(cambios) {
  for (const [k, v] of Object.entries(cambios)) {
    if (v !== undefined) db.prepare('INSERT INTO config VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor').run(k, JSON.stringify(v));
  }
  return leerConfig();
}

const elegir = (a) => a[Math.floor(Math.random() * a.length)];
const PROBLEMAS = ['Dirección incompleta', 'Destinatario ausente', 'Retraso por clima', 'Unidad con falla mecánica', 'Empaque dañado'];

// Un ciclo: cada envío activo tiene 60 % de probabilidad de moverse.
export function ciclo() {
  const { prob_incidencia } = leerConfig();
  const activos = db.prepare(`SELECT guia, estado FROM envios WHERE estado NOT IN ('entregada','cancelada','devuelta')`).all();
  let movidos = 0;
  for (const { guia, estado } of activos) {
    if (Math.random() > 0.6) continue;
    if (estado === 'incidencia') resolverIncidencia(guia, 'atendida por operaciones');
    else if (estado !== 'creada' && Math.random() < prob_incidencia) reportarIncidencia(guia, elegir(PROBLEMAS));
    else avanzar(guia);
    movidos++;
  }
  return { activos: activos.length, movidos };
}

export function generarPrueba(cantidad = 5) {
  const nombres = ['Ana Torres', 'Luis Medina', 'Sofía Rangel', 'Diego Cruz', 'Valeria Ponce', 'Iván Salas', 'Refaccionaria El Tornillo', 'Café Altura', 'Librería Nube'];
  const calles = ['Av. Juárez 120', 'Calle Hidalgo 45', 'Blvd. del Sol 890', 'Priv. Los Pinos 7', 'Av. Reforma 301'];
  const cosas = ['Ropa', 'Libros', 'Refacciones', 'Café en grano', 'Electrónicos', 'Artesanías'];
  const persona = (ciudad) => ({ nombre: elegir(nombres), ciudad, direccion: elegir(calles), telefono: '55' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') });
  return Array.from({ length: cantidad }, () => {
    const origen = elegir(Object.keys(CIUDADES));
    const destino = elegir(Object.keys(CIUDADES).filter((c) => c !== origen));
    return crearGuia({
      remitente: persona(origen), destinatario: persona(destino),
      paquete: { peso_kg: Math.ceil(Math.random() * 12), largo_cm: 30, ancho_cm: 20, alto_cm: 15, contenido: elegir(cosas) },
      servicio: elegir(['estandar', 'express']), referencia: 'PRUEBA-' + Math.floor(Math.random() * 9000 + 1000),
    });
  });
}

export function borrarTodo() {
  const { changes } = db.prepare('DELETE FROM envios').run();
  return { borrados: Number(changes) };
}
