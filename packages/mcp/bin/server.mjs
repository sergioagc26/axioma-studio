// Punto de entrada del servidor MCP (stdio). Se usa desde el plugin de Claude Code.
// stdout está reservado para el protocolo MCP: cualquier log va a stderr.
for (const k of ['log', 'info', 'warn', 'debug']) console[k] = (...a) => console.error(...a);

// Arranque rápido: se usa el servidor empaquetado (dist/server.mjs), que se arma al
// instalar y al actualizar. Si el código cambió después, se usa igual y se rearma en
// segundo plano. Si no hay paquete o falla, se compila con tsx (más lento).
import { spawn } from 'node:child_process';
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
  const alDia = () => statSync(paquete).mtimeMs >= Math.max(...fuentes.map(ultimoCambio));
  // AXIOMA_PAQUETE_AL_DIA=1 (lo usan las pruebas): si el código cambió, se rearma antes de arrancar.
  if (!existsSync(paquete) || (process.env.AXIOMA_PAQUETE_AL_DIA && !alDia())) {
    // Primera vez (instalación nueva sin paquete): se arma ahora.
    await import(pathToFileURL(path.join(raiz, 'scripts', 'build-mcp.mjs')).href);
  }
  ({ main } = await import(pathToFileURL(paquete).href));
  // Si el código cambió después de armar el paquete, se rearma en segundo plano para la
  // próxima vez. Nunca se hace esperar a Claude: rearmar puede tardar más que su límite de 30 s.
  setTimeout(() => {
    try {
      if (alDia()) return;
      spawn(process.execPath, [path.join(raiz, 'scripts', 'build-mcp.mjs')], { detached: true, stdio: 'ignore' }).unref();
      console.error('[Axioma Studio] el código cambió: rearmando el servidor para el próximo arranque');
    } catch { /* se intentará en el próximo arranque */ }
  }, 3000).unref();
} catch (e) {
  console.error(`[Axioma Studio] sin servidor empaquetado (${e?.message ?? e}); uso tsx`);
  const { register } = await import('tsx/esm/api');
  register();
  ({ main } = await import('../src/server.ts'));
}
await main();
