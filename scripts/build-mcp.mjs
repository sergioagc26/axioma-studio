// Empaqueta el servidor MCP (packages/mcp + engine + schema) en un solo archivo
// packages/mcp/dist/server.mjs. Así arranca en segundos en vez de compilar
// cientos de archivos .ts con tsx en cada inicio (lento en discos externos).
// Las dependencias de node_modules quedan por fuera (se cargan normal).
// Uso: node scripts/build-mcp.mjs   (bin/server.mjs usa el paquete solo si está al día)
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Solo se empaqueta nuestro código (rutas relativas y @axioma/*); el resto queda externo. */
const soloNuestroCodigo = {
  name: 'solo-axioma',
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (a) => {
      if (a.path.startsWith('@axioma/') || path.isAbsolute(a.path)) return undefined;
      return { path: a.path, external: true };
    });
  },
};

await build({
  entryPoints: [path.join(raiz, 'packages/mcp/src/server.ts')],
  outfile: path.join(raiz, 'packages/mcp/dist/server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  plugins: [soloNuestroCodigo],
  logLevel: 'warning',
});
console.error('[build-mcp] listo: packages/mcp/dist/server.mjs');
