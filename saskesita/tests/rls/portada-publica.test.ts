/**
 * RLS · la marquesina de la portada se lee como anónima (fase 6, 0042 §3): la
 * policy `configuracion_select_portada_publica` abre SOLO la clave `portada`;
 * escribirla sigue siendo solo de la administradora (0036). `configuracion` es
 * GLOBAL: el valor previo se guarda y se restaura. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const VALOR = { marquesina: [{ texto: `Aviso ${MARCA}`, inicio_en: null, fin_en: null }] };

describe.skipIf(!HAY_DB)("RLS · portada pública (fase 6)", () => {
  const a = admin();
  let previo: { valor: unknown } | null = null;
  let clienta: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    const { data } = await a.from("configuracion").select("valor").eq("clave", "portada").maybeSingle();
    previo = data;
    const { error } = await a.from("configuracion").upsert({ clave: "portada", valor: VALOR }, { onConflict: "clave" });
    if (error) throw new Error(error.message);
    clienta = await crearUsuario();
    auxiliar = await crearAdmin("auxiliar");
  }, 60_000);

  afterAll(async () => {
    if (previo) await a.from("configuracion").upsert({ clave: "portada", valor: previo.valor }, { onConflict: "clave" });
    else await a.from("configuracion").delete().eq("clave", "portada");
    await limpiarTodo();
  });

  it("el visitante anónimo lee la portada", async () => {
    const { data, error } = await anonimo().from("configuracion").select("valor").eq("clave", "portada").maybeSingle();
    expect(error).toBeNull();
    expect(data?.valor).toEqual(VALOR);
  });

  it("pero ninguna otra clave que no sea legal", async () => {
    const { data, error } = await anonimo().from("configuracion").select("clave");
    expect(error).toBeNull();
    const claves = (data ?? []).map((r) => String(r.clave));
    expect(claves).toContain("portada");
    expect(claves.every((c) => c === "portada" || c.startsWith("legal_"))).toBe(true);
  });

  it("nadie fuera de la administradora la cambia", async () => {
    const otro = { marquesina: [{ texto: "Intruso", inicio_en: null, fin_en: null }] };
    for (const sb of [anonimo(), clienta.sb, auxiliar.sb]) {
      await sb.from("configuracion").update({ valor: otro }).eq("clave", "portada");
      await sb.from("configuracion").upsert({ clave: "portada", valor: otro }, { onConflict: "clave" });
    }
    const { data } = await a.from("configuracion").select("valor").eq("clave", "portada").single();
    expect(data!.valor).toEqual(VALOR);
  });
});
