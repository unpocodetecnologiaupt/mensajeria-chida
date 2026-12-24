# Mensajería Chida

Paquetería **simulada** para pruebas: panel web, API REST y servidor MCP sobre una misma base SQLite (`data/mensajeria.db`). Sin autenticación; por eso solo escucha en `127.0.0.1`.

Requiere Node 24 o superior.

```
npm install
npm start      # panel en http://127.0.0.1:4500, MCP en http://127.0.0.1:4500/mcp
npm test
```

Variables opcionales: `PORT`, `HOST`, `DB_PATH`, `URL_BASE` (base de las URL de etiqueta).

## Conectar el MCP

`.mcp.json` ya lo configura para Claude Code dentro de esta carpeta. Desde otra:

```
claude mcp add --transport http mensajeria-chida http://127.0.0.1:4500/mcp
```

Para clientes que solo usan stdio: `node <ruta>/src/stdio.js`. El movimiento automático necesita `npm start` encendido.

## Herramientas MCP

| Uso | Herramientas |
|---|---|
| Consulta | `listar_cobertura`, `cotizar_envio`, `rastrear_envio`, `listar_envios`, `obtener_etiqueta`, `estadisticas` |
| Operación | `crear_guia`, `programar_recoleccion`, `cancelar_envio`, `iniciar_devolucion`, `reportar_incidencia`, `resolver_incidencia` |
| Simulación | `avanzar_envio`, `ejecutar_ciclo`, `configurar_simulacion`, `generar_envios_prueba` |

## Estados

`creada → recolectada → en_transito (uno por ciudad) → en_centro_local → en_ruta → entregada`

- Se cancela solo en `creada` o `recolectada`; después se usa la devolución (`en_devolucion → devuelta`).
- `incidencia` detiene el envío hasta resolverla.
- Los eventos llevan la hora real, así que un envío de "3 días" puede entregarse en segundos.

## API REST

`/api/envios` (GET, POST, DELETE), `/api/envios/:guia` (GET), `/api/envios/:guia/{avanzar,cancelar,devolver,incidencia,resolver,recoleccion}` (POST), `/api/cotizar` (POST), `/api/estadisticas` (GET), `/api/simulacion` (GET, PUT), `/api/simulacion/{ciclo,prueba}` (POST). Etiqueta imprimible en `/etiqueta/:guia`.
