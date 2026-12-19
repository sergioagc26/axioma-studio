import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WHISPER_VERSION } from '../src/paths.ts';
import { installWhisperWin, placeWhisperWin, whisperWinExe, whisperWinUrl } from '../src/whisper-win.ts';

let dir = '';
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'whisper win ')); });
afterEach(async () => { vi.unstubAllGlobals(); await rm(dir, { recursive: true, force: true }); });

it('la versión que usa la app apunta a la compilación que sí trae Windows', () => {
  expect(WHISPER_VERSION).toBe('1.9.5');
  expect(whisperWinUrl(WHISPER_VERSION)).toContain('/b5454/whisper-bin-x64.zip');
  expect(whisperWinUrl('1.9.2')).toContain('/v1.9.2/');
});

it('deja el programa y sus .dll donde la app los busca, aunque haya restos', async () => {
  const x = path.join(dir, 'x'); const to = path.join(dir, 'whisper.cpp-1.9.5');
  await mkdir(path.join(x, 'Release'), { recursive: true });
  await writeFile(path.join(x, 'Release', 'whisper-cli.exe'), 'exe');
  await writeFile(path.join(x, 'Release', 'ggml.dll'), 'dll');
  await mkdir(path.join(to, 'Release'), { recursive: true });
  await placeWhisperWin(x, to);
  expect(existsSync(whisperWinExe(to))).toBe(true);
  expect(existsSync(path.join(to, 'build', 'bin', 'ggml.dll'))).toBe(true);
  expect(existsSync(path.join(to, 'Release'))).toBe(false);
});

it('si la descarga falla o llega dañada, lo dice y no deja nada a medias', async () => {
  const to = path.join(dir, 'whisper.cpp-1.9.5');
  vi.stubGlobal('fetch', async () => new Response('no', { status: 404 }));
  await expect(installWhisperWin('1.9.5', to)).rejects.toThrow('404');
  vi.stubGlobal('fetch', async () => new Response('basura'));
  await expect(installWhisperWin('1.9.5', to)).rejects.toThrow('dañado');
  expect(existsSync(to)).toBe(false);
});
