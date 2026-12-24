import express from 'express';
import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { crearServidorMcp } from './mcp.js';
import { etiquetaHtml } from './etiqueta.js';
import { ErrorNegocio, cotizar, CIUDADES, TRAMOS, SERVICIOS } from './red.js';
import * as e from './esquemas.js';
import * as s from './servicio.js';

const PORT = Number(process.env.PORT ?? 4500);
const HOST = process.env.HOST ?? '127.0.0.1';
const app = express();
app.use(express.json());
app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

const leer = (esquema, datos) => z.object(esquema).parse(datos ?? {});

// --- API REST ---
const api = express.Router();
api.get('/red', (_q, r) => r.json({ ciudades: CIUDADES, tramos: TRAMOS, servicios: SERVICIOS }));
api.get('/estadisticas', (_q, r) => r.json(s.estadisticas()));
api.post('/cotizar', (q, r) => r.json(cotizar(leer(e.cotizacion, q.body))));
api.get('/envios', (q, r) => r.json(s.listar(leer(e.filtros, q.query))));
api.post('/envios', (q, r) => r.status(201).json(s.crearGuia(leer(e.nuevaGuia, q.body))));
api.get('/envios/:guia', (q, r) => r.json(s.rastrear(q.params.guia)));
const accion = (ruta, fn) => api.post(`/envios/:guia/${ruta}`, (q, r) => r.json(fn(q.params.guia, q.body ?? {})));
accion('avanzar', (g) => s.avanzar(g));
accion('cancelar', (g, b) => s.cancelar(g, b.motivo));
accion('devolver', (g, b) => s.devolver(g, b.motivo));
accion('incidencia', (g, b) => s.reportarIncidencia(g, b.motivo));
accion('resolver', (g, b) => s.resolverIncidencia(g, b.nota));
accion('recoleccion', (g, b) => s.programarRecoleccion(g, leer({ fecha: z.iso.date(), horario: z.string().optional() }, b)));
api.get('/simulacion', (_q, r) => r.json(s.leerConfig()));
api.put('/simulacion', (q, r) => r.json(s.guardarConfig(leer(e.configuracion, q.body))));
api.post('/simulacion/ciclo', (_q, r) => r.json(s.ciclo()));
api.post('/simulacion/prueba', (q, r) => r.status(201).json(s.generarPrueba(leer({ cantidad: z.number().int().min(1).max(50).default(5) }, q.body).cantidad)));
api.delete('/envios', (_q, r) => r.json(s.borrarTodo()));
app.use('/api', api);
app.get('/etiqueta/:guia', (q, r) => r.send(etiquetaHtml(s.rastrear(q.params.guia))));

// --- MCP (Streamable HTTP sin sesión) ---
// Las respuestas de /mcp van siempre en "chunked" (write + end, sin Content-Length): con Avast activo,
// las que llevan Content-Length llegan al cliente con cabeceras corruptas. El adaptador de Node del SDK
// añade Content-Length por su cuenta, por eso se usa el transporte web estándar.
const responderMcp = (r, estado, cabeceras, cuerpo) => {
  r.writeHead(estado, cabeceras);
  if (cuerpo.length) r.write(cuerpo);
  r.end();
};
app.post('/mcp', async (q, r) => {
  const mcp = crearServidorMcp();
  const transporte = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await mcp.connect(transporte);
    const peticion = new Request(`http://${q.headers.host}/mcp`, { method: 'POST', headers: q.headers });
    const respuesta = await transporte.handleRequest(peticion, { parsedBody: q.body });
    responderMcp(r, respuesta.status, Object.fromEntries(respuesta.headers), Buffer.from(await respuesta.arrayBuffer()));
  } finally {
    await mcp.close();
  }
});
app.all('/mcp', (_q, r) => responderMcp(r, 405, { Allow: 'POST', 'content-type': 'application/json' }, '{"error":"Este MCP solo acepta POST"}'));

app.use((err, _q, r, _n) => {
  if (err instanceof z.ZodError) return r.status(400).json({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
  if (err instanceof ErrorNegocio) return r.status(err.message.startsWith('No existe') ? 404 : 409).json({ error: err.message });
  if (err.status) return r.status(err.status).json({ error: err.message });
  console.error(err);
  r.status(500).json({ error: 'Error interno' });
});

// La configuración se relee en cada vuelta, así los cambios hechos por MCP aplican al momento.
let ultimo = Date.now();
setInterval(() => {
  try {
    const c = s.leerConfig();
    if (!c.activa || Date.now() - ultimo < c.intervalo_seg * 1000) return;
    ultimo = Date.now();
    s.ciclo();
  } catch (err) { console.error('Simulación:', err.message); }
}, 500).unref();

app.listen(PORT, HOST, (err) => {
  if (err) { console.error(`No se pudo abrir el puerto ${PORT}: ${err.message}`); process.exit(1); }
  console.log(`Panel: http://${HOST}:${PORT}\nMCP:   http://${HOST}:${PORT}/mcp`);
});
