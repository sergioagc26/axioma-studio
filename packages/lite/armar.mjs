// Arma packages/lite/index.html: la app de src/app.html con mp4-muxer (MIT) incrustado,
// para que Lite sea un solo archivo que se abre sin instalar nada y se publica como artefacto.
import { readFileSync, writeFileSync } from 'node:fs';
const aqui = new URL('.', import.meta.url);
const app = readFileSync(new URL('src/app.html', aqui), 'utf8');
const muxer = readFileSync(new URL('vendor/mp4-muxer-5.2.2.min.js', aqui), 'utf8');
if (!app.includes('<!--MP4MUXER-->')) throw new Error('Falta la marca <!--MP4MUXER--> en src/app.html');
const tag = `<script>/* mp4-muxer 5.2.2 · MIT · (c) Vanilagy · https://github.com/Vanilagy/mp4-muxer */\n${muxer}</script>`;
writeFileSync(new URL('index.html', aqui), app.replace('<!--MP4MUXER-->', () => tag));
console.log('packages/lite/index.html listo');
