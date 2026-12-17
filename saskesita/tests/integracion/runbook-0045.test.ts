/**
 * B1 T13 · La verificación del runbook §0045 (docs/runbooks/antes-de-encender.md)
 * da lo esperado en la pila con la 0045 y ve una política de más aunque tenga
 * otro nombre, como una creada a mano en el panel de Supabase. Corre el SQL tal
 * como está escrito en el runbook; lo que cambia el esquema va en una
 * transacción que se deshace.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion } from "../helpers/pedido-confiable";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);

/** El bloque ```sql que sigue a `marca` dentro de la sección §0045. */
function consulta(marca: string): string {
  const desde = RUNBOOK.slice(RUNBOOK.indexOf("## §0045"));
  const fin = desde.indexOf("\n## ", 1);
  const seccion = fin < 0 ? desde : desde.slice(0, fin);
  const i = seccion.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0045 no tiene «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(seccion.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

const POLITICAS = "**1. Políticas.**";
const INVARIANTE = "**1b. Invariante";

/** Una escritura de más con es_admin() y una foto de más, con nombres que no siguen la convención. */
async function conPoliticasDeMas(c: Client) {
  await c.query("set local lock_timeout = '5s'");
  await c.query(
    `create policy cupones_escribe_auxiliar on public.cupones for all to authenticated
       using ((select public.es_admin())) with check ((select public.es_admin()))`,
  );
  await c.query(
    `create policy fotos_de_mas on storage.objects for insert to authenticated
       with check (bucket_id = 'productos')`,
  );
}

describe.skipIf(!credencialesPresentes())("Runbook §0045 · verificación", () => {
  it("1 · la lista de políticas cuadra con la pila", async () => {
    expect(await consultaPg(consulta(POLITICAS))).toEqual([]);
  });

  it("1 · ve una política de más con cualquier nombre, también en las fotos del catálogo", async () => {
    await enTransaccion(async (c) => {
      await conPoliticasDeMas(c);
      expect((await c.query(consulta(POLITICAS))).rows).toEqual([
        { tabla: "cupones", politica: "cupones_escribe_auxiliar", problema: "sobra" },
        { tabla: "objects", politica: "fotos_de_mas", problema: "sobra" },
      ]);
    });
  });

  it("1b · invariante: ninguna política de escritura usa es_admin()", async () => {
    expect(await consultaPg(consulta(INVARIANTE))).toEqual([]);
  });

  it("1b · ve la escritura con es_admin() por su condición, no por su nombre", async () => {
    await enTransaccion(async (c) => {
      await conPoliticasDeMas(c);
      expect((await c.query(consulta(INVARIANTE))).rows).toEqual([
        { schemaname: "public", tablename: "cupones", policyname: "cupones_escribe_auxiliar", cmd: "ALL" },
      ]);
    });
  });

  it("2 a 4 · soy_personal(), el trigger y los permisos del boletín dan lo esperado", async () => {
    expect(await consultaPg(consulta("**2. Funciones nuevas"))).toEqual([
      { existe: true, anon: false, authenticated: true, trigger_desde_fuera: false },
    ]);
    expect(await consultaPg(consulta("**3. El trigger.**"))).toEqual([
      { tgname: "trg_pedidos_guardar_direccion", tgenabled: "O" },
    ]);
    expect(await consultaPg(consulta("**4. Permisos del boletín.**"))).toEqual([
      { anon_lee: false, anon_crea: false, clienta_crea: false, clienta_cambia: false },
    ]);
  });
});
