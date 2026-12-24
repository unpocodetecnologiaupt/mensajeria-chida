import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as s from './servicio.js';
import * as e from './esquemas.js';
import { cotizar, CIUDADES, SERVICIOS } from './red.js';

export const URL_BASE = process.env.URL_BASE ?? `http://127.0.0.1:${process.env.PORT ?? 4500}`;
const guia = z.string().describe('Número de guía, p. ej. MCH012345678');

export function crearServidorMcp() {
  const mcp = new McpServer({ name: 'mensajeria-chida', version: '1.0.0' }, {
    instructions: 'Paquetería SIMULADA para pruebas: ningún envío ni cobro es real. Flujo normal: cotizar_envio → crear_guia → programar_recoleccion → rastrear_envio. Los envíos se mueven con avanzar_envio, ejecutar_ciclo o la simulación automática.',
  });

  const tool = (nombre, description, inputSchema, fn, annotations = {}) =>
    mcp.registerTool(nombre, { description, inputSchema, annotations: { openWorldHint: false, ...annotations } }, async (args) => {
      try {
        return { content: [{ type: 'text', text: JSON.stringify(await fn(args), null, 2) }] };
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err.message }] };
      }
    });
  const lectura = { readOnlyHint: true };
  const escritura = { readOnlyHint: false, destructiveHint: false };
  const destructiva = { readOnlyHint: false, destructiveHint: true };

  tool('listar_cobertura', 'Lista las ciudades con cobertura y los servicios disponibles.', {},
    () => ({ ciudades: Object.keys(CIUDADES), servicios: Object.entries(SERVICIOS).map(([id, x]) => ({ id, nombre: x.nombre, km_maximos: x.kmMax ?? null })) }), lectura);
  tool('cotizar_envio', 'Cotiza precio en MXN y tiempo de entrega por servicio, sin crear nada.', e.cotizacion, cotizar, lectura);
  tool('crear_guia', 'Genera una guía de envío y devuelve su número, precio y URL de etiqueta.', e.nuevaGuia,
    (a) => { const r = s.crearGuia(a); return { ...r, etiqueta_url: `${URL_BASE}/etiqueta/${r.guia}` }; }, escritura);
  tool('rastrear_envio', 'Consulta estado, ubicación e historial de eventos de una guía.', { guia }, (a) => s.rastrear(a.guia), lectura);
  tool('listar_envios', 'Lista envíos, del más reciente al más antiguo, con filtros opcionales.', e.filtros, s.listar, lectura);
  tool('obtener_etiqueta', 'Devuelve la URL de la etiqueta imprimible con código de barras.', { guia },
    (a) => { const r = s.rastrear(a.guia); return { guia: r.guia, etiqueta_url: `${URL_BASE}/etiqueta/${r.guia}` }; }, lectura);
  tool('programar_recoleccion', 'Programa o reprograma la recolección de una guía aún no recolectada.',
    { guia, fecha: z.iso.date().describe('AAAA-MM-DD'), horario: z.string().optional().describe('p. ej. 09:00-13:00') }, (a) => s.programarRecoleccion(a.guia, a), escritura);
  tool('cancelar_envio', 'Cancela una guía. Solo es posible antes de que salga a tránsito.', { guia, motivo: z.string().optional() }, (a) => s.cancelar(a.guia, a.motivo), destructiva);
  tool('iniciar_devolucion', 'Regresa al remitente un envío que ya salió a tránsito.', { guia, motivo: z.string().optional() }, (a) => s.devolver(a.guia, a.motivo), destructiva);
  tool('reportar_incidencia', 'Abre una incidencia; detiene el envío hasta resolverla.', { guia, motivo: z.string() }, (a) => s.reportarIncidencia(a.guia, a.motivo), escritura);
  tool('resolver_incidencia', 'Cierra la incidencia y el envío retoma su estado previo.', { guia, nota: z.string().optional() }, (a) => s.resolverIncidencia(a.guia, a.nota), escritura);
  tool('estadisticas', 'Totales de envíos por estado y ventas.', {}, s.estadisticas, lectura);

  tool('avanzar_envio', 'SIMULACIÓN: mueve un envío a su siguiente paso.', { guia }, (a) => s.avanzar(a.guia), escritura);
  tool('ejecutar_ciclo', 'SIMULACIÓN: ejecuta un ciclo que mueve al azar los envíos activos.', {}, s.ciclo, escritura);
  tool('configurar_simulacion', 'SIMULACIÓN: consulta o cambia el movimiento automático. Requiere el servidor web encendido.', e.configuracion, s.guardarConfig, escritura);
  tool('generar_envios_prueba', 'SIMULACIÓN: crea guías con datos aleatorios.', { cantidad: z.number().int().min(1).max(50).default(5) }, (a) => s.generarPrueba(a.cantidad), escritura);
  return mcp;
}
