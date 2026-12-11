// Empaqueta el servidor MCP (packages/mcp + engine + schema) en un solo archivo
// packages/mcp/dist/server.mjs, para que Claude lo conecte rápido:
// - Nuestro código y el SDK de MCP van DENTRO del archivo (una sola lectura
//   de disco en vez de cientos; en discos externos cada lectura puede tardar).
// - Lo pesado (Remotion, esbuild, acorn) queda fuera y se carga solo la primera
//   vez que se usa (al exportar, transcribir...), no al arrancar.
// - El resto de node_modules queda externo (ya se cargaba con import() diferido).
// Uso: node scripts/build-mcp.mjs   (bin/server.mjs lo llama solo si hace falta)
import { build } from 'esbuild';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(path.join(raiz, 'packages', 'engine', 'package.json'));

const DENTRO = [/^@axioma\//, /^@modelcontextprotocol\/sdk(\/|$)/];
// zod se empaqueta aparte (dist/zod/): mezclado con el resto sus módulos se
// inicializan en mal orden. Así siguen siendo pocos archivos y una sola copia.
const ZOD = { zod: 'index', 'zod/v3': 'v3', 'zod/v4': 'v4', 'zod/v4-mini': 'v4-mini' };
const DIFERIDO = [/^@remotion\//, /^remotion(\/|$)/, /^esbuild$/, /^acorn$/];
const enNodeModules = (f) => f.split(path.sep).includes('node_modules');

const empaque = {
  name: 'empaque-axioma',
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (a) => {
      if (path.isAbsolute(a.path) || a.path.startsWith('node:')) return undefined;
      if (ZOD[a.path]) return { path: `./zod/${ZOD[a.path]}.mjs`, external: true };
      if (/^zod(\/|$)/.test(a.path)) return { path: a.path, external: true };
      // Dependencias de algo que ya va dentro: también van dentro.
      if (enNodeModules(a.importer)) return undefined;
      if (DENTRO.some((r) => r.test(a.path))) return undefined;
      if (DIFERIDO.some((r) => r.test(a.path))) return { path: a.path, namespace: 'diferido' };
      return { path: a.path, external: true };
    });
    // Módulo de reemplazo: mismas funciones, pero el paquete real se carga al primer uso.
    b.onLoad({ filter: /.*/, namespace: 'diferido' }, (a) => {
      const real = req(a.path);
      const nombres = Object.keys(real).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k) && k !== 'default');
      const lineas = [
        `import { createRequire as __cr } from 'node:module';`,
        `let __m; const __c = () => (__m ??= __cr(import.meta.url)(${JSON.stringify(a.path)}));`,
        // Solo funciones y clases: es lo único que usa el motor de estos paquetes.
        ...nombres.filter((k) => typeof real[k] === 'function').map((k) =>
          `export function ${k}(...a) { const f = __c().${k}; return new.target ? new f(...a) : f.apply(this, a); }`),
      ];
      return { contents: lineas.join('\n'), loader: 'js', resolveDir: raiz };
    });
  },
};

const dist = path.join(raiz, 'packages/mcp/dist');
// Todo se arma aparte y se cambia de nombre al final: nadie lee nunca un archivo a medias.
const zodTemporal = path.join(dist, `zod.${process.pid}.tmp`);
await build({
  entryPoints: Object.fromEntries(Object.entries(ZOD).map(([paquete, nombre]) => [nombre, fileURLToPath(import.meta.resolve(paquete))])),
  outdir: zodTemporal,
  outExtension: { '.js': '.mjs' },
  chunkNames: 'parte-[hash]',
  bundle: true,
  splitting: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  logLevel: 'warning',
});

const salida = path.join(raiz, 'packages/mcp/dist/server.mjs');
const temporal = `${salida}.${process.pid}.tmp`;
await build({
  entryPoints: [path.join(raiz, 'packages/mcp/src/server.ts')],
  outfile: temporal,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  plugins: [empaque],
  // Los paquetes CommonJS que van dentro necesitan require().
  banner: { js: `import { createRequire as __axiomaCR } from 'node:module'; const require = __axiomaCR(import.meta.url);` },
  logLevel: 'warning',
});
// Los nombres de las partes de zod llevan su contenido en el nombre: copiarlas encima es seguro.
await mkdir(path.join(dist, 'zod'), { recursive: true });
for (const f of await readdir(zodTemporal)) await rename(path.join(zodTemporal, f), path.join(dist, 'zod', f));
await rm(zodTemporal, { recursive: true, force: true });
await rename(temporal, salida);
console.error('[build-mcp] listo: packages/mcp/dist/server.mjs');
