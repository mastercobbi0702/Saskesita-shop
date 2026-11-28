#!/usr/bin/env node
/**
 * Web Vitals de laboratorio (Sección 6 §3.12): 390×844 con DPR 2 y DPR 3,
 * red «Fast 4G» y CPU 4× (CDP). Imprime mediana y peor caso por ruta y DPR.
 *
 * Uso (desde saskesita/):
 *   node scripts/perf/vitals.mjs <corridas> <ruta> [ruta…]
 *   PERF_BASE=http://localhost:3000 node scripts/perf/vitals.mjs 3 / /catalogo /producto/<slug>
 * Por omisión mide producción (solo hace GET).
 */
/* eslint-disable no-console -- herramienta de línea de comandos */
import { chromium } from "@playwright/test";

const BASE = process.env.PERF_BASE ?? "https://saskesitashop.com.mx";
const corridas = Number(process.argv[2]);
const rutas = process.argv.slice(3);
if (!corridas || rutas.length === 0) {
  console.error("Uso: node scripts/perf/vitals.mjs <corridas> <ruta> [ruta…]");
  process.exit(2);
}

// Preajuste «Fast 4G» de Chrome DevTools: 9 / 1.5 Mbps × 0.9 y 165 ms de latencia.
const FAST_4G = {
  offline: false,
  latency: 165,
  downloadThroughput: Math.floor(((9 * 1e6) / 8) * 0.9),
  uploadThroughput: Math.floor(((1.5 * 1e6) / 8) * 0.9),
  connectionType: "cellular4g",
};

/** Observadores inyectados antes de cualquier script de la página. */
function observadores() {
  const P = (window.__perf = { lcp: null, cls: [], largas: [] });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) P.lcp = e.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries())
      if (!e.hadRecentInput) P.cls.push([e.startTime, e.value]);
  }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) P.largas.push([e.startTime, e.duration]);
  }).observe({ type: "longtask", buffered: true });
}

async function medir(ruta, dpr) {
  const navegador = await chromium.launch({ headless: true });
  try {
    const contexto = await navegador.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: dpr,
      isMobile: true,
      hasTouch: true,
      locale: "es-MX",
    });
    const pagina = await contexto.newPage();
    const cdp = await contexto.newCDPSession(pagina);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", FAST_4G);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await pagina.addInitScript(observadores);
    const respuesta = await pagina.goto(BASE + ruta, { waitUntil: "load", timeout: 90_000 });
    await pagina.waitForTimeout(3000);
    return await pagina.evaluate((status) => {
      const P = window.__perf;
      const nav = performance.getEntriesByType("navigation")[0];
      const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null;
      // CLS con ventanas de sesión (hueco < 1 s, máximo 5 s), como web-vitals.
      let cls = 0, ventana = 0, inicio = 0, previo = 0;
      for (const [t, v] of P.cls) {
        if (ventana && t - previo < 1000 && t - inicio < 5000) ventana += v;
        else { ventana = v; inicio = t; }
        previo = t;
        cls = Math.max(cls, ventana);
      }
      const tbt = P.largas
        .filter(([t, d]) => fcp !== null && t + d > fcp)
        .reduce((s, [, d]) => s + Math.max(0, d - 50), 0);
      // Primera foto del contenido (el logo vive en el <header>, fuera de <main>).
      const img = [...document.querySelectorAll("main img")].find((i) =>
        i.currentSrc.includes("/_next/image"),
      );
      return {
        status,
        ttfb: nav?.responseStart ?? null,
        fcp,
        lcp: P.lcp,
        cls,
        tbt,
        primeraImagen: img
          ? {
              w: new URL(img.currentSrc).searchParams.get("w"),
              top: Math.round(img.getBoundingClientRect().top + scrollY),
            }
          : null,
      };
    }, respuesta?.status() ?? null);
  } finally {
    await navegador.close();
  }
}

const mediana = (a) => {
  const s = a.filter((x) => x !== null).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r = (x, d = 0) => (x === null ? "—" : x.toFixed(d));

for (const ruta of rutas) {
  for (const dpr of [2, 3]) {
    const res = [];
    for (let n = 0; n < corridas; n++) res.push(await medir(ruta, dpr));
    const col = (k) => res.map((x) => x[k]);
    const peor = (k) => Math.max(...col(k).filter((x) => x !== null));
    console.log(
      `${ruta} DPR ${dpr} · status ${col("status").join("/")} · ` +
        `TTFB ${r(mediana(col("ttfb")))} · FCP ${r(mediana(col("fcp")))} · ` +
        `LCP ${r(mediana(col("lcp")))} (peor ${r(peor("lcp"))}) · ` +
        `CLS ${r(mediana(col("cls")), 3)} (peor ${r(peor("cls"), 3)}) · ` +
        `TBT ${r(mediana(col("tbt")))} (peor ${r(peor("tbt"))}) · ` +
        `1.ª imagen ${JSON.stringify(res[0].primeraImagen)}`,
    );
  }
}
