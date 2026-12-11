// Punto de entrada del servidor MCP (stdio). Se usa desde el plugin de Claude Code.
// stdout está reservado para el protocolo MCP: cualquier log va a stderr.
for (const k of ['log', 'info', 'warn', 'debug']) console[k] = (...a) => console.error(...a);

// Arranque rápido: se usa el servidor empaquetado (dist/server.mjs). Si falta o hay
// código más nuevo (por ejemplo tras «Actualizar»), se vuelve a empaquetar (~1 s).
// Si algo falla, se usa el camino de siempre: compilar los .ts con tsx (más lento).
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..', '..');
const paquete = path.resolve(aqui, '..', 'dist', 'server.mjs');

function ultimoCambio(dir) {
  let max = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) max = Math.max(max, ultimoCambio(p));
    else if (e.name.endsWith('.ts')) max = Math.max(max, statSync(p).mtimeMs);
  }
  return max;
}

let main;
try {
  if (process.env.AXIOMA_SIN_PAQUETE) throw new Error('desactivado');
  const fuentes = ['mcp', 'engine', 'schema'].map((p) => path.join(raiz, 'packages', p, 'src'));
  const alDia = existsSync(paquete) && statSync(paquete).mtimeMs >= Math.max(...fuentes.map(ultimoCambio));
  if (!alDia) await import(pathToFileURL(path.join(raiz, 'scripts', 'build-mcp.mjs')).href);
  ({ main } = await import(pathToFileURL(paquete).href));
} catch (e) {
  console.error(`[Axioma Studio] sin servidor empaquetado (${e?.message ?? e}); uso tsx`);
  const { register } = await import('tsx/esm/api');
  register();
  ({ main } = await import('../src/server.ts'));
}
await main();
