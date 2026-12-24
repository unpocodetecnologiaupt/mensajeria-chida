import { z } from 'zod';

const persona = (quien) => z.object({
  nombre: z.string().trim().min(1).describe(`Nombre del ${quien}`),
  ciudad: z.string().trim().min(1).describe('Ciudad con cobertura (ver listar_cobertura)'),
  direccion: z.string().optional().describe('Calle, número, colonia y CP'),
  telefono: z.string().optional(),
});
export const paquete = z.object({
  peso_kg: z.number().positive(),
  largo_cm: z.number().nonnegative().optional(),
  ancho_cm: z.number().nonnegative().optional(),
  alto_cm: z.number().nonnegative().optional(),
  contenido: z.string().optional().describe('Descripción del contenido'),
});
export const cotizacion = { origen: z.string(), destino: z.string(), paquete };
export const nuevaGuia = {
  remitente: persona('remitente'),
  destinatario: persona('destinatario'),
  paquete,
  servicio: z.enum(['estandar', 'express', 'mismo_dia']).default('estandar').describe('mismo_dia solo aplica a rutas de hasta 200 km'),
  referencia: z.string().optional().describe('Referencia externa, p. ej. número de pedido'),
};
export const configuracion = {
  activa: z.boolean().optional().describe('Encender o apagar el movimiento automático'),
  intervalo_seg: z.number().int().min(1).max(3600).optional().describe('Segundos entre cada ciclo'),
  prob_incidencia: z.number().min(0).max(1).optional().describe('Probabilidad de incidencia por movimiento, de 0 a 1'),
};
export const ESTADOS = ['creada', 'recolectada', 'en_transito', 'en_centro_local', 'en_ruta', 'entregada', 'incidencia', 'en_devolucion', 'devuelta', 'cancelada'];
export const filtros = {
  estado: z.enum(ESTADOS).optional(),
  buscar: z.string().optional().describe('Texto en guía, nombres, ciudades o referencia'),
  limite: z.coerce.number().int().min(1).max(500).default(100),
};
