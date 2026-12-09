#!/usr/bin/env node
/**
 * Trinquete de rendimiento (Sección 6 · E0): nada sube sin que se vea.
 *
 * Lee el build de producción (`.next/`) y lo compara con
 * `scripts/presupuesto-rendimiento.json`. Sale con código 1 si algo se pasa.
 *
 *   npm run build && npm run perf:presupuesto                     # revisar
 *   npm run build && npm run perf:presupuesto -- --linea-base     # fijar «maximos» a lo medido (+2 %)
 *
 * Qué mide:
 *  - JS de cliente por ruta, en brotli (.next/diagnostics/route-bundle-stats.json);
 *  - peso de arranque del servidor por ruta (los chunks que page.js carga con R.c);
 *  - los marcadores `_zod` y `@sentry/` en esos chunks (listas sinZod / sinSentry);
 *  - el peso de arranque de instrumentation y del proxy;
 *  - la regex REAL del matcher del proxy contra dos listas de rutas;
 *  - images.minimumCacheTTL y deviceSizes;
 *  - el CSS global en brotli;
 *  - el fragmento diferido del zoom de la ficha (marca `data-zoom-foto`) en brotli.
 * PRESUPUESTO=<ruta.json> usa otro archivo (para la autoprueba).
 */
/* eslint-disable no-console -- herramienta de línea de comandos */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { propiedadesNoPermitidas } from "./perf/keyframes.mjs";

const RAIZ = process.cwd();
const NEXT = path.join(RAIZ, ".next");
const ARCHIVO =
  process.env.PRESUPUESTO ??
  path.join(RAIZ, "scripts", "presupuesto-rendimiento.json");
const LINEA_BASE = process.argv.includes("--linea-base");
const presupuesto = JSON.parse(fs.readFileSync(ARCHIVO, "utf8"));
const max = presupuesto.maximos;
const sinZod = presupuesto.sinZod ?? [];
const sinSentry = presupuesto.sinSentry ?? [];
const matcher = presupuesto.matcher ?? { pasan: [], noPasan: [] };

const leerJson = (p) => JSON.parse(fs.readFileSync(path.join(NEXT, p), "utf8"));
const kb = (n) => Math.round((n / 1024) * 10) / 10;
const brotli = (buf) =>
  zlib.brotliCompressSync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;

/** Peso y marcadores de un archivo de entrada del servidor y de sus chunks (R.c). */
function pesoServidor(rel) {
  const entrada = fs.readFileSync(path.join(NEXT, rel), "utf8");
  const chunks = [...entrada.matchAll(/R\.c\("([^"]+)"\)/g)].map((m) => m[1]);
  let bytes = Buffer.byteLength(entrada);
  let texto = "";
  for (const c of chunks) {
    const buf = fs.readFileSync(path.join(NEXT, c));
    bytes += buf.length;
    texto += buf.toString("utf8");
  }
  return { kb: kb(bytes), zod: texto.includes("_zod"), sentry: texto.includes("@sentry/") };
}

// Ruta URL → archivo de entrada (las carpetas de grupo como «(tienda)» no salen en la URL).
const rutasApp = leerJson("app-path-routes-manifest.json");
const archivosApp = leerJson("server/app-paths-manifest.json");
function entradaDeRuta(url) {
  const clave = Object.keys(rutasApp).find(
    (k) => rutasApp[k] === url && k.endsWith("/page"),
  );
  if (!clave) throw new Error(`La ruta ${url} no está en el build`);
  return path.join("server", archivosApp[clave]);
}

const fallas = [];
const medido = { jsClienteKB: {}, servidorKB: {} };

// 1. JS de cliente por ruta (brotli).
const stats = leerJson("diagnostics/route-bundle-stats.json");
const brCache = new Map();
for (const ruta of Object.keys(max.jsClienteKB)) {
  const fila = stats.find((r) => r.route === ruta);
  if (!fila) {
    fallas.push(`JS cliente: ${ruta} no está en route-bundle-stats.json`);
    continue;
  }
  let total = 0;
  for (const c of fila.firstLoadChunkPaths) {
    if (!brCache.has(c)) brCache.set(c, brotli(fs.readFileSync(path.join(RAIZ, c))));
    total += brCache.get(c);
  }
  medido.jsClienteKB[ruta] = kb(total);
}

// 2. Servidor por ruta y marcadores.
const rutasServidor = new Set([...Object.keys(max.servidorKB), ...sinZod, ...sinSentry]);
for (const ruta of rutasServidor) {
  const p = pesoServidor(entradaDeRuta(ruta));
  if (ruta in max.servidorKB) medido.servidorKB[ruta] = p.kb;
  if (sinZod.includes(ruta) && p.zod) fallas.push(`${ruta}: carga zod (_zod) al arrancar`);
  if (sinSentry.includes(ruta) && p.sentry) fallas.push(`${ruta}: carga @sentry/ al arrancar`);
}

// 3. instrumentation y proxy.
medido.instrumentacionKB = pesoServidor("server/instrumentation.js").kb;
medido.proxyKB = pesoServidor("server/middleware.js").kb;

// 4. CSS global (brotli).
const dirChunks = path.join(NEXT, "static", "chunks");
medido.cssBrotliKB = kb(
  fs
    .readdirSync(dirChunks)
    .filter((f) => f.endsWith(".css"))
    .reduce((s, f) => s + brotli(fs.readFileSync(path.join(dirChunks, f))), 0),
);

// 4b. Guardia E9: los @keyframes publicados solo animan transform u opacity.
const cssPublicado = fs
  .readdirSync(dirChunks)
  .filter((f) => f.endsWith(".css"))
  .map((f) => fs.readFileSync(path.join(dirChunks, f), "utf8"))
  .join("\n");
for (const f of propiedadesNoPermitidas(cssPublicado))
  fallas.push(`keyframes ${f}: solo transform u opacity (Sección 3 §3)`);

// 4c. Nada de GIF en /public (Sección 3 §4): AVIF o WebM.
for (const f of fs.readdirSync(path.join(RAIZ, "public"), { recursive: true }))
  if (String(f).toLowerCase().endsWith(".gif"))
    fallas.push(`public/${f}: nada de GIF (usa AVIF o WebM)`);

// 4d. Fragmento del zoom (Sección 6 §3.12): un chunk aparte, ≤ 4 KB br, que la ficha no carga al abrir.
const conZoom = fs
  .readdirSync(dirChunks, { recursive: true })
  .map(String)
  .filter((f) => f.endsWith(".js") && fs.readFileSync(path.join(dirChunks, f), "utf8").includes("data-zoom-foto"));
if (conZoom.length !== 1) {
  fallas.push(`zoom: se esperaba un chunk con data-zoom-foto y hay ${conZoom.length}`);
} else {
  medido.zoomBrotliKB = kb(brotli(fs.readFileSync(path.join(dirChunks, conZoom[0]))));
  const ficha = stats.find((r) => r.route === "/producto/[slug]");
  if (ficha?.firstLoadChunkPaths.some((c) => c.endsWith(path.basename(conZoom[0]))))
    fallas.push("zoom: el fragmento se carga con la ficha; debe ir diferido con import()");
}

// 5. Matcher real del proxy.
const funcion = leerJson("server/functions-config-manifest.json").functions["/_middleware"];
const regex = new RegExp(funcion.matchers[0].regexp);
for (const r of matcher.pasan)
  if (!regex.test(r)) fallas.push(`matcher: ${r} debe pasar por el proxy (CSP) y no pasa`);
for (const r of matcher.noPasan)
  if (regex.test(r)) fallas.push(`matcher: ${r} no debe pasar por el proxy y pasa`);

// 6. Imágenes.
if (presupuesto.imagenes) {
  const img = leerJson("images-manifest.json").images;
  if (img.minimumCacheTTL < presupuesto.imagenes.minimumCacheTTL)
    fallas.push(`images.minimumCacheTTL = ${img.minimumCacheTTL}; se espera ≥ ${presupuesto.imagenes.minimumCacheTTL}`);
  for (const w of presupuesto.imagenes.deviceSizesIncluye)
    if (!img.deviceSizes.includes(w)) fallas.push(`images.deviceSizes no incluye ${w}`);
}

if (LINEA_BASE) {
  const tope = (v) => Math.ceil(v * 1.02 * 10) / 10; // 2 % de holgura por ruido entre builds
  for (const r of Object.keys(medido.jsClienteKB)) max.jsClienteKB[r] = tope(medido.jsClienteKB[r]);
  for (const r of Object.keys(medido.servidorKB)) max.servidorKB[r] = tope(medido.servidorKB[r]);
  max.instrumentacionKB = Math.min(max.instrumentacionKB || Infinity, tope(medido.instrumentacionKB));
  max.proxyKB = tope(medido.proxyKB);
  max.cssBrotliKB = tope(medido.cssBrotliKB);
  fs.writeFileSync(ARCHIVO, JSON.stringify(presupuesto, null, 2) + "\n");
  console.log(`Línea base escrita en ${path.relative(RAIZ, ARCHIVO)}`);
} else {
  const comparar = (nombre, valor, tope) => {
    const ok = valor <= tope;
    console.log(`${ok ? "✓" : "✗"} ${nombre}: ${valor} KB (máx. ${tope})`);
    if (!ok) fallas.push(`${nombre}: ${valor} KB > ${tope} KB`);
  };
  for (const [r, v] of Object.entries(medido.jsClienteKB)) comparar(`JS cliente ${r}`, v, max.jsClienteKB[r]);
  for (const [r, v] of Object.entries(medido.servidorKB)) comparar(`servidor ${r}`, v, max.servidorKB[r]);
  comparar("instrumentation", medido.instrumentacionKB, max.instrumentacionKB);
  comparar("proxy", medido.proxyKB, max.proxyKB);
  comparar("CSS global (br)", medido.cssBrotliKB, max.cssBrotliKB);
  if (max.zoomBrotliKB) comparar("fragmento del zoom (br)", medido.zoomBrotliKB ?? 0, max.zoomBrotliKB);
}

if (fallas.length) {
  console.error(`\n✗ ${fallas.length} problema(s):\n- ${fallas.join("\n- ")}`);
  process.exit(1);
}
console.log("\nPresupuesto de rendimiento: OK");
