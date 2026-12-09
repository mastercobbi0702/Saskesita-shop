/**
 * Fase 3c · Panel: reenviar el enlace y corregir el correo (0036 §C).
 *
 * reenviar_enlace_pedido [administradora, auxiliar] y corregir_correo_pedido
 * [administradora]. Corregir revoca los enlaces, deja constancia del correo
 * anterior en la bitácora (para que 3f le avise) y encola un enlace nuevo.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  consultaPg,
  pedidoConToken,
  rpcServidor,
  tiposDeAviso,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

const abrir = (token: string) =>
  rpcServidor<{ numero: string } | null>("abrir_acceso", { p_token: token });

describe.skipIf(!HAY_DB)("Panel: enlaces y correo del pedido (0036 §C)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("la auxiliar reenvía el enlace sin revocar: el anterior sigue abriendo y se encola enlace_pedido", async () => {
    const p = await pedidoConToken();
    const r = await aux.sb.rpc("reenviar_enlace_pedido", { p_pedido_id: p.id, p_revocar: false });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, revocados: 0 });
    expect((await abrir(p.token))?.numero).toBe(p.numero);
    expect(await tiposDeAviso(p.id)).toContain("enlace_pedido");
  }, 60_000);

  it("con p_revocar el enlace anterior deja de abrir", async () => {
    const p = await pedidoConToken();
    const r = await jefa.sb.rpc("reenviar_enlace_pedido", { p_pedido_id: p.id, p_revocar: true });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, revocados: 1 });
    expect(await abrir(p.token)).toBeNull();
  }, 60_000);

  it("almacén no puede reenviar; un pedido inexistente da PEDIDO_INEXISTENTE", async () => {
    const p = await pedidoConToken();
    const r = await almacen.sb.rpc("reenviar_enlace_pedido", { p_pedido_id: p.id, p_revocar: false });
    expect(r.error?.message ?? "").toContain("ROL_INSUFICIENTE");
    const r2 = await jefa.sb.rpc("reenviar_enlace_pedido", {
      p_pedido_id: "00000000-0000-0000-0000-000000000000",
      p_revocar: false,
    });
    expect(r2.error?.message ?? "").toContain("PEDIDO_INEXISTENTE");
  }, 60_000);

  it("corregir el correo cambia pedidos.email, revoca enlaces y deja el anterior en la bitácora", async () => {
    const p = await pedidoConToken();
    const nuevo = `${MARCA}-corregido@saskesita.test`;
    const r = await jefa.sb.rpc("corregir_correo_pedido", {
      p_pedido_id: p.id,
      p_email: `  ${nuevo.toUpperCase()} `,
      p_motivo: "La clienta escribió mal su correo",
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true });

    const { data: ped } = await DB.from("pedidos").select("email").eq("id", p.id).single();
    expect(ped?.email).toBe(nuevo);
    expect(await abrir(p.token)).toBeNull();
    // Ningún aviso pendiente de la clienta conserva el render (y el destinatario) viejo.
    const { data: congelados } = await DB.from("avisos")
      .select("id")
      .eq("pedido_id", p.id)
      .eq("para", "clienta")
      .is("enviado_en", null)
      .is("descartado_en", null)
      .not("render", "is", null);
    expect(congelados ?? []).toHaveLength(0);

    const { data: av } = await DB.from("avisos")
      .select("datos")
      .eq("pedido_id", p.id)
      .eq("tipo", "correo_corregido")
      .single();
    const auditoriaId = (av?.datos as { auditoria_id: number }).auditoria_id;
    const { data: au } = await DB.from("auditoria_pedidos")
      .select("accion, datos_antes, datos_despues")
      .eq("id", auditoriaId)
      .single();
    expect(au).toMatchObject({
      accion: "CORREGIR_CORREO",
      datos_antes: { email: p.email },
      datos_despues: { email: nuevo, motivo: "La clienta escribió mal su correo" },
    });
    expect(await tiposDeAviso(p.id)).toContain("enlace_pedido");
  }, 60_000);

  it("corregir el correo invalida el código de recuperación pendiente (iba al buzón equivocado)", async () => {
    const p = await pedidoConToken();
    const s = await rpcServidor<{ enviar: boolean; codigo: string }>("solicitar_codigo", {
      p_numero: p.numero,
      p_email: p.email,
    });
    expect(s.enviar).toBe(true);
    const r = await jefa.sb.rpc("corregir_correo_pedido", {
      p_pedido_id: p.id,
      p_email: `${MARCA}-codigo@saskesita.test`,
      p_motivo: "La clienta escribió mal su correo",
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(
      await rpcServidor("canjear_codigo", { p_numero: p.numero, p_codigo: s.codigo }),
    ).toEqual({ ok: false, error: "CODIGO_INVALIDO" });
  }, 60_000);

  it("solo la administradora corrige; correo o motivo inválidos se rechazan; el mismo correo no cambia nada", async () => {
    const p = await pedidoConToken();
    const rAux = await aux.sb.rpc("corregir_correo_pedido", {
      p_pedido_id: p.id,
      p_email: `${MARCA}-x@saskesita.test`,
      p_motivo: "Motivo suficiente",
    });
    expect(rAux.error?.message ?? "").toContain("ROL_INSUFICIENTE");

    const malo = await jefa.sb.rpc("corregir_correo_pedido", {
      p_pedido_id: p.id,
      p_email: "sin-arroba.mx",
      p_motivo: "Motivo suficiente",
    });
    expect(malo.data).toEqual({ ok: false, error: "CORREO_INVALIDO" });

    const corto = await jefa.sb.rpc("corregir_correo_pedido", {
      p_pedido_id: p.id,
      p_email: `${MARCA}-y@saskesita.test`,
      p_motivo: "no",
    });
    expect(corto.data).toEqual({ ok: false, error: "MOTIVO_INVALIDO" });

    const igual = await jefa.sb.rpc("corregir_correo_pedido", {
      p_pedido_id: p.id,
      p_email: p.email,
      p_motivo: "Motivo suficiente",
    });
    expect(igual.data).toEqual({ ok: true, sin_cambio: true });
    expect((await abrir(p.token))?.numero, "no revoca si no cambia").toBe(p.numero);
  }, 60_000);

  // H11: con la tienda apagada todo aviso nace descartado y la prueba de arriba es vacía;
  // aquí se siembran avisos pendientes con render para ejercitar de verdad el `render = null`.
  it("corregir el correo borra el render de los avisos pendientes de la clienta y no toca los de la tienda", async () => {
    const p = await pedidoConToken();
    const sembrar = async (para: "clienta" | "tienda") =>
      (
        await consultaPg<{ id: string }>(
          `insert into public.avisos (pedido_id, tipo, para, render, caduca_en)
           values ($1, 'prueba_render', $2, '{"asunto":"marcador"}'::jsonb, now() + interval '1 day')
           returning id`,
          [p.id, para],
        )
      )[0].id;
    const idClienta = await sembrar("clienta");
    const idTienda = await sembrar("tienda");

    const r = await jefa.sb.rpc("corregir_correo_pedido", {
      p_pedido_id: p.id,
      p_email: `${MARCA}-render@saskesita.test`,
      p_motivo: "La clienta escribió mal su correo",
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true });

    const { data } = await DB.from("avisos").select("id, render").in("id", [idClienta, idTienda]);
    const porId = new Map((data ?? []).map((a) => [String(a.id), a.render]));
    expect(porId.get(String(idClienta)), "el de la clienta se vuelve a armar").toBeNull();
    expect(porId.get(String(idTienda)), "el de la tienda no cambia").toEqual({ asunto: "marcador" });
  }, 60_000);
});
