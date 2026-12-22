/**
 * Helpers de los e2e de «Reembolsos y créditos» (3j): siembran por RPC lo que
 * dejaría el panel (pedido pagado y cancelado con compensación, elección por
 * WhatsApp, pedido entregado y propuesta de retraso). Sin vitest: los usa Playwright
 * (y también `tests/integracion/cambiar-a-saldo.test.ts`, B4 T7).
 */
import { MARCA } from "./entorno";
import { admin, type UsuarioPrueba } from "./clientes";
import { aprobarPorRpc } from "./panel-cobro";
import { pedir, sql, type PedidoCreado } from "./pedido-y-pago";
import { crearVariante } from "./siembra";

export const CLABE_PRUEBA = "012180001234567899";
let n = 0;

function correo(): string {
  return `${MARCA}-e2e3j-${n++}@saskesita.test`;
}

/** `clienta`: el pedido queda a su cuenta (crear_pedido como servidor con `auth_uid`); si no, de invitada. */
async function pagado(jefa: UsuarioPrueba, precio: number, clienta?: UsuarioPrueba): Promise<PedidoCreado> {
  const v = await crearVariante({ precio, stock: 3 });
  const items = [{ variante_id: v.varianteId, cantidad: 1 }];
  const p = clienta
    ? await pedir(items, { email: clienta.email, cp: "39300", sb: admin(), extra: { auth_uid: clienta.userId } })
    : await pedir(items, { email: correo(), cp: "39300" });
  await aprobarPorRpc(jefa, p);
  return p;
}

/**
 * Pedido pagado que la tienda cancela: compensación `cancelacion_con_pago` en `esperando_eleccion`.
 * Con `clienta`, el pedido es de su cuenta (B4 T7: el saldo a favor se emite al momento).
 */
export async function compensacionEsperando(
  jefa: UsuarioPrueba,
  precio = 410,
  clienta?: UsuarioPrueba,
): Promise<{ p: PedidoCreado; compensacionId: string }> {
  const p = await pagado(jefa, precio, clienta);
  const r = await jefa.sb.rpc("cancelar_pedido_panel", {
    p_pedido_id: p.id,
    // CAUSA_PRUEBA de compensaciones.ts (B4 T3); aquí no se importa porque ese archivo trae vitest.
    p_motivo: "danada_antes_envio",
    p_destino: "ofrecer_eleccion",
  });
  const id = (r.data as { compensacion_id?: string } | null)?.compensacion_id;
  if (r.error || !id) throw new Error(`cancelar_pedido_panel: ${r.error?.message ?? JSON.stringify(r.data)}`);
  return { p, compensacionId: id };
}

/** La clienta eligió reembolso por WhatsApp; la prueba recorre la espera de 24 h (§3.6). */
export async function aPorTransferir(jefa: UsuarioPrueba, compensacionId: string): Promise<void> {
  const r = await jefa.sb.rpc("registrar_eleccion_compensacion", {
    p_id: compensacionId,
    p_opcion: "reembolso",
    p_clabe: CLABE_PRUEBA,
    p_titular: "Ana Pérez",
    p_banco: "BBVA",
    p_telefono_coincide: true,
    p_nota: "Lo pidió por WhatsApp (e2e 3j)",
  });
  if (r.error || (r.data as { ok?: boolean } | null)?.ok === false) {
    throw new Error(`registrar_eleccion: ${r.error?.message ?? JSON.stringify(r.data)}`);
  }
  await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [
    compensacionId,
  ]);
}

/** Pedido pagado, enviado y entregado hace una hora (logística directa, sin la matriz). */
export async function pedidoEntregado(jefa: UsuarioPrueba, precio = 380): Promise<PedidoCreado> {
  const p = await pagado(jefa, precio);
  await sql("update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-3J' where id = $1", [p.id]);
  // La compra fue un mes antes de la entrega: lo que la dueña registra después (la hora del mensaje
  // o del reclamo) no puede ser anterior a ella (B7-ter T1, D-a).
  await sql(
    `update public.pedidos
        set estado = 'entregado', entregado_en = now() - interval '1 hour', creado_en = now() - interval '30 days'
      where id = $1`,
    [p.id],
  );
  return p;
}

/** Preventa con anticipo aprobado y una propuesta de retraso recién nacida (COH-15). */
export async function propuestaRetraso(jefa: UsuarioPrueba): Promise<{ p: PedidoCreado; compensacionId: string }> {
  const fecha = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);
  const v = await crearVariante({ precio: 900, stock: 5, esPreventa: true, anticipoPct: 50, fechaEstimada: fecha });
  const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: correo(), cp: "39300" });
  await aprobarPorRpc(jefa, p);
  const [{ id }] = await sql<{ id: string }>(
    `select public._crear_compensacion(
              pe.id, 'retraso', array['reembolso','credito','esperar'],
              coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                         where g.pedido_id = pe.id and g.estado = 'aprobado'), 0),
              0, null, array(select pi.id from public.pedido_items pi where pi.pedido_id = pe.id),
              'propuesta', 'Propuesta de prueba (e2e 3j)') as id
       from public.pedidos pe where pe.id = $1`,
    [p.id],
  );
  await sql("update public.compensaciones set propuesta_en = now() where id = $1", [id]);
  return { p, compensacionId: id };
}
