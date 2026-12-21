/**
 * P9a · costo de buscar_catalogo (Sección 6 §1.4): p95 ≤ 50 ms en local con
 * 1 000 productos, llamando COMO ANON (con RLS y agregado de variantes).
 *
 * Todo pasa dentro de una transacción que se deshace: no deja filas en la base
 * compartida. Se ejecuta SOLO con `PRUEBA_CARGA=1`:
 *   PRUEBA_CARGA=1 npx vitest run --project integracion tests/integracion/busqueda-costo.test.ts
 */
/* eslint-disable no-console -- el valor de esta prueba ES su reporte */
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { CANDADO_MEDICIONES, tomarCandado } from "../helpers/candado";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_CARGA === "1";

const CONSULTAS: Record<string, unknown>[] = [
  {},
  { q: "peluche" },
  { q: "pikachu peluche" },
  { q: "totorro" },
  { q: "figura sakura grande" },
  { q: "zzzzqx" },
  { tipo: "existencia", facetas: true },
  { orden: "precio_asc", pagina: 3 },
  { por_pagina: 0, facetas: true },
];

describe.skipIf(!ACTIVA)("P9a · costo de buscar_catalogo", () => {
  it("p95 ≤ 50 ms con 1 000 productos como anon", async () => {
    // Mide con la base quieta: si carga-negocio está corriendo, espera a que acabe (CANDADO_MEDICIONES).
    const soltar = await tomarCandado(CANDADO_MEDICIONES);
    // B7-bis T2: el candado se suelta en un finally de afuera, también si no se pudo conectar o si
    // el rollback falla (antes se quedaba tomado y la siguiente medición esperaba para siempre).
    try {
      const pg = new Client({ connectionString: DB_URL });
      await pg.connect();
      try {
        await pg.query("begin");
        await pg.query(
          `insert into public.productos (nombre, slug, precio_base, estado)
         select $1 || ' ' || (array['Peluche','Figura','Llavero','Manga'])[1 + g % 4] || ' '
                   || (array['Pikachu','Sakura','Totoro','Rem','Kuromi'])[1 + g % 5] || ' ' || g,
                $1 || '-carga-' || g, 100 + g % 900, 'activo'
           from generate_series(1, 1000) g`,
          [MARCA],
        );
        await pg.query(
          `insert into public.variantes (producto_id, sku, activo)
         select id, slug || '-sku', true from public.productos where slug like $1`,
          [`${MARCA}-carga-%`],
        );
        await pg.query(
          `insert into public.inventario (variante_id, stock_actual, stock_reservado)
         select v.id, (random() * 10)::int, 0
           from public.variantes v join public.productos p on p.id = v.producto_id
          where p.slug like $1`,
          [`${MARCA}-carga-%`],
        );
        await pg.query("set local role anon");

        const llamar = (c: Record<string, unknown>) =>
          pg.query("select public.buscar_catalogo($1::jsonb)", [
            JSON.stringify(c),
          ]);
        for (const c of CONSULTAS) await llamar(c); // calentar cachés del plan

        const tiempos: number[] = [];
        for (let vuelta = 0; vuelta < 5; vuelta++) {
          for (const c of CONSULTAS) {
            const t0 = performance.now();
            await llamar(c);
            tiempos.push(performance.now() - t0);
          }
        }
        tiempos.sort((a, b) => a - b);
        const p95 = tiempos[Math.ceil(tiempos.length * 0.95) - 1];
        const media = tiempos.reduce((s, t) => s + t, 0) / tiempos.length;
        console.log(
          `\n  buscar_catalogo · ${tiempos.length} llamadas · media ${media.toFixed(1)} ms · p95 ${p95.toFixed(1)} ms · máx ${tiempos.at(-1)!.toFixed(1)} ms`,
        );
        expect(p95).toBeLessThanOrEqual(50);
      } finally {
        await pg.query("rollback").catch(() => undefined);
        await pg.end();
      }
    } finally {
      await soltar();
    }
  }, 600_000); // la espera del candado no cuenta en la medición: la carga entera puede tardar minutos
});
