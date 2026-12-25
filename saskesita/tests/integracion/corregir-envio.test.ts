/**
 * Parte 2 (0052) · corregir_envio_pedido: la administradora corrige los datos de
 * entrega (quién recibe, calle, ciudad, estado, CP, teléfono y, en contra entrega,
 * el punto) de un pedido que todavía no sale. Deja el antes y el después en la
 * bitácora (CORREGIR_ENVIO), borra el render de los avisos pendientes, descarta el
 * envio_corregido que siguiera pendiente y encola uno nuevo. No toca el dinero.
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { consultaPg, pedidoConToken, tiposDeAviso } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

const NUEVOS = {
  nombre_destinatario: "Ana Corregida",
  calle: "Av. Nueva 22",
  ciudad: "Chilpancingo",
  estado: "Guerrero",
  cp: "39000",
  telefono: "+52 1 744 555 1234",
  punto_entrega: "",
};
const ACAPULCO = { ...NUEVOS, ciudad: "Acapulco", cp: "39350", punto_entrega: "Galerías Diana" };
const MOTIVO = "La clienta escribió mal su dirección";

/** Prepara el caso sin disparar triggers (estado, lo de existencia enviado o el pedido eliminado). */
async function forzar(
  pedidoId: string,
  cambios: { estado?: string; existenciaEnviada?: boolean; eliminado?: boolean },
): Promise<void> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    if (cambios.estado)
      await c.query("update public.pedidos set estado = $2::public.estado_pedido where id = $1", [
        pedidoId,
        cambios.estado,
      ]);
    if (cambios.existenciaEnviada)
      await c.query("update public.pedidos set existencia_enviada_en = now() where id = $1", [pedidoId]);
    if (cambios.eliminado) await c.query("update public.pedidos set eliminado_en = now() where id = $1", [pedidoId]);
    await c.query("commit");
  } finally {
    await c.end();
  }
}

const correcciones = async (pedidoId: string) =>
  (
    await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.auditoria_pedidos where registro_id = $1 and accion = 'CORREGIR_ENVIO'",
      [pedidoId],
    )
  )[0].n;

describe.skipIf(!HAY_DB)("0052 · corregir los datos de entrega de un pedido", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    clienta = await crearUsuario();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const corregir = (quien: UsuarioPrueba, pedidoId: string, datos: unknown, motivo = MOTIVO) =>
    quien.sb.rpc("corregir_envio_pedido", { p_pedido_id: pedidoId, p_datos: datos, p_motivo: motivo });

  it("solo la administradora: la auxiliar, almacén y una clienta reciben ROL_INSUFICIENTE", async () => {
    const p = await pedidoConToken();
    for (const quien of [aux, almacen, clienta]) {
      const r = await corregir(quien, p.id, NUEVOS);
      expect(r.error?.message ?? "").toContain("ROL_INSUFICIENTE");
    }
    expect(await correcciones(p.id)).toBe(0);
    const r2 = await corregir(jefa, "00000000-0000-0000-0000-000000000000", NUEVOS);
    expect(r2.error?.message ?? "").toContain("PEDIDO_INEXISTENTE");
  }, 60_000);

  it("corrige la dirección y el teléfono en los dos lugares; lo demás del snapshot y el dinero no cambian", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      `update public.pedidos set direccion_envio = direccion_envio || '{"colonia": "Centro"}'::jsonb where id = $1`,
      [p.id],
    );
    const [antes] = await consultaPg<{ direccion_envio: Record<string, unknown>; envio_costo: string; total: string }>(
      "select direccion_envio, envio_costo::text as envio_costo, total::text as total from public.pedidos where id = $1",
      [p.id],
    );
    const r = await corregir(jefa, p.id, NUEVOS);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true });
    expect(typeof (r.data as { auditoria_id: unknown }).auditoria_id).toBe("number");

    const [despues] = await consultaPg<{
      direccion_envio: Record<string, unknown>;
      telefono: string | null;
      envio_costo: string;
      total: string;
    }>(
      "select direccion_envio, telefono, envio_costo::text as envio_costo, total::text as total from public.pedidos where id = $1",
      [p.id],
    );
    expect(despues.telefono).toBe("7445551234");
    expect(despues.direccion_envio).toEqual({
      ...antes.direccion_envio,
      nombre_destinatario: "Ana Corregida",
      calle: "Av. Nueva 22",
      ciudad: "Chilpancingo",
      estado: "Guerrero",
      cp: "39000",
      telefono: "7445551234",
      colonia: "Centro",
    });
    expect([despues.envio_costo, despues.total]).toEqual([antes.envio_costo, antes.total]);
  }, 60_000);

  it("deja el antes y el después en la bitácora, borra el render de lo pendiente y encola envio_corregido", async () => {
    const p = await pedidoConToken();
    const [{ id: pendiente }] = await consultaPg<{ id: number }>(
      `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, render)
       values ($1, 'enviado', 'clienta', '{}'::jsonb, $2, now() + interval '1 day', '{"v": 1}'::jsonb)
       returning id`,
      [p.id, `${MARCA}-0052-${p.id}`],
    );
    const [antes] = await consultaPg<{ direccion_envio: unknown; telefono: string | null }>(
      "select direccion_envio, telefono from public.pedidos where id = $1",
      [p.id],
    );
    const r = await corregir(jefa, p.id, NUEVOS);
    expect(r.error, r.error?.message).toBeNull();
    const auditoriaId = (r.data as { auditoria_id: number }).auditoria_id;

    const { data: au } = await DB.from("auditoria_pedidos")
      .select("tabla, registro_id, accion, datos_antes, datos_despues")
      .eq("id", auditoriaId)
      .single();
    expect(au).toMatchObject({
      tabla: "pedidos",
      registro_id: p.id,
      accion: "CORREGIR_ENVIO",
      datos_antes: { direccion_envio: antes.direccion_envio, telefono: antes.telefono },
      datos_despues: {
        telefono: "7445551234",
        motivo: MOTIVO,
        direccion_envio: { nombre_destinatario: "Ana Corregida", cp: "39000", telefono: "7445551234" },
      },
    });
    const [{ render }] = await consultaPg<{ render: unknown }>("select render from public.avisos where id = $1", [
      pendiente,
    ]);
    expect(render).toBeNull();
    const { data: av } = await DB.from("avisos")
      .select("para, datos, clave_idem")
      .eq("pedido_id", p.id)
      .eq("tipo", "envio_corregido")
      .single();
    expect(av).toMatchObject({
      para: "clienta",
      datos: { auditoria_id: auditoriaId },
      clave_idem: `seg:${p.id}:envio_corregido:${auditoriaId}`,
    });
  }, 60_000);

  it("una corrección nueva descarta el envio_corregido que seguía pendiente", async () => {
    const p = await pedidoConToken();
    const r1 = await corregir(jefa, p.id, NUEVOS);
    const a1 = (r1.data as { auditoria_id: number }).auditoria_id;
    // Como con la tienda encendida: el primer aviso sigue pendiente.
    await consultaPg(
      "update public.avisos set descartado_en = null, ultimo_error = null where pedido_id = $1 and tipo = 'envio_corregido'",
      [p.id],
    );
    const r2 = await corregir(jefa, p.id, { ...NUEVOS, calle: "Calle Otra 5" });
    const a2 = (r2.data as { auditoria_id: number }).auditoria_id;
    const filas = await consultaPg<{ auditoria: number; descartado: boolean; ultimo_error: string | null }>(
      `select (datos->>'auditoria_id')::int as auditoria, descartado_en is not null as descartado, ultimo_error
         from public.avisos where pedido_id = $1 and tipo = 'envio_corregido' order by id`,
      [p.id],
    );
    expect(filas).toHaveLength(2);
    expect(filas[0]).toEqual({ auditoria: a1, descartado: true, ultimo_error: "reemplazado" });
    expect(filas[1].auditoria).toBe(a2);
  }, 60_000);

  it("se corrige en pendiente_pago, por_validar, pagado, preventa_anticipo y en_preparacion; ya no en enviado, en_reparto, entregado ni cancelado", async () => {
    const p = await pedidoConToken();
    let n = 0;
    for (const estado of ["pendiente_pago", "por_validar", "pagado", "preventa_anticipo", "en_preparacion"]) {
      await forzar(p.id, { estado });
      const r = await corregir(jefa, p.id, { ...NUEVOS, nombre_destinatario: `Ana ${++n}` });
      expect(r.error, `${estado}: ${r.error?.message}`).toBeNull();
      expect(r.data, estado).toMatchObject({ ok: true });
      expect(r.data, estado).not.toHaveProperty("sin_cambio");
    }
    for (const estado of ["enviado", "en_reparto", "entregado", "cancelado"]) {
      await forzar(p.id, { estado });
      const r = await corregir(jefa, p.id, { ...NUEVOS, nombre_destinatario: `Ana ${++n}` });
      expect(r.data, estado).toEqual({ ok: false, error: "ENTREGA_YA_NO_EDITABLE" });
    }
    expect(await correcciones(p.id)).toBe(5);
  }, 120_000);

  it("un mixto con lo de existencia ya enviado ya no se corrige; un pedido eliminado no existe", async () => {
    const m = await pedidoConToken({ tipo: "mixto" });
    await forzar(m.id, { estado: "preventa_anticipo", existenciaEnviada: true });
    expect((await corregir(jefa, m.id, NUEVOS)).data).toEqual({ ok: false, error: "ENTREGA_YA_NO_EDITABLE" });
    const e = await pedidoConToken();
    await forzar(e.id, { eliminado: true });
    expect((await corregir(jefa, e.id, NUEVOS)).error?.message ?? "").toContain("PEDIDO_INEXISTENTE");
  }, 90_000);

  it("rechaza la dirección incompleta, el teléfono que no es de México y el motivo corto o largo", async () => {
    const p = await pedidoConToken();
    const casos: [unknown, string, string][] = [
      [{ ...NUEVOS, calle: "   " }, MOTIVO, "DIRECCION_REQUERIDA"],
      [{ ...NUEVOS, ciudad: "" }, MOTIVO, "DIRECCION_REQUERIDA"],
      [{ ...NUEVOS, cp: "" }, MOTIVO, "DIRECCION_REQUERIDA"],
      [{ ...NUEVOS, nombre_destinatario: " " }, MOTIVO, "DIRECCION_REQUERIDA"],
      [[], MOTIVO, "DIRECCION_REQUERIDA"],
      [{ ...NUEVOS, telefono: "12345" }, MOTIVO, "TELEFONO_INVALIDO"],
      [{ ...NUEVOS, telefono: "1744555123" }, MOTIVO, "TELEFONO_INVALIDO"],
      [{ ...NUEVOS, telefono: "sin teléfono" }, MOTIVO, "TELEFONO_INVALIDO"],
      [NUEVOS, "abc", "MOTIVO_CORRECCION_INVALIDO"],
      [NUEVOS, "x".repeat(501), "MOTIVO_CORRECCION_INVALIDO"],
    ];
    for (const [datos, motivo, codigo] of casos) {
      const r = await corregir(jefa, p.id, datos, motivo);
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data, `${JSON.stringify(datos).slice(0, 60)} · ${motivo.slice(0, 10)}`).toEqual({
        ok: false,
        error: codigo,
      });
    }
    expect(await correcciones(p.id)).toBe(0);
  }, 90_000);

  it("en transferencia el teléfono vacío lo quita de los dos lugares", async () => {
    const p = await pedidoConToken();
    expect((await corregir(jefa, p.id, NUEVOS)).data).toMatchObject({ ok: true });
    expect((await corregir(jefa, p.id, { ...NUEVOS, telefono: "" })).data).toMatchObject({ ok: true });
    const [d] = await consultaPg<{ telefono: string | null; dir_tel: string | null }>(
      "select telefono, direccion_envio->>'telefono' as dir_tel from public.pedidos where id = $1",
      [p.id],
    );
    expect(d).toEqual({ telefono: null, dir_tel: null });
  }, 60_000);

  it("contra entrega: solo en Acapulco, con uno de los 4 puntos y con teléfono", async () => {
    const p = await pedidoConToken({ metodo: "contra_entrega" });
    expect((await corregir(jefa, p.id, { ...ACAPULCO, cp: "39000" })).data).toEqual({
      ok: false,
      error: "CONTRA_ENTREGA_FUERA_ZONA",
    });
    expect((await corregir(jefa, p.id, { ...ACAPULCO, punto_entrega: "Mi casa" })).data).toEqual({
      ok: false,
      error: "PUNTO_INVALIDO",
    });
    expect((await corregir(jefa, p.id, { ...ACAPULCO, punto_entrega: "" })).data).toEqual({
      ok: false,
      error: "PUNTO_INVALIDO",
    });
    expect((await corregir(jefa, p.id, { ...ACAPULCO, telefono: "" })).data).toEqual({
      ok: false,
      error: "TELEFONO_INVALIDO",
    });
    expect((await corregir(jefa, p.id, ACAPULCO)).data).toMatchObject({ ok: true });
    const [d] = await consultaPg<{ punto: string; cp: string; telefono: string }>(
      `select direccion_envio->>'punto_entrega' as punto, direccion_envio->>'cp' as cp, telefono
         from public.pedidos where id = $1`,
      [p.id],
    );
    expect(d).toEqual({ punto: "Galerías Diana", cp: "39350", telefono: "7445551234" });
  }, 60_000);

  it("con los mismos datos no cambia nada: sin_cambio, sin bitácora ni aviso nuevo", async () => {
    const p = await pedidoConToken();
    expect((await corregir(jefa, p.id, NUEVOS)).data).toMatchObject({ ok: true });
    const r = await corregir(jefa, p.id, { ...NUEVOS, telefono: "744-555-1234", calle: "  Av. Nueva 22 " });
    expect(r.data).toEqual({ ok: true, sin_cambio: true });
    expect(await correcciones(p.id)).toBe(1);
    expect((await tiposDeAviso(p.id)).filter((t) => t === "envio_corregido")).toHaveLength(1);
  }, 60_000);

  /** Los datos de entrega de hoy, como los pinta el formulario (el teléfono aparte). */
  const mismosDatos = async (pedidoId: string, telefono: string) => {
    const [{ d }] = await consultaPg<{ d: Record<string, string> }>(
      "select direccion_envio as d from public.pedidos where id = $1",
      [pedidoId],
    );
    return {
      nombre_destinatario: d.nombre_destinatario,
      calle: d.calle,
      ciudad: d.ciudad,
      estado: d.estado,
      cp: d.cp,
      telefono,
      punto_entrega: "",
    };
  };

  it("sin teléfono, con la dirección como la deja el checkout («telefono»: null): los mismos datos son sin_cambio", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      `update public.pedidos set direccion_envio = direccion_envio || '{"telefono": null}'::jsonb, telefono = null
        where id = $1`,
      [p.id],
    );
    const [antes] = await consultaPg<{ d: unknown }>("select direccion_envio as d from public.pedidos where id = $1", [
      p.id,
    ]);
    const r = await corregir(jefa, p.id, await mismosDatos(p.id, ""));
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toEqual({ ok: true, sin_cambio: true });
    expect(await correcciones(p.id)).toBe(0);
    expect(await tiposDeAviso(p.id)).not.toContain("envio_corregido");
    const [despues] = await consultaPg<{ d: unknown }>(
      "select direccion_envio as d from public.pedidos where id = $1",
      [p.id],
    );
    expect(despues.d).toEqual(antes.d);
  }, 60_000);

  it("una dirección sin la clave del teléfono y el teléfono en el pedido: el mismo es sin_cambio; quitarlo sí cambia", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      "update public.pedidos set direccion_envio = direccion_envio - 'telefono', telefono = '7445551234' where id = $1",
      [p.id],
    );
    const mismos = await mismosDatos(p.id, "744 555 1234");
    expect((await corregir(jefa, p.id, mismos)).data).toEqual({ ok: true, sin_cambio: true });
    expect(await correcciones(p.id)).toBe(0);
    expect(await tiposDeAviso(p.id)).not.toContain("envio_corregido");
    expect((await corregir(jefa, p.id, { ...mismos, telefono: "" })).data).toMatchObject({ ok: true });
    expect(await correcciones(p.id)).toBe(1);
    const [d] = await consultaPg<{ telefono: string | null }>("select telefono from public.pedidos where id = $1", [
      p.id,
    ]);
    expect(d.telefono).toBeNull();
  }, 60_000);

  it("con un teléfono en la dirección y otro en el pedido, guardar el del pedido sí cambia: los empareja", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      `update public.pedidos set direccion_envio = direccion_envio || '{"telefono": "7445550000"}'::jsonb,
              telefono = '7445551234' where id = $1`,
      [p.id],
    );
    const r = await corregir(jefa, p.id, await mismosDatos(p.id, "7445551234"));
    expect(r.data).toMatchObject({ ok: true });
    expect(r.data).not.toHaveProperty("sin_cambio");
    const [d] = await consultaPg<{ telefono: string | null; dir_tel: string | null }>(
      "select telefono, direccion_envio->>'telefono' as dir_tel from public.pedidos where id = $1",
      [p.id],
    );
    expect(d).toEqual({ telefono: "7445551234", dir_tel: "7445551234" });
  }, 60_000);
});
