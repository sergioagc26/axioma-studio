# Axioma Lite

Editor de reels 9:16 que corre en el navegador sin instalar nada. Es gratis y es la puerta de entrada al Kit de Axioma.

- Monta varios clips en orden, recorta el inicio y el fin de cada uno y los reordena arrastrando o con ↑/↓.
- Subtítulos a partir de un texto pegado. Cada frase es un subtítulo, con estilos Axioma, Sobrio y Neón, y las palabras resaltadas con `*asteriscos*`.
- Título gancho en los primeros 2,5 s, barra de progreso y guía de zonas seguras.
- Música de fondo que baja sola mientras hay voz, para que la voz siempre quede por encima.
- Exporta un MP4 de 1080 × 1920 a 30 fps, con video H.264 y audio AAC, usando WebCodecs y [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) (MIT, incluido en `vendor/`).
- Abierto como artefacto en claude.ai, Claude escribe el guion y propone el título con la cuenta de Claude de quien lo usa. Claude Pro cuesta USD 20 al mes y se paga aparte. Axioma no tiene relación con Anthropic.

## Archivos

| Archivo | Qué es |
| --- | --- |
| `src/app.html` | La app. Se edita aquí. |
| `vendor/mp4-muxer-5.2.2.min.js` | Librería para armar el MP4, minificada desde el paquete npm `mp4-muxer@5.2.2` |
| `armar.mjs` | Une la app y la librería en un solo archivo |
| `index.html` | El resultado: un solo archivo que se abre con doble clic o se publica como artefacto |

Después de cambiar `src/app.html`:

```bash
node packages/lite/armar.mjs
```

## Navegadores

Probado en Chromium (el navegador de Claude, Chrome 156) y en Google Chrome 158 abriendo `index.html` como archivo. Safari y Firefox no están probados: si el navegador no tiene `VideoEncoder`, Lite lo dice y no exporta, y si no codifica AAC, el MP4 sale sin audio.
