# Herramientas del proyecto

- `generar-propuesta-pdf.mjs` — genera `maquetas/Propuesta-Saskesita.pdf` a partir de las maquetas HTML.
  Requiere (una sola vez): `npm i playwright-core pdf-lib` en una carpeta y correr `node generar-propuesta-pdf.mjs`.
  Usa el Chromium "Chrome for Testing" que ya descargó Playwright (ruta dentro del script).
- `restyle-kawaii.pl` — script perl que aplicó el rediseño kawaii (fuentes + paleta) a las maquetas.

Nota: estos scripts vivían en /tmp (se borra al reiniciar). Aquí quedan respaldados.
