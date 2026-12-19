import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { run } from './exec.ts';

/**
 * whisper.cpp ya compilado para Windows. El instalador de Remotion no sirve aquí por dos razones:
 * desde la 1.9.3 los programas ya no están en la versión «vX.Y.Z» sino en una con número de
 * compilación (mismo código), y el ZIP los trae en «Release», no en «build/bin», donde se buscan.
 */
const BUILDS: Record<string, { tag: string; sha256: string }> = {
  '1.9.5': { tag: 'b5454', sha256: '6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb' },
};

export const whisperWinUrl = (version: string) =>
  `https://github.com/ggml-org/whisper.cpp/releases/download/${BUILDS[version]?.tag ?? `v${version}`}/whisper-bin-x64.zip`;

export const whisperWinExe = (to: string) => path.join(to, 'build', 'bin', 'whisper-cli.exe');

/** Busca whisper-cli.exe en lo descomprimido y deja su carpeta (con los .dll) en «build/bin». */
export async function placeWhisperWin(extracted: string, to: string) {
  const files = await readdir(extracted, { recursive: true });
  const exe = files.find((f) => path.basename(f).toLowerCase() === 'whisper-cli.exe');
  if (!exe) throw new Error('El ZIP de whisper.cpp no trae whisper-cli.exe.');
  await rm(to, { recursive: true, force: true }); // restos de una instalación a medias
  await mkdir(path.join(to, 'build'), { recursive: true });
  await cp(path.dirname(path.join(extracted, exe)), path.join(to, 'build', 'bin'), { recursive: true });
}

const expandArchive = (zip: string, dest: string) =>
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
    'Expand-Archive -Force -LiteralPath $env:AX_ZIP -DestinationPath $env:AX_DEST -ErrorAction Stop'],
  { env: { ...process.env, AX_ZIP: zip, AX_DEST: dest } });

export async function installWhisperWin(version: string, to: string, extract: (zip: string, dest: string) => Promise<unknown> = expandArchive) {
  if (existsSync(whisperWinExe(to))) return;
  const url = whisperWinUrl(version);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo bajar whisper.cpp (${res.status}): ${url}`);
  const data = Buffer.from(await res.arrayBuffer());
  const want = BUILDS[version]?.sha256;
  if (want && createHash('sha256').update(data).digest('hex') !== want) throw new Error('El archivo de whisper.cpp llegó dañado. Abre el instalador otra vez.');
  await mkdir(path.dirname(to), { recursive: true });
  const tmp = await mkdtemp(path.join(path.dirname(to), 'bajando-'));
  try {
    const zip = path.join(tmp, 'whisper.zip');
    await writeFile(zip, data);
    await extract(zip, path.join(tmp, 'x'));
    await placeWhisperWin(path.join(tmp, 'x'), to);
  } finally { await rm(tmp, { recursive: true, force: true }); }
}
