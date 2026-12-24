// MCP por stdio, para clientes que no soportan HTTP. Comparte la misma base SQLite.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { crearServidorMcp } from './mcp.js';

await crearServidorMcp().connect(new StdioServerTransport());
