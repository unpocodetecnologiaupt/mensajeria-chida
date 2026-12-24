// Red logística ficticia: ciudades, tramos y tarifas.
export const CIUDADES = {
  'Tijuana': [32.51, -117.04], 'Hermosillo': [29.07, -110.96], 'Chihuahua': [28.63, -106.07],
  'Monterrey': [25.69, -100.32], 'Culiacán': [24.81, -107.39], 'Guadalajara': [20.67, -103.35],
  'León': [21.12, -101.68], 'Querétaro': [20.59, -100.39], 'Ciudad de México': [19.43, -99.13], 'Toluca': [19.29, -99.66],
  'Puebla': [19.04, -98.2], 'Veracruz': [19.17, -96.13], 'Oaxaca': [17.07, -96.72],
  'Villahermosa': [17.99, -92.93], 'Mérida': [20.97, -89.62], 'Cancún': [21.16, -86.85],
};

export const TRAMOS = [
  ['Tijuana', 'Hermosillo'], ['Hermosillo', 'Culiacán'], ['Hermosillo', 'Chihuahua'],
  ['Culiacán', 'Guadalajara'], ['Chihuahua', 'Monterrey'], ['Monterrey', 'Querétaro'],
  ['Guadalajara', 'León'], ['León', 'Querétaro'], ['Querétaro', 'Ciudad de México'], ['Querétaro', 'Toluca'], ['Toluca', 'Ciudad de México'],
  ['Ciudad de México', 'Puebla'], ['Puebla', 'Veracruz'], ['Puebla', 'Oaxaca'],
  ['Veracruz', 'Villahermosa'], ['Oaxaca', 'Villahermosa'], ['Villahermosa', 'Mérida'], ['Mérida', 'Cancún'],
];

export const SERVICIOS = {
  estandar: { nombre: 'Estándar', base: 89, porKg: 12, porKm: 0.06, kmPorDia: 500, diasExtra: 1 },
  express: { nombre: 'Express', base: 169, porKg: 19, porKm: 0.11, kmPorDia: 1500, diasExtra: 0 },
  mismo_dia: { nombre: 'Mismo día', base: 129, porKg: 15, porKm: 0.2, kmMax: 200 },
};

export class ErrorNegocio extends Error {}

const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const ALIAS = { cdmx: 'Ciudad de México', mexico: 'Ciudad de México', df: 'Ciudad de México', gdl: 'Guadalajara', mty: 'Monterrey',
  'toluca edo mex': 'Toluca', 'toluca, edo mex': 'Toluca', 'toluca, edo. mex.': 'Toluca', 'toluca estado de mexico': 'Toluca', 'toluca, estado de mexico': 'Toluca', 'toluca de lerdo': 'Toluca' };

export function buscarCiudad(texto) {
  const n = normalizar(texto);
  const ciudad = ALIAS[n] ?? Object.keys(CIUDADES).find((c) => normalizar(c) === n);
  if (!ciudad) throw new ErrorNegocio(`Sin cobertura en "${texto ?? ''}". Ciudades disponibles: ${Object.keys(CIUDADES).join(', ')}`);
  return ciudad;
}

function kmEntre(a, b) {
  const r = Math.PI / 180;
  const [la1, lo1] = CIUDADES[a], [la2, lo2] = CIUDADES[b];
  const h = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h)) * 1.2; // 1.2: aproximación de carretera
}

// Camino más corto (Dijkstra).
export function calcularRuta(origen, destino) {
  const dist = { [origen]: 0 }, previo = {}, pendientes = new Set(Object.keys(CIUDADES));
  while (pendientes.size) {
    const actual = [...pendientes].reduce((m, c) => ((dist[c] ?? Infinity) < (dist[m] ?? Infinity) ? c : m));
    if (actual === destino) break;
    pendientes.delete(actual);
    for (const [a, b] of TRAMOS) {
      const vecino = a === actual ? b : b === actual ? a : null;
      if (!vecino) continue;
      const d = dist[actual] + kmEntre(actual, vecino);
      if (d < (dist[vecino] ?? Infinity)) { dist[vecino] = d; previo[vecino] = actual; }
    }
  }
  const ciudades = [destino];
  while (ciudades[0] !== origen) ciudades.unshift(previo[ciudades[0]]);
  return { ciudades, km: Math.round(dist[destino]) };
}

export function cotizar({ origen, destino, paquete }) {
  const o = buscarCiudad(origen), d = buscarCiudad(destino);
  const { ciudades, km } = calcularRuta(o, d);
  const { peso_kg, largo_cm = 0, ancho_cm = 0, alto_cm = 0 } = paquete;
  const volumetrico = (largo_cm * ancho_cm * alto_cm) / 5000;
  const peso_cobrable_kg = Math.max(1, Math.ceil(Math.max(peso_kg, volumetrico)));
  const opciones = Object.entries(SERVICIOS)
    .filter(([, s]) => !s.kmMax || km <= s.kmMax)
    .map(([servicio, s]) => {
      const dias = s.kmMax ? 0 : Math.max(1, Math.ceil(km / s.kmPorDia)) + s.diasExtra;
      return {
        servicio, nombre: s.nombre, moneda: 'MXN', dias_estimados: dias,
        precio: Math.round((s.base + s.porKg * peso_cobrable_kg + s.porKm * km) * 100) / 100,
        entrega_estimada: new Date(Date.now() + dias * 86400e3).toISOString(),
      };
    });
  return { origen: o, destino: d, distancia_km: km, ruta: ciudades, peso_cobrable_kg, opciones };
}
