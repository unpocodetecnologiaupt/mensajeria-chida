import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('MCP por HTTP y por stdio comparten la misma base', { timeout: 20000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mensajeria-'));
  const env = { ...process.env, PORT: '4599', DB_PATH: join(dir, 'p.db') };
  const servidor = spawn(process.execPath, ['src/server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await once(servidor.stdout, 'data');
    const http = new Client({ name: 'http', version: '1' });
    await http.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:4599/mcp')));
    assert.equal((await http.listTools()).tools.length, 16);
    const r = await http.callTool({ name: 'generar_envios_prueba', arguments: { cantidad: 6 } });
    const [{ guia }] = JSON.parse(r.content[0].text);
    await http.close();

    const stdio = new Client({ name: 'stdio', version: '1' });
    await stdio.connect(new StdioClientTransport({ command: process.execPath, args: ['src/stdio.js'], env }));
    const x = await stdio.callTool({ name: 'rastrear_envio', arguments: { guia } });
    assert.equal(JSON.parse(x.content[0].text).guia, guia);
    await stdio.close();

    const etiqueta = await fetch(`http://127.0.0.1:4599/etiqueta/${guia}`);
    assert.match(await etiqueta.text(), /<svg/);
  } finally {
    servidor.kill();
    await once(servidor, 'exit');
    rmSync(dir, { recursive: true, force: true });
  }
});
