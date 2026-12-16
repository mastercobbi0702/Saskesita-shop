#!/usr/bin/env node
/**
 * Genera las poses de la mascota en AVIF para /public/adornos (Sección 3 §4):
 * 240 px de ancho (2× de los 96–120 px en pantalla), nombre versionado para la
 * caché inmutable. Se corre a mano y se commitean los .avif:
 *
 *   node scripts/adornos-mascota.mjs
 *
 * `sharp` llega con `next`. Si no está: `npm i --no-save sharp`.
 */
/* eslint-disable no-console -- herramienta de línea de comandos */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ORIGEN = "public/stickers";
const DESTINO = "public/adornos/mascota";
const VERSION = "v1"; // súbela si cambia un dibujo: la URL vieja queda en cachés por un año

fs.mkdirSync(DESTINO, { recursive: true });
for (const archivo of fs.readdirSync(ORIGEN).filter((f) => /^saskesita-\d{2}\.png$/.test(f))) {
  const salida = path.join(DESTINO, archivo.replace(".png", `.${VERSION}.avif`));
  await sharp(path.join(ORIGEN, archivo))
    .resize({ width: 240, withoutEnlargement: true })
    .avif({ quality: 55, effort: 6 })
    .toFile(salida);
  console.log(`${salida}  ${fs.statSync(salida).size} B`);
}
