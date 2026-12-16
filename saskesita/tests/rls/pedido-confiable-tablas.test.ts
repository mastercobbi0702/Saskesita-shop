/**
 * 3a · RLS de 0036 (spec pedido confiable §1.7 y §2.1; mapa §3.1.2).
 *
 * - Tablas nuevas: nadie escribe directo; solo se lee lo que pide su política.
 * - pagos, pedido_items, saldos_a_favor, comprobantes y movimientos_inventario
 *   pasan a solo SELECT para el personal (la tienda web no les escribe directo).
 * - Bucket privado `reembolsos`: solo la administradora lee; nadie sube directo.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  conComprobante,
  consultaPg,
  crearPedidoPrueba,
  rpcComoPersonal,
  type PedidoPrueba,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

const SIN_LECTURA = ["pedido_accesos", "codigos_acceso", "avisos_disparos", "compensacion_renglones"];
const LEE_PERSONAL = ["avisos", "devoluciones", "dias_inhabiles"];
const LEE_ADMINISTRADORA = ["procesos_incidencias", "compensaciones", "compensacion_cuentas"];
const RUTA_REEMBOLSO = `${MARCA}/reembolso-prueba.pdf`;

describe.skipIf(!HAY_DB)("3a · RLS de las tablas de 0036", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let clienta: UsuarioPrueba;
  let pedido: PedidoPrueba;
  let avisoId: number;
  let compensacionId: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    clienta = await crearUsuario();
    pedido = await crearPedidoPrueba({ cliente: clienta });
    await conComprobante(pedido.pagoId);
    const v = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pedido.pagoId, aprobar: true });
    expect(v.error, v.error?.message).toBeNull();

    const a = await admin()
      .from("avisos")
      .insert({
        pedido_id: pedido.id,
        tipo: "prueba_rls",
        para: "clienta",
        clave_idem: `${MARCA}-rls-${pedido.id}`,
        caduca_en: new Date(Date.now() + 3_600_000).toISOString(),
      })
      .select("id")
      .single();
    expect(a.error, a.error?.message).toBeNull();
    avisoId = a.data!.id as number;

    const k = await admin()
      .from("compensaciones")
      .insert({
        pedido_id: pedido.id,
        causa: "cancelacion_con_pago",
        opciones: ["reembolso", "credito"],
        monto_de_pago: 1,
      })
      .select("id")
      .single();
    expect(k.error, k.error?.message).toBeNull();
    compensacionId = k.data!.id as string;

    const subida = await admin()
      .storage.from("reembolsos")
      .upload(RUTA_REEMBOLSO, new Blob(["%PDF-1.4 prueba"], { type: "application/pdf" }), {
        contentType: "application/pdf",
        upsert: true,
      });
    expect(subida.error, subida.error?.message).toBeNull();
  }, 120_000);

  afterAll(async () => {
    await admin().storage.from("reembolsos").remove([RUTA_REEMBOLSO]);
    await limpiarTodo();
  }, 120_000);

  it("anon no lee ninguna tabla nueva, salvo terminos_versiones", async () => {
    for (const t of [...SIN_LECTURA, ...LEE_PERSONAL, ...LEE_ADMINISTRADORA]) {
      const r = await anonimo().from(t).select("*").limit(1);
      expect(r.error, t).not.toBeNull();
    }
    const t = await anonimo().from("terminos_versiones").select("version").limit(1);
    expect(t.error, t.error?.message).toBeNull();
  });

  it("la clienta no lee las tablas internas y en las demás no ve nada", async () => {
    for (const t of SIN_LECTURA) {
      const r = await clienta.sb.from(t).select("*").limit(1);
      expect(r.error, t).not.toBeNull();
    }
    for (const t of [...LEE_PERSONAL, ...LEE_ADMINISTRADORA]) {
      const r = await clienta.sb.from(t).select("*").limit(1);
      expect(r.error, `${t}: ${r.error?.message}`).toBeNull();
      expect(r.data, t).toEqual([]);
    }
  });

  it("avisos: administradora y auxiliar los ven; almacén y la clienta, no", async () => {
    const ve = async (u: UsuarioPrueba) =>
      ((await u.sb.from("avisos").select("id").eq("id", avisoId)).data ?? []).length;
    expect(await ve(jefa)).toBe(1);
    expect(await ve(aux)).toBe(1);
    expect(await ve(almacen)).toBe(0);
    expect(await ve(clienta)).toBe(0);
  });

  it("compensaciones: solo la administradora", async () => {
    const ve = async (u: UsuarioPrueba) =>
      ((await u.sb.from("compensaciones").select("id").eq("id", compensacionId)).data ?? []).length;
    expect(await ve(jefa)).toBe(1);
    expect(await ve(aux)).toBe(0);
  });

  it("nadie escribe directo en las tablas nuevas, ni la administradora", async () => {
    const ins = await jefa.sb
      .from("avisos")
      .insert({ tipo: "x", para: "tienda", caduca_en: new Date().toISOString() });
    expect(ins.error).not.toBeNull();
    const upd = await jefa.sb.from("compensaciones").update({ nota: "x" }).eq("id", compensacionId);
    expect(upd.error).not.toBeNull();
    const dia = await jefa.sb.from("dias_inhabiles").insert({ fecha: "2029-03-07", motivo: `${MARCA}-x` });
    expect(dia.error).not.toBeNull();
  });

  it("las 5 políticas de §1.7 quedan solo de SELECT", async () => {
    const pol = await consultaPg<{ policyname: string; cmd: string }>(
      `select policyname, cmd from pg_policies where schemaname = 'public'
        and policyname in ('pagos_admin_all','pedido_items_admin_all','saldos_a_favor_admin_all',
                           'comprobantes_admin_all','movimientos_inventario_admin_all')
        order by policyname`,
    );
    expect(pol.map((p) => p.cmd)).toEqual(["SELECT", "SELECT", "SELECT", "SELECT", "SELECT"]);

    const conf = await consultaPg<{ policyname: string; cmd: string; qual: string }>(
      `select policyname, cmd, qual from pg_policies where schemaname = 'public'
        and tablename = 'configuracion' and policyname like 'configuracion_%a%'
        and policyname not in ('configuracion_select_legales_publicos', 'configuracion_select_portada_publica')
        order by policyname`,
    );
    expect(conf.map((p) => [p.policyname, p.cmd])).toEqual([
      ["configuracion_admin_all", "SELECT"],
      ["configuracion_escribe_administradora", "ALL"],
    ]);
    expect(conf[1].qual).toMatch(/es_administradora/);

    const lee = await jefa.sb.from("pagos").select("id").eq("pedido_id", pedido.id);
    expect(lee.data?.length).toBe(1);

    const pago = await jefa.sb
      .from("pagos")
      .insert({ pedido_id: pedido.id, tipo: "transferencia_manual", monto: 1, concepto: "saldo" });
    expect(pago.error).not.toBeNull();

    const renglon = await jefa.sb
      .from("pedido_items")
      .update({ cantidad: 9 })
      .eq("pedido_id", pedido.id)
      .select("id");
    expect(renglon.data ?? []).toEqual([]);
    const [cant] = await consultaPg<{ cantidad: number }>(
      "select cantidad from public.pedido_items where pedido_id = $1",
      [pedido.id],
    );
    expect(cant.cantidad).toBe(1);

    const saldo = await jefa.sb
      .from("saldos_a_favor")
      .insert({ cliente_id: clienta.clienteId, monto: 5, origen: "otro" });
    expect(saldo.error).not.toBeNull();

    const mov = await jefa.sb
      .from("movimientos_inventario")
      .insert({ variante_id: pedido.varianteId, delta: 1, motivo: "ajuste" });
    expect(mov.error).not.toBeNull();
  });

  it("bucket reembolsos: privado de 5 MB; solo la administradora lee y nadie sube directo", async () => {
    const [b] = await consultaPg<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'reembolsos'",
    );
    expect(b.public).toBe(false);
    expect(Number(b.file_size_limit)).toBe(5_242_880);
    expect([...b.allowed_mime_types].sort()).toEqual(
      ["application/pdf", "image/jpeg", "image/png", "image/webp"],
    );

    const firmada = await jefa.sb.storage.from("reembolsos").createSignedUrl(RUTA_REEMBOLSO, 60);
    expect(firmada.error, firmada.error?.message).toBeNull();
    const ajena = await aux.sb.storage.from("reembolsos").createSignedUrl(RUTA_REEMBOLSO, 60);
    expect(ajena.error).not.toBeNull();
    const sube = await jefa.sb.storage
      .from("reembolsos")
      .upload(`${MARCA}/directo.pdf`, new Blob(["%PDF-1.4"], { type: "application/pdf" }), {
        contentType: "application/pdf",
      });
    expect(sube.error).not.toBeNull();
  });
});
