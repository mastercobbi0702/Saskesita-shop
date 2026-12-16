/**
 * RLS · lectura pública de textos legales (C-033) contra la Supabase LOCAL.
 *
 * Verifica que la policy `configuracion_select_legales_publicos` (migración
 * 0030) permite al visitante ANÓNIMO leer EXCLUSIVAMENTE las claves `legal_*`
 * de `configuracion`, y que el resto (tarifas, CLABE, etc.) sigue oculto. Así
 * la lectura pública ya no necesita la service_role key.
 *
 * `configuracion` es una tabla GLOBAL (claves fijas, sin MARCA): el estado
 * previo de las claves que tocamos se guarda y se restaura en afterAll.
 *
 * Se SALTA si no hay credenciales (CI sin Docker).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { asegurarConfig } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("RLS · lectura pública de textos legales (C-033)", () => {
  const a = admin();
  const anon = anonimo();
  let existiaTerminos = false;
  let terminosPrevios: unknown = null;

  beforeAll(async () => {
    // Guardar el valor previo de legal_terminos para restaurarlo después.
    const { data } = await a
      .from("configuracion")
      .select("valor")
      .eq("clave", "legal_terminos")
      .maybeSingle();
    if (data) {
      existiaTerminos = true;
      terminosPrevios = data.valor;
    }
    await a
      .from("configuracion")
      .upsert(
        { clave: "legal_terminos", valor: { contenido: `Términos ${MARCA}` } },
        { onConflict: "clave" },
      );
    // Asegura que exista una clave NO pública (tarifas) para el caso negativo.
    await asegurarConfig();
  });

  afterAll(async () => {
    // Restaurar legal_terminos a su estado previo (o borrarlo si no existía).
    if (existiaTerminos) {
      await a
        .from("configuracion")
        .upsert(
          { clave: "legal_terminos", valor: terminosPrevios },
          { onConflict: "clave" },
        );
    } else {
      await a.from("configuracion").delete().eq("clave", "legal_terminos");
    }
  });

  it("el visitante anónimo SÍ puede leer una clave legal", async () => {
    const { data, error } = await anon
      .from("configuracion")
      .select("clave, valor")
      .eq("clave", "legal_terminos")
      .maybeSingle();
    expect(error).toBeNull();
    expect(data?.valor).toMatchObject({ contenido: `Términos ${MARCA}` });
  });

  it("el visitante anónimo NO puede leer una clave no legal (tarifas)", async () => {
    const { data, error } = await anon
      .from("configuracion")
      .select("clave")
      .eq("clave", "tarifas_envio");
    // RLS no da error, simplemente filtra la fila: llega vacío.
    expect(error).toBeNull();
    expect(data ?? []).toHaveLength(0);
  });

  it("un SELECT amplio como anónimo solo devuelve claves legales", async () => {
    const { data, error } = await anon.from("configuracion").select("clave");
    expect(error).toBeNull();
    const claves = (data ?? []).map((r) => String(r.clave));
    expect(claves.length).toBeGreaterThan(0); // al menos legal_terminos
    // Ninguna clave no-legal debe filtrarse (salvo la marquesina de la portada, fase 6).
    expect(claves.every((c) => c.startsWith("legal_") || c === "portada")).toBe(true);
  });
});
