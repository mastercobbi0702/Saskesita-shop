/**
 * 3d · D10: la tarjeta del mixto atrasado en «Mi pedido» (A.1.1). Lee mi_pedido
 * (3c) con el token del checkout, como lo hará la tienda web (3g).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { revertido, rondaDe, sql, type Fila } from "../helpers/pedido-y-pago";
import { atrasar, datos, permisos, preventaVerificada, type PedidoPreventa } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("3d · «Mi pedido» del mixto atrasado (0036 §D10)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const mixtoDe = async (p: PedidoPreventa) =>
    datos<Fila>(await DB.rpc("mi_pedido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }))
      .mixto_atrasado as Fila | null;
  const mixto = () => preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);

  it("null si no está atrasado o si no es mixto", async () => {
    const p = await mixto();
    expect(await mixtoDe(p)).toBeNull();
    const solo = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    await atrasar(solo.itemIds, 1);
    expect(await mixtoDe(solo)).toBeNull();
  });

  it("atrasado: el costo del envío extra y sin cargo; luego el cargo pendiente, pagado y, ya enviado, nada", async () => {
    const p = await mixto();
    await atrasar([p.itemIds[1]], 1);
    expect(await mixtoDe(p)).toEqual({ costo_envio_extra: 200, cargo: null });

    const cargo = datos<Fila>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    ).pago_id as string;
    expect(await mixtoDe(p)).toMatchObject({ cargo: { monto: 200, estado: "pendiente" } });

    await conComprobante(cargo);
    datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: cargo,
        p_comprobante_ids: await rondaDe(cargo),
        p_monto_recibido: 200,
        p_referencia: `${MARCA}-mi-pedido-mixto`,
      }),
    );
    expect(await mixtoDe(p)).toMatchObject({ cargo: { estado: "aprobado" } });

    datos(
      await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA778899" }),
    );
    expect(await mixtoDe(p)).toBeNull();
  });

  it("con la variante de respaldo (la tienda absorbe el envío), el costo es 0", async () => {
    const p = await mixto();
    await atrasar([p.itemIds[1]], 1);

    const r = await revertido(async (c) => {
      await c.query(
        `update public.configuracion set valor = jsonb_set(valor, '{envio_extra_lo_paga_clienta}', 'false'::jsonb)
          where clave = 'plazos'`,
      );
      return (await c.query<{ r: Fila }>("select public._mi_pedido_mixto($1) as r", [p.id])).rows[0].r;
    });

    expect(r).toEqual({ costo_envio_extra: 0, cargo: null });
  });

  it("sigue siendo stable y nadie la ejecuta directo", async () => {
    const [f] = await sql<{ v: string }>("select provolatile as v from pg_proc where oid = 'public._mi_pedido_mixto(uuid)'::regprocedure");
    expect(f.v).toBe("s");
    expect(await permisos("public._mi_pedido_mixto(uuid)")).toEqual({
      anon: false,
      authenticated: false,
      service_role: false,
    });
  });
});
