import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

process.env.DB_PATH = ':memory:';
const { crearServidorMcp } = await import('../src/mcp.js');
const [a, b] = InMemoryTransport.createLinkedPair();
await crearServidorMcp().connect(a);
const cliente = new Client({ name: 'test', version: '1' });
await cliente.connect(b);

const llamar = async (name, args = {}) => {
  const r = await cliente.callTool({ name, arguments: args });
  return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
};
const nueva = (de = 'cdmx', a = 'merida', servicio) => llamar('crear_guia', {
  remitente: { nombre: 'Ana', ciudad: de }, destinatario: { nombre: 'Luis', ciudad: a }, paquete: { peso_kg: 2 }, servicio,
});

test('guía de principio a fin, con el precio cotizado', async () => {
  const q = await llamar('cotizar_envio', { origen: 'CDMX', destino: 'Mérida', paquete: { peso_kg: 2 } });
  let g = await nueva();
  assert.match(g.guia, /^MCH\d{9}$/);
  assert.equal(g.precio, q.opciones.find((o) => o.servicio === 'estandar').precio);
  const ciudades = [g.ciudad_actual];
  while (g.siguiente) { g = await llamar('avanzar_envio', { guia: g.guia }); ciudades.push(g.ciudad_actual); }
  assert.equal(g.estado, 'entregada');
  assert.deepEqual([...new Set(ciudades)], q.ruta);
  assert.equal(g.eventos.length, g.progreso.total + 1);
  assert.match((await llamar('avanzar_envio', { guia: g.guia })).error, /ya terminó/);
});

test('cancelación solo antes de tránsito; después, devolución', async () => {
  const c = await nueva();
  assert.equal((await llamar('cancelar_envio', { guia: c.guia, motivo: 'prueba' })).estado, 'cancelada');
  const { guia } = await nueva();
  for (let i = 0; i < 3; i++) await llamar('avanzar_envio', { guia });
  assert.match((await llamar('cancelar_envio', { guia })).error, /devolución/);
  let d = await llamar('iniciar_devolucion', { guia });
  while (d.siguiente) d = await llamar('avanzar_envio', { guia });
  assert.equal(d.estado, 'devuelta');
  assert.equal(d.ciudad_actual, 'Ciudad de México');
});

test('la incidencia detiene el envío y al resolverla recupera su estado', async () => {
  const { guia } = await nueva();
  await llamar('avanzar_envio', { guia });
  await llamar('reportar_incidencia', { guia, motivo: 'Clima' });
  assert.match((await llamar('avanzar_envio', { guia })).error, /incidencia/);
  assert.equal((await llamar('resolver_incidencia', { guia })).estado, 'recolectada');
});

test('errores claros y misma ciudad', async () => {
  assert.match((await nueva('Atlantis')).error, /Sin cobertura/);
  assert.match((await nueva('Tijuana', 'Cancún', 'mismo_dia')).error, /no está disponible/);
  assert.equal((await nueva('Puebla', 'Puebla', 'mismo_dia')).estado, 'creada');
  assert.match((await llamar('rastrear_envio', { guia: 'MCH0' })).error, /No existe/);
});

test('la simulación termina todos los envíos', async () => {
  await llamar('generar_envios_prueba', { cantidad: 8 });
  for (let i = 0; i < 300 && (await llamar('estadisticas')).activos; i++) await llamar('ejecutar_ciclo');
  assert.equal((await llamar('estadisticas')).activos, 0);
});
