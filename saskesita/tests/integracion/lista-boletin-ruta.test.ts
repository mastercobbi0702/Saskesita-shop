/**
 * B7-bis T1 (6) · `GET /panel/boletin/lista` contra la API LOCAL, con la sesión de una
 * administradora: la página por clave (`creado_en`, `id`) que manda la ruta la entiende PostgREST
 * (la fecha, con «:», «.» y «+», va entre comillas en el filtro `or`). Tres suscriptoras con la misma
 * fecha de alta (al microsegundo) y una dada de baja: salen las tres activas, y el cursor puesto en
 * la primera trae solo las otras dos (el desempate por id). La prueba de contrato
 * (`tests/contract/lista-boletin-ruta.test.ts`) prueba la baja entre páginas. Se SALTA sin Supabase.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));
const sesion = vi.hoisted(() => ({ sb: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => sesion.sb }));
vi.mock("@/lib/auth/roles", () => ({
  obtenerUsuarioAdmin: async () => ({ nombre: "Jefa", rol: "administradora", activo: true }),
}));

import { GET } from "@/app/panel/boletin/lista/route";
import { admin, crearAdmin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();
const correo = (i: number) => `${MARCA}-lista-clave-${i}@saskesita.test`;

describe.skipIf(!HAY_DB)("GET /panel/boletin/lista · página por clave contra PostgREST (B7-bis T1, 6)", () => {
  let filas: { id: string; email: string; creado_en: string }[] = [];

  beforeAll(async () => {
    sesion.sb = (await crearAdmin("administradora")).sb;
    // La misma fecha de alta para las cuatro (con microsegundos), en el orden de sus ids.
    filas = await consultaPg<{ id: string; email: string; creado_en: string }>(
      `insert into public.suscriptores (email, activo, creado_en)
       select e, e <> $4, timestamptz '2026-12-20 10:11:12.345678+00'
         from unnest(array[$1, $2, $3, $4]::text[]) as e
       returning id, email, to_jsonb(creado_en) #>> '{}' as creado_en`,
      [correo(1), correo(2), correo(3), correo(4)],
    );
    filas.sort((a, b) => a.id.localeCompare(b.id));
  }, 60_000);

  afterAll(async () => {
    await admin().from("suscriptores").delete().like("email", `${MARCA}-lista-clave-%`);
  });

  it("la descarga trae a las activas con la misma fecha de alta y no a la dada de baja", async () => {
    const r = await GET();
    expect(r.status).toBe(200);
    const csv = Buffer.from(await r.arrayBuffer()).toString("utf8");
    for (const i of [1, 2, 3]) expect(csv).toContain(`\r\n${correo(i)},`);
    expect(csv).not.toContain(correo(4));
  });

  it("el cursor de la ruta, en PostgREST: después de la primera, solo las que siguen por id", async () => {
    const activas = filas.filter((f) => f.email !== correo(4));
    const [primera] = activas;
    const f = `"${primera.creado_en}"`;
    const { data, error } = await (sesion.sb as SupabaseClient)
      .from("suscriptores")
      .select("id, creado_en, email")
      .eq("activo", true)
      .or(`creado_en.gt.${f},and(creado_en.eq.${f},id.gt.${primera.id})`)
      .like("email", `${MARCA}-lista-clave-%`)
      .order("creado_en", { ascending: true })
      .order("id", { ascending: true })
      .limit(1000);
    expect(error).toBeNull();
    expect(data!.map((x) => x.email)).toEqual(activas.slice(1).map((x) => x.email));
  });
});
