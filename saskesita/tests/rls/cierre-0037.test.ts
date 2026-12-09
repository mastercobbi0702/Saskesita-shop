/**
 * 3k · Después de la 0037 (spec pedido confiable §2.3; §12 «RLS»):
 *  - authenticated ya no ejecuta validar_pago, validar_pago_saldo, cancelar_pedido
 *    ni registrar_pago_efectivo (el panel usa sus envoltorios con rol);
 *  - almacén no lee comprobantes en Storage; administradora y auxiliar sí;
 *  - la escritura directa ya no regresa en_reparto → enviado, ni con la tienda apagada.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { conComprobante, consultaPg, crearPedidoPrueba } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const SIN_PERMISO = /permission denied for function/;

describe.skipIf(!credencialesPresentes())("RLS · cierre 0037", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  const ruta = `${MARCA}/cierre-0037/comprobante.png`;

  beforeAll(async () => {
    [jefa, aux, almacen] = await Promise.all([crearAdmin(), crearAdmin("auxiliar"), crearAdmin("almacen")]);
    const { error } = await admin()
      .storage.from("comprobantes")
      .upload(ruta, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), { contentType: "image/png" });
    expect(error, error?.message).toBeNull();
  }, 60_000);

  afterAll(async () => {
    await admin().storage.from("comprobantes").remove([ruta]);
    await limpiarTodo();
  }, 60_000);

  it.each([
    ["validar_pago", { p_pago_id: "00000000-0000-0000-0000-000000000000", aprobar: true }],
    ["validar_pago_saldo", { p_pago_id: "00000000-0000-0000-0000-000000000000", aprobar: true }],
    ["cancelar_pedido", { p_pedido_id: "00000000-0000-0000-0000-000000000000", p_motivo: "x" }],
    ["registrar_pago_efectivo", { p_pedido_id: "00000000-0000-0000-0000-000000000000" }],
  ])("la administradora ya no ejecuta %s directo", async (fn, args) => {
    const { error } = await jefa.sb.rpc(fn, args);
    expect(error?.message ?? "").toMatch(SIN_PERMISO);
  });

  it("almacén no firma comprobantes; administradora y auxiliar sí", async () => {
    const intento = await almacen.sb.storage.from("comprobantes").createSignedUrl(ruta, 60);
    expect(intento.data?.signedUrl ?? null).toBeNull();
    for (const quien of [jefa, aux]) {
      const ok = await quien.sb.storage.from("comprobantes").createSignedUrl(ruta, 60);
      expect(ok.error, ok.error?.message).toBeNull();
      expect(ok.data?.signedUrl).toBeTruthy();
    }
  });

  it("la escritura directa ya no regresa en_reparto → enviado, aunque la tienda esté apagada", async () => {
    const [cfg] = await consultaPg<{ activo: boolean }>(
      "select coalesce((valor ->> 'activo')::boolean, false) as activo from public.configuracion where clave = 'pedido_confiable'",
    );
    expect(cfg.activo).toBe(false);
    const p = await crearPedidoPrueba();
    const comp = await conComprobante(p.pagoId);
    const [g] = await consultaPg<{ monto: string }>("select monto from public.pagos where id = $1", [p.pagoId]);
    const aprobado = await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: [comp],
      p_monto_recibido: Number(g.monto),
      p_referencia: `${MARCA}-cierre-${p.pagoId.slice(0, 8)}`,
    });
    expect(aprobado.error, aprobado.error?.message).toBeNull();
    for (const paso of [
      { estado: "en_preparacion" },
      { estado: "enviado", paqueteria: "estafeta", guia_tracking: "GUIA-0037" },
      { estado: "en_reparto" },
    ]) {
      const r = await aux.sb.from("pedidos").update(paso).eq("id", p.id);
      expect(r.error, `${JSON.stringify(paso)}: ${r.error?.message}`).toBeNull();
    }
    const atras = await aux.sb.from("pedidos").update({ estado: "enviado", guia_tracking: "GUIA-0037-B" }).eq("id", p.id);
    expect(atras.error?.message ?? "").toMatch(/TRANSICION_SOLO_POR_RPC/);
  });
});
