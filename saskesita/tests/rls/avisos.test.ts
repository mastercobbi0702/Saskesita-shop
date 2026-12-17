/**
 * Fase 3f · catálogo de permisos (§12 RLS): las funciones de servidor y de
 * cron no las ejecutan anon ni authenticated; las del panel sí authenticated
 * (con rol adentro). `avisos` la leen administradora y auxiliar, no almacén.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";
import { conectar, insertarAviso, sembrarPedido } from "../helpers/avisos-sql";

const hay = credencialesPresentes();
let c: Client;

// programar_recordatorios es [C] pero la llama /api/cron/liberar-reservas con service role (enmienda 2).
const SERVIDOR = [
  "public.tomar_avisos(integer,uuid)",
  "public.marcar_aviso(bigint,text,text)",
  "public.programar_recordatorios()",
];
// [C]: tampoco service_role (regla de 3a: Supabase se lo da por omisión y se revoca).
const INTERNAS = [
  "public.resumen_diario_tienda()",
  "public.mantenimiento_diario()",
  "public.disparar_avisos()",
  "public._aviso_por_cambio()",
  "public._render_aviso(public.avisos)",
  "public._premisa_aviso(public.avisos)",
  // El cuerpo de 3f, renombrado por la 0039 y redefinido por la 0047 (B3 T6).
  "public._premisa_aviso_pedido(public.avisos)",
  "public._regla_no_liquidada_efectiva(uuid)",
  "public._cuota_subidas()",
];
const PANEL = [
  "public.salud_procesos()",
  "public.alertas_panel()",
  "public.enviar_aviso_prueba(boolean)",
  "public.marcar_aviso_rebotado(bigint,text)",
];

beforeAll(async () => {
  if (hay) c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

async function puede(rol: string, firma: string): Promise<boolean> {
  const { rows } = await c.query<{ ok: boolean }>(
    "select has_function_privilege($1, $2::regprocedure, 'execute') as ok",
    [rol, firma],
  );
  return rows[0].ok;
}

describe.skipIf(!hay)("catálogo de EXECUTE de 3f", () => {
  it("servidor: solo service_role", async () => {
    for (const f of SERVIDOR) {
      expect([f, await puede("anon", f), await puede("authenticated", f), await puede("service_role", f)]).toEqual([
        f,
        false,
        false,
        true,
      ]);
    }
  });
  it("internas y cron: ni anon ni authenticated ni service_role", async () => {
    for (const f of INTERNAS) {
      expect([f, await puede("anon", f), await puede("authenticated", f), await puede("service_role", f)]).toEqual([
        f,
        false,
        false,
        false,
      ]);
    }
  });
  it("panel: authenticated sí, anon no", async () => {
    for (const f of PANEL) {
      expect([f, await puede("anon", f), await puede("authenticated", f)]).toEqual([f, false, true]);
    }
  });
});

describe.skipIf(!hay)("SELECT de avisos por rol", () => {
  let aux: UsuarioPrueba;
  let alm: UsuarioPrueba;
  let pedidoId: string;
  beforeAll(async () => {
    [aux, alm] = await Promise.all([crearAdmin("auxiliar"), crearAdmin("almacen")]);
    const p = await sembrarPedido(c);
    pedidoId = p.id;
    await insertarAviso(c, { pedidoId, tipo: "pago_verificado" });
  });
  afterAll(async () => {
    await c.query("delete from public.avisos where pedido_id = $1", [pedidoId]);
    await limpiarTodo();
  });

  it("la auxiliar lee los avisos del pedido", async () => {
    const { data, error } = await aux.sb.from("avisos").select("id").eq("pedido_id", pedidoId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });
  it("almacén y anon no ven nada", async () => {
    const r1 = await alm.sb.from("avisos").select("id").eq("pedido_id", pedidoId);
    expect(r1.data ?? []).toHaveLength(0);
    const r2 = await anonimo().from("avisos").select("id").eq("pedido_id", pedidoId);
    expect(r2.data ?? []).toHaveLength(0);
  });
});
