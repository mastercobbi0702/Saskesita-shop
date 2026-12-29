/**
 * B7-bis T6 · Postventa y dinero por el panel, de la pantalla a la base (área 5 de la matriz):
 *  - F1/3 y P4/4 · con saldo de preventa sin liquidar no se prepara ni se envía: la pantalla no
 *    ofrece los botones, la base rechaza el cambio directo y, si el pedido llegara a «pagado» con
 *    saldo, la acción del panel lo dice y no cambia nada.
 *  - F4/5 · la tienda cancela un pedido pagado con «Reembolso a su cuenta (ya lo eligió)»: la CLABE
 *    se guarda aparte y el reembolso espera 24 h para transferirse.
 *  - F4/6 · la tienda cancela con «Ya se resolvió fuera de la tienda web» y su referencia: queda
 *    transferido por lo que pagó.
 *  - F5/7 · contra entrega: la clienta eligió efectivo por WhatsApp y la dueña marca que se lo
 *    entregó en un punto de Acapulco, con fecha y nota.
 *  - F5/10 y F5/16 · «Créditos pendientes de cuenta»: cancelar la compensación abierta; el dinero
 *    vuelve a «Por atender», desde donde se ofrece otra vez. Una transferida ya no se cancela.
 *  - F6/4 · «Registrar que la mandó» con la guía de regreso y luego recibida por paquetería.
 *  - F6/7 · devolución entregada en persona en un punto de Acapulco.
 *  - F6/8 · devolución de algunas piezas (se eligen en el registro) y después el resto, sin
 *    compensar dos veces.
 *  - F9/2 · rechazo con «Falta dinero» en la revisión rápida: dice cuánto falta, no gasta un intento
 *    y el correo y «Mi pedido» lo dicen igual.
 * Proyecto `dinero` con la sesión de la administradora (auth.setup); lo demás se prepara por la BD
 * con `jefa` (crearAdmin). También corre en la pasada con la tienda encendida (`TIENDA_ENCENDIDA=1`).
 * Cada prueba usa sus propios productos y pedidos (MARCA); «Por atender» toma el candado exclusivo
 * de la configuración porque necesita la fecha de encendido (`pedido_confiable.activado_en`).
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearPreventaProducto, verificar } from "./helpers/fila";
import { adjuntarArchivo, aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1 } from "./helpers/panel-cobro";
import { borrarSubidasDePrueba, consultaPg } from "./helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { aPorTransferir, CLABE_PRUEBA, compensacionEsperando } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";
import { horaLocal, ir, mxn } from "./helpers/simulacion";
import { PLANTILLAS } from "../src/lib/avisos/plantillas";
import type { Render } from "../src/lib/avisos/plantillas/componer";
import { PUNTOS_ENTREGA_ACAPULCO } from "../src/lib/constantes";

test.use({ storageState: ESTADO_SESION });

const ENVIO = 200; // Estafeta, asegurarConfig()
const ERROR_SALDO = "No se puede enviar: hay saldo de preventa pendiente de liquidar.";

/** Una RPC de preparación que debe salir bien (también las que responden `{ ok: false }`). */
function ok<T = unknown>(r: { data: unknown; error: { message: string } | null }, que: string): T {
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  if ((r.data as { ok?: boolean } | null)?.ok === false) throw new Error(`${que}: ${JSON.stringify(r.data)}`);
  return r.data as T;
}

/** Abre un formulario: reintenta el clic si cae antes de hidratar (el campo solo sale ya hidratado). */
async function abrir(zona: Locator, boton: Locator, campo: string): Promise<void> {
  await expect(async () => {
    if (!(await zona.getByLabel(campo).isVisible())) await boton.click({ timeout: 2_000 });
    await expect(zona.getByLabel(campo)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/** Acepta el diálogo de confirmación del panel y devuelve su texto. */
async function confirmarDialogo(page: Page): Promise<string> {
  const dialogo = page.locator("dialog[data-confirmacion][open]");
  await expect(dialogo).toBeVisible();
  const texto = (await dialogo.textContent()) ?? "";
  await dialogo.locator("[data-confirmar]").click();
  return texto;
}

/** Lo aprobado de un pedido (lo que pagó). */
async function pagadoDe(pedidoId: string): Promise<number> {
  const [r] = await consultaPg<{ n: number }>(
    `select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0)::float8 as n
       from public.pagos g where g.pedido_id = $1 and g.estado = 'aprobado'`,
    [pedidoId],
  );
  return r.n;
}

interface CompLeida {
  id: string;
  causa: string;
  estado: string;
  opcion: string | null;
  medio: string | null;
  pago: number;
  transferir: number | null;
  referencia: string | null;
  punto: string | null;
}

async function compensaciones(pedidoId: string): Promise<CompLeida[]> {
  return consultaPg<CompLeida>(
    `select id, causa::text as causa, estado::text as estado, opcion_elegida::text as opcion,
            medio_devolucion::text as medio, monto_de_pago::float8 as pago,
            monto_transferir::float8 as transferir, referencia, punto_entrega as punto
       from public.compensaciones where pedido_id = $1 and causa <> 'bonificacion'
      order by creado_en, id`,
    [pedidoId],
  );
}

const estadoDe = async (pedidoId: string) =>
  (await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [pedidoId]))[0]
    .estado;

test.describe("E2E · B7-bis T6: postventa y dinero por el panel (área 5)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  const subidos: string[] = [];

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await borrarSubidasDePrueba(subidos);
    await limpiarTodo();
  });

  /** Pedido pagado por transferencia (comprobante aprobado por la vía del panel); `antes`: el inventario antes de pedir. */
  async function pagado(
    precio: number,
  ): Promise<{ p: PedidoCreado; varianteId: string; antes: { stock_actual: number; stock_reservado: number } }> {
    const v = await crearVariante({ precio, stock: 3 });
    const antes = await inventarioDe(v.varianteId);
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, p);
    return { p, varianteId: v.varianteId, antes };
  }

  /**
   * Comprado ayer, pagado, enviado y entregado hace una hora, con sus renglones (precios) en orden.
   * B7-ter T1 (D-a): las fechas que captura la dueña no pueden ser de antes de la compra.
   */
  async function entregado(precios: number[]): Promise<{ p: PedidoCreado; varianteIds: string[] }> {
    const varianteIds: string[] = [];
    for (const precio of precios) varianteIds.push((await crearVariante({ precio, stock: 3 })).varianteId);
    const p = await pedir(varianteIds.map((variante_id) => ({ variante_id, cantidad: 1 })));
    await aprobarPorRpc(jefa, p);
    await consultaPg("update public.pedidos set estado = 'enviado', paqueteria = 'estafeta', guia_tracking = $2 where id = $1", [
      p.id,
      `${MARCA}-GUIA`,
    ]);
    await consultaPg("update public.pedidos set estado = 'entregado', entregado_en = now() - interval '1 hour' where id = $1", [
      p.id,
    ]);
    await consultaPg("update public.pedidos set creado_en = creado_en - interval '1 day' where id = $1", [p.id]);
    return { p, varianteIds };
  }

  /** La clienta pidió devolverlo por WhatsApp (todo el pedido o esas piezas). */
  async function devolucionRegistrada(p: PedidoCreado, itemIds: string[] | null = null): Promise<string> {
    const r = await jefa.sb.rpc("registrar_devolucion_panel", {
      p_pedido_id: p.id,
      p_tipo: "revocacion",
      p_origen: "whatsapp",
      p_avisado_en: new Date(Date.now() - 30 * 60_000).toISOString(),
      p_item_ids: itemIds,
      p_nota: "Quiere devolverlo (e2e B7-bis T6)",
    });
    ok(r, "registrar_devolucion_panel");
    const [d] = await consultaPg<{ id: string }>(
      "select id from public.devoluciones where pedido_id = $1 order by solicitada_en desc, id desc limit 1",
      [p.id],
    );
    return d.id;
  }

  test("con saldo de preventa sin liquidar no deja preparar ni enviar: la pantalla, la base y la acción (F1/3, P4/4)", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    // Mixto: existencia $300 + preventa $1000 al 50 %; el anticipo se aprobó y la pieza ya llegó.
    const ex = await crearVariante({ precio: 300, stock: 2 });
    const pv = await crearPreventaProducto({ stock: 1 });
    const p = await pedir([
      { variante_id: ex.varianteId, cantidad: 1 },
      { variante_id: pv.varianteId, cantidad: 1 },
    ]);
    await verificar(jefa, p);
    ok(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }), "registrar_llegada");
    const [{ saldo }] = await consultaPg<{ saldo: number }>(
      "select sum(saldo_monto)::float8 as saldo from public.pedido_items where pedido_id = $1 and es_preventa",
      [p.id],
    );
    expect(saldo, "el saldo de la preventa sigue por pagar").toBe(500);
    expect(await estadoDe(p.id)).toBe("preventa_anticipo");

    const acciones = page.locator("section").filter({ has: page.getByRole("heading", { name: "Acciones", exact: true }) });
    await test.step("la pantalla no ofrece preparar ni enviar", async () => {
      await ir(page, `/panel/pedidos/${p.id}`);
      await expect(acciones.getByText("No hay avances de estado disponibles ahora mismo.")).toBeVisible();
      await expect(acciones.getByRole("button", { name: /En preparación/ })).toHaveCount(0);
      await expect(acciones.getByRole("button", { name: /Marcar como enviado/ })).toHaveCount(0);
      await expect(acciones.getByPlaceholder("Número de guía de la paquetería…")).toHaveCount(0);
    });

    await test.step("la base rechaza el cambio directo del personal por el estado (trg_pedidos_escritura_directa)", async () => {
      // B7-ter T3 ([23]): aquí la base rechaza por el ESTADO, no por el saldo: preventa_anticipo →
      // en_preparacion/enviado no está en la matriz de la 0037, así que da TRANSICION_SOLO_POR_RPC. La
      // guarda del saldo (SALDO_PREVENTA_PENDIENTE, 0048 §14.4) es la de un pedido «pagado» con saldo,
      // que se prueba en tests/rls/pedido-confiable-escritura-directa.test.ts; el paso siguiente prueba
      // la de la acción.
      const preparar = await jefa.sb.from("pedidos").update({ estado: "en_preparacion" }).eq("id", p.id);
      expect(preparar.error?.message ?? "").toContain("TRANSICION_SOLO_POR_RPC");
      const enviar = await jefa.sb
        .from("pedidos")
        .update({ estado: "enviado", paqueteria: "estafeta", guia_tracking: `${MARCA}-NO-SALE` })
        .eq("id", p.id);
      expect(enviar.error?.message ?? "").toContain("TRANSICION_SOLO_POR_RPC");
      const [ped] = await consultaPg<{ estado: string; guia: string | null }>(
        "select estado::text as estado, guia_tracking as guia from public.pedidos where id = $1",
        [p.id],
      );
      expect(ped).toEqual({ estado: "preventa_anticipo", guia: null });
    });

    await test.step("si llegara a «pagado» con el saldo pendiente, la acción lo dice y no cambia nada", async () => {
      // Defensa de la acción (acciones-envios.ts): no hay un camino que deje un pedido «pagado» con
      // saldo de preventa; aquí se fuerza para probar la lectura real del saldo con la sesión del panel.
      await consultaPg("update public.pedidos set estado = 'pagado' where id = $1", [p.id]);
      await ir(page, `/panel/pedidos/${p.id}`);
      const alerta = acciones.getByRole("alert");
      await expect(async () => {
        await acciones.getByRole("button", { name: "→ En preparación" }).click({ timeout: 2_000 });
        await expect(alerta).toHaveText(ERROR_SALDO, { timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      expect(await estadoDe(p.id)).toBe("pagado");

      await acciones.getByRole("button", { name: /Estafeta/ }).click();
      await acciones.getByPlaceholder("Número de guía de la paquetería…").fill(`${MARCA}-NO-SALE`);
      await acciones.getByRole("button", { name: "✓ Marcar como enviado" }).click();
      await expect(alerta).toHaveText(ERROR_SALDO);
      const [ped] = await consultaPg<{ estado: string; guia: string | null }>(
        "select estado::text as estado, guia_tracking as guia from public.pedidos where id = $1",
        [p.id],
      );
      expect(ped).toEqual({ estado: "pagado", guia: null });
    });
  });

  test("la tienda cancela con «Reembolso a su cuenta»: la CLABE se guarda aparte y se transfiere después de 24 h (F4/5)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { p, varianteId, antes } = await pagado(420);
    const total = await pagadoDe(p.id);
    expect(total).toBe(420 + ENVIO);

    await ir(page, `/panel/pedidos/${p.id}`);
    const zona = page.getByRole("region", { name: "Cancelar pedido" });
    await abrir(zona, zona.getByRole("button", { name: "✕ Cancelar pedido" }), "Causa de la cancelación");
    await zona.getByLabel("Causa de la cancelación").selectOption("danada_antes_envio");
    await zona.getByLabel("Qué pasa con su dinero").selectOption("reembolso");
    await zona.getByLabel("¿Por dónde lo eligió?").selectOption("whatsapp");
    await zona.getByLabel("El teléfono del mensaje coincide con el del pedido").check();
    await zona.getByLabel("Qué te dijo (copia su mensaje)").fill("Prefiero que me devuelvan mi dinero a mi cuenta");
    await zona.getByLabel("CLABE (18 dígitos)").fill(CLABE_PRUEBA);
    await zona.getByLabel("Titular de la cuenta").fill("Ana Pérez");
    await zona.getByLabel("Banco").fill("BBVA");
    await zona.getByRole("button", { name: "✕ Confirmar cancelación" }).click();
    expect(await confirmarDialogo(page)).toContain("Se libera lo apartado y se repone el inventario.");
    await expect.poll(() => estadoDe(p.id), { timeout: 15_000 }).toBe("cancelado");

    const comps = await compensaciones(p.id);
    expect(comps).toEqual([
      expect.objectContaining({
        causa: "cancelacion_con_pago",
        estado: "por_transferir",
        opcion: "reembolso",
        medio: "transferencia",
        transferir: total,
      }),
    ]);
    const [extra] = await consultaPg<{ horas: number; constancia: Record<string, unknown> }>(
      `select extract(epoch from (disponible_desde - now())) / 3600 as horas, constancia
         from public.compensaciones where id = $1`,
      [comps[0].id],
    );
    // Por WhatsApp se transfiere 24 h después (§3.6); la CLABE no se copia a la constancia.
    expect(Number(extra.horas)).toBeGreaterThan(23.5);
    expect(Number(extra.horas)).toBeLessThan(24.1);
    expect(extra.constancia).toMatchObject({ medio: "whatsapp", telefono_coincide: true });
    expect(extra.constancia).not.toHaveProperty("clabe");
    const cuentas = await consultaPg<{ clabe: string; ultimos4: string; titular: string; banco: string }>(
      "select clabe, clabe_ultimos4 as ultimos4, titular, banco from public.compensacion_cuentas where compensacion_id = $1",
      [comps[0].id],
    );
    expect(cuentas).toEqual([{ clabe: CLABE_PRUEBA, ultimos4: "7899", titular: "Ana Pérez", banco: "BBVA" }]);
    expect(await inventarioDe(varianteId), "la pieza vuelve al inventario").toEqual(antes);

    // En «Por transferir»: la CLABE enmascarada y «Marcar transferido» apagado hasta que pasen las 24 h.
    await ir(page, `/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("terminada en 7899");
    await expect(tarjeta).toContainText("Se puede transferir desde");
    await expect(tarjeta.getByRole("button", { name: "Marcar transferido" })).toBeDisabled();
    await expect(tarjeta).toContainText("Se eligió por WhatsApp: espera a la hora de «Se puede transferir desde».");
    await expect(page.getByRole("main")).not.toContainText(CLABE_PRUEBA);
  });

  test("la tienda cancela con «Ya se resolvió fuera de la tienda web» y su referencia: queda transferido (F4/6)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { p, varianteId, antes } = await pagado(430);
    const total = await pagadoDe(p.id);
    const referencia = `${MARCA}-SPEI-F46`;

    await ir(page, `/panel/pedidos/${p.id}`);
    const zona = page.getByRole("region", { name: "Cancelar pedido" });
    await abrir(zona, zona.getByRole("button", { name: "✕ Cancelar pedido" }), "Causa de la cancelación");
    await zona.getByLabel("Causa de la cancelación").selectOption("error_inventario");
    await zona.getByLabel("Qué pasa con su dinero").selectOption("fuera_del_sitio");
    // Resuelto fuera: no pide por dónde lo eligió ni el teléfono; sí cómo se resolvió y la referencia.
    await expect(zona.getByLabel("¿Por dónde lo eligió?")).toHaveCount(0);
    await expect(zona.getByLabel("CLABE (18 dígitos)")).toHaveCount(0);
    await zona.getByLabel("Cómo se resolvió").fill("Le transferí desde la banca en línea el mismo día");
    await zona.getByLabel("Referencia (folio, recibo…)").fill(referencia);
    await zona.getByRole("button", { name: "✕ Confirmar cancelación" }).click();
    await confirmarDialogo(page);
    await expect.poll(() => estadoDe(p.id), { timeout: 15_000 }).toBe("cancelado");

    expect(await compensaciones(p.id)).toEqual([
      expect.objectContaining({ causa: "cancelacion_con_pago", estado: "transferido", transferir: total, referencia }),
    ]);
    expect(await inventarioDe(varianteId)).toEqual(antes);

    await ir(page, `/panel/reembolsos?pestana=historial&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("Transferido");
    await expect(tarjeta).toContainText(`referencia ${referencia}`);
    // Ya transferida: ni se cancela ni se transfiere otra vez.
    await expect(tarjeta.getByText("Cancelar compensación")).toHaveCount(0);
    await expect(tarjeta.getByRole("button", { name: "Marcar transferido" })).toHaveCount(0);
  });

  test("contra entrega: la clienta eligió efectivo y la dueña lo entrega en un punto de Acapulco con fecha y nota (F5/7)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 360, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    ok(await jefa.sb.rpc("registrar_pago_contra_entrega", { p_pedido_id: p.id }), "registrar_pago_contra_entrega");
    // [22] y B7-ter T1 (D-a): la compra fue hace 3 h, así que el efectivo entregado hace 45 min es
    // posterior a la compra. La base no pide más (D-a): la dueña puede registrar tarde la cancelación
    // y lo que eligió la clienta, aunque aquí se registren al momento.
    await consultaPg("update public.pedidos set creado_en = creado_en - interval '3 hours' where id = $1", [p.id]);
    const total = await pagadoDe(p.id);
    ok(
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: p.id,
        p_motivo: "danada_antes_envio",
        p_destino: "ofrecer_eleccion",
      }),
      "cancelar_pedido_panel",
    );
    const [oferta] = await consultaPg<{ opciones: string[] }>(
      "select opciones::text[] as opciones from public.compensaciones where pedido_id = $1",
      [p.id],
    );
    expect(oferta.opciones).toContain("efectivo");

    // 1. Lo que eligió por WhatsApp: efectivo (sin CLABE).
    await ir(page, `/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    const esperando = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await abrir(esperando, esperando.getByText("Registrar lo que eligió por WhatsApp"), "Lo que eligió");
    await esperando.getByLabel("Lo que eligió").selectOption("efectivo");
    await expect(esperando.getByLabel("CLABE (18 dígitos)")).toHaveCount(0);
    await esperando.getByLabel(/El mensaje vino del teléfono del pedido/).check();
    await esperando.getByLabel("Nota: qué te escribió y cuándo").fill("Prefiere su dinero en efectivo en el Zócalo");
    await esperando.getByRole("button", { name: "Registrar elección" }).click();
    await expect(esperando).toHaveCount(0, { timeout: 15_000 });
    expect(await compensaciones(p.id)).toEqual([
      expect.objectContaining({ estado: "por_transferir", opcion: "efectivo", medio: "efectivo", transferir: total }),
    ]);

    // 2. «Marcar entregado en efectivo»: punto, fecha y nota.
    await ir(page, `/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    const punto = PUNTOS_ENTREGA_ACAPULCO[2];
    const cuando = horaLocal(45 * 60_000);
    await tarjeta.getByLabel("Fecha y hora en que le entregaste el efectivo").fill(cuando);
    await tarjeta.getByLabel("Punto de entrega").selectOption(punto);
    await tarjeta.getByLabel("Nota de la entrega").fill("Se lo entregué en mano, contó el dinero");
    await tarjeta.getByRole("button", { name: "Marcar entregado en efectivo" }).click();
    await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });

    const [c] = await compensaciones(p.id);
    expect(c).toMatchObject({ estado: "transferido", medio: "efectivo", punto, transferir: total });
    const [{ entregado }] = await consultaPg<{ entregado: string }>(
      "select entregado_efectivo_en::text as entregado from public.compensaciones where id = $1",
      [c.id],
    );
    // La hora que escribió (minuto exacto, en la hora del navegador, que es la de esta máquina).
    expect(new Date(entregado).getTime()).toBe(new Date(cuando).getTime());
    expect(
      await consultaPg("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id]),
      "sin CLABE",
    ).toHaveLength(0);

    await ir(page, `/panel/reembolsos?pestana=historial&pedido=${p.id}`);
    const historial = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(historial).toContainText("Entregado en efectivo");
    await expect(historial).toContainText(punto);
  });

  test.describe("«Créditos pendientes de cuenta» y «Por atender»", () => {
    // «Por atender» cuenta los cancelados desde el encendido (pedido_confiable.activado_en): con la
    // tienda apagada esa fecha no existe y se pone mientras dura la prueba (candado exclusivo).
    test.use({ configGlobal: "exclusivo" });

    test("cancelar la compensación de un crédito pendiente la regresa a «Por atender» y desde ahí se ofrece otra vez; una transferida no se cancela (F5/10, F5/16)", async ({
      page,
    }) => {
      test.setTimeout(150_000);
      // Invitada: la tienda cancela y ella eligió saldo a favor; espera a que cree su cuenta.
      const { p, compensacionId } = await compensacionEsperando(jefa, 440);
      ok(
        await jefa.sb.rpc("registrar_eleccion_compensacion", {
          p_id: compensacionId,
          p_opcion: "credito",
          p_clabe: null,
          p_titular: null,
          p_banco: null,
          p_telefono_coincide: true,
          p_nota: "Eligió saldo a favor por WhatsApp (e2e B7-bis T6)",
        }),
        "registrar_eleccion_compensacion",
      );
      expect((await compensaciones(p.id))[0]).toMatchObject({ estado: "credito_pendiente_cuenta" });
      const total = await pagadoDe(p.id);

      const [{ previo }] = await consultaPg<{ previo: string | null }>(
        "select valor->>'activado_en' as previo from public.configuracion where clave = 'pedido_confiable'",
      );
      if (!previo) {
        await consultaPg(
          `update public.configuracion
              set valor = valor || jsonb_build_object('activado_en', (select cancelado_en - interval '1 second'
                                                                       from public.pedidos where id = $1))
            where clave = 'pedido_confiable'`,
          [p.id],
        );
      }
      try {
        await test.step("«Créditos pendientes de cuenta»: «Cancelar compensación» con su motivo", async () => {
          await ir(page, `/panel/reembolsos?pestana=creditos-pendientes&pedido=${p.id}`);
          const credito = page.getByRole("article", { name: `Pedido #${p.numero}` });
          await abrir(credito, credito.locator("summary", { hasText: "Cancelar compensación" }), "Por qué se cancela");
          await credito.getByLabel("Por qué se cancela").fill("Ya no quiere el saldo; lo resolvemos de otra forma");
          await credito.getByRole("button", { name: "Cancelar compensación" }).click();
          expect(await confirmarDialogo(page)).toContain("El dinero vuelve a quedar por atender.");
          await expect(credito).toHaveCount(0, { timeout: 15_000 });
          expect((await compensaciones(p.id))[0]).toMatchObject({ estado: "cancelada" });
        });

        await test.step("«Por atender»: el dinero sin compensar y «Ofrecer compensación» otra vez", async () => {
          await ir(page, "/panel/reembolsos?pestana=por-atender");
          const atender = page.getByRole("article", { name: `Pedido #${p.numero}` });
          await expect(atender).toContainText(`Pagado sin compensar: ${mxn(total)}`);
          await abrir(atender, atender.locator("summary", { hasText: "Registrar compensación" }), "Nota de la compensación");
          await expect(atender.getByLabel(/Monto a compensar/)).toHaveValue(String(total));
          await atender.getByLabel("Nota de la compensación").fill("Se le ofrece de nuevo reembolso o saldo a favor");
          await atender.getByRole("button", { name: "Ofrecer compensación" }).click();
          await expect(atender).toHaveCount(0, { timeout: 15_000 });

          const comps = await compensaciones(p.id);
          expect(comps.map((c) => [c.estado, c.causa, c.pago])).toEqual([
            ["cancelada", "cancelacion_con_pago", total],
            ["esperando_eleccion", "cancelacion_con_pago", total],
          ]);
          await ir(page, `/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
          await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toContainText("Esperando su elección");
        });
      } finally {
        if (!previo) {
          await consultaPg(
            "update public.configuracion set valor = valor || '{\"activado_en\": null}'::jsonb where clave = 'pedido_confiable'",
          );
        }
      }

      await test.step("una compensación ya transferida no se cancela", async () => {
        const otra = await compensacionEsperando(jefa, 445);
        await aPorTransferir(jefa, otra.compensacionId);
        ok(
          await jefa.sb.rpc("marcar_compensacion_transferida", {
            p_id: otra.compensacionId,
            p_referencia: `${MARCA}-SPEI-F510`,
            p_ruta: null,
            p_medio: "transferencia",
            p_entregado_en: null,
            p_punto_entrega: null,
            p_nota: null,
          }),
          "marcar_compensacion_transferida",
        );
        await ir(page, `/panel/reembolsos?pestana=historial&pedido=${otra.p.id}`);
        const historial = page.getByRole("article", { name: `Pedido #${otra.p.numero}` });
        await expect(historial).toContainText("Transferido");
        await expect(historial.getByText("Cancelar compensación")).toHaveCount(0);
        const r = await jefa.sb.rpc("cancelar_compensacion", {
          p_id: otra.compensacionId,
          p_nota: "Intento de cancelar una ya transferida",
        });
        expect(r.data).toEqual({ ok: false, error: "OPCION_NO_DISPONIBLE" });
        expect((await compensaciones(otra.p.id))[0]).toMatchObject({ estado: "transferido" });
      });
    });
  });

  test("«Registrar que la mandó» guarda la guía de regreso y la fecha; después se recibe por paquetería (F6/4)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { p, varianteIds } = await entregado([380]);
    const antes = await inventarioDe(varianteIds[0]);
    const devolucion = await devolucionRegistrada(p);
    const guia = `${MARCA}-REGRESO`;
    // [22]: la mandó después de pedir la devolución (hace 30 min), no antes.
    const cuando = horaLocal(10 * 60_000);

    await ir(page, `/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await abrir(tarjeta, tarjeta.locator("summary", { hasText: "Registrar que la mandó" }), "Guía de regreso (opcional)");
    await tarjeta.getByLabel("Guía de regreso (opcional)").fill(guia);
    await tarjeta.getByLabel("Fecha y hora en que la entregó a la paquetería").fill(cuando);
    await tarjeta.getByRole("button", { name: "Guardar envío" }).click();
    // La recarga dura: la tarjeta dice cuándo la mandó y con qué guía, y ya no ofrece registrarlo.
    await expect(tarjeta.getByText(`guía ${guia}`)).toBeVisible({ timeout: 15_000 });
    await expect(tarjeta.locator("summary", { hasText: "Registrar que la mandó" })).toHaveCount(0);
    const [d] = await consultaPg<{ estado: string; guia: string; enviado: string }>(
      "select estado::text as estado, guia_regreso as guia, enviado_en::text as enviado from public.devoluciones where id = $1",
      [devolucion],
    );
    expect(d).toMatchObject({ estado: "solicitada", guia });
    expect(new Date(d.enviado).getTime()).toBe(new Date(cuando).getTime());

    const recepcion = tarjeta.locator("details", { has: page.locator("summary", { hasText: "Devolución recibida" }) });
    await abrir(recepcion, recepcion.locator("summary"), "Nota de la recepción");
    await expect(recepcion.getByLabel("¿Cómo llegó?")).toHaveValue("");
    await recepcion.getByLabel("Nota de la recepción").fill("Llegó por Estafeta, completa y en su caja");
    await recepcion.getByRole("button", { name: "Marcar recibida" }).click();
    expect(await confirmarDialogo(page)).toContain("se cancela el pedido");
    await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });

    // Una revocación recibida nace con su compensación: queda «compensada».
    const [r] = await consultaPg<{ estado: string; medio: string; guia: string; punto: string | null; comp: boolean }>(
      `select estado::text as estado, medio_regreso as medio, guia_regreso as guia, punto_entrega as punto,
              compensacion_id is not null as comp
         from public.devoluciones where id = $1`,
      [devolucion],
    );
    expect(r).toEqual({ estado: "compensada", medio: "paqueteria", guia, punto: null, comp: true });
    expect(await estadoDe(p.id)).toBe("cancelado");
    expect(await compensaciones(p.id)).toEqual([
      expect.objectContaining({ causa: "revocacion", estado: "esperando_eleccion" }),
    ]);
    expect(await inventarioDe(varianteIds[0]), "la pieza vuelve").toEqual({
      stock_actual: antes.stock_actual + 1,
      stock_reservado: antes.stock_reservado,
    });
  });

  test("la clienta entrega la pieza en persona en un punto de Acapulco, sin guía (F6/7)", async ({ page }) => {
    test.setTimeout(120_000);
    const { p } = await entregado([390]);
    const devolucion = await devolucionRegistrada(p);
    const punto = PUNTOS_ENTREGA_ACAPULCO[1];

    await ir(page, `/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    const recepcion = tarjeta.locator("details", { has: page.locator("summary", { hasText: "Devolución recibida" }) });
    await abrir(recepcion, recepcion.locator("summary"), "Nota de la recepción");
    await recepcion.getByLabel("¿Cómo llegó?").selectOption({ label: `En persona en ${punto}` });
    await recepcion.getByLabel("Nota de la recepción").fill("Me la entregó en el punto, completa");
    await recepcion.getByRole("button", { name: "Marcar recibida" }).click();
    await confirmarDialogo(page);
    await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });

    const [d] = await consultaPg<{ estado: string; medio: string; punto: string; guia: string | null }>(
      `select estado::text as estado, medio_regreso as medio, punto_entrega as punto, guia_regreso as guia
         from public.devoluciones where id = $1`,
      [devolucion],
    );
    expect(d).toEqual({ estado: "compensada", medio: "en_persona", punto, guia: null });
    expect(await estadoDe(p.id)).toBe("cancelado");
    expect((await compensaciones(p.id)).map((c) => c.causa)).toEqual(["revocacion"]);

    // Ya compensada, sale de las devoluciones abiertas.
    await ir(page, `/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    await expect(page.getByText("No hay devoluciones ni reclamaciones abiertas.")).toBeVisible();
  });

  test("devolución de algunas piezas (elegidas en el registro) y después el resto, sin compensar dos veces (F6/8)", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const { p, varianteIds } = await entregado([300, 500]);
    const total = await pagadoDe(p.id);
    expect(total).toBe(300 + 500 + ENVIO);
    const nombres = await consultaPg<{ id: string; nombre: string; variante: string }>(
      "select id, producto_nombre as nombre, variante_id as variante from public.pedido_items where pedido_id = $1",
      [p.id],
    );
    const primera = nombres.find((n) => n.variante === varianteIds[0])!;
    const inv0 = await inventarioDe(varianteIds[0]);
    const inv1 = await inventarioDe(varianteIds[1]);

    const registro = page.getByRole("region", { name: "Registrar una devolución o reclamación" });
    // La hora del mensaje identifica la solicitud (la misma hora y tipo es la misma solicitud): el
    // segundo mensaje, el del resto, llegó después.
    const llenar = async (pieza: string | null, haceMinutos: number) => {
      await ir(page, "/panel/reembolsos?pestana=devoluciones");
      await registro.getByLabel("Número de pedido").fill(p.numero);
      await expect(async () => {
        if (!(await registro.getByLabel("Tipo").isVisible())) {
          await registro.getByRole("button", { name: "Buscar pedido" }).click({ timeout: 2_000 });
        }
        await expect(registro.getByLabel("Tipo")).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await registro.getByLabel("Tipo").selectOption("revocacion");
      await registro.getByLabel("Llegó por").selectOption("whatsapp");
      await registro.getByLabel("Fecha y hora del mensaje").fill(horaLocal(haceMinutos * 60_000));
      if (pieza) await registro.getByRole("checkbox", { name: new RegExp(pieza) }).check();
      await registro.getByLabel("Nota o evidencias").fill("Quiere devolver piezas; no las abrió");
      await registro.getByRole("button", { name: "Registrar", exact: true }).click();
    };
    const registrar = async (pieza: string | null, haceMinutos: number) => {
      await llenar(pieza, haceMinutos);
      // La recarga dura limpia el formulario: así se sabe que la acción terminó.
      await expect(registro.getByLabel("Tipo")).toHaveCount(0, { timeout: 15_000 });
    };
    const recibir = async (espera: string) => {
      await ir(page, `/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
      const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
      const recepcion = tarjeta.locator("details", { has: page.locator("summary", { hasText: "Devolución recibida" }) });
      await abrir(recepcion, recepcion.locator("summary"), "Nota de la recepción");
      await recepcion.getByLabel("Nota de la recepción").fill("Llegaron completas y en su caja");
      await recepcion.getByRole("button", { name: "Marcar recibida" }).click();
      expect(await confirmarDialogo(page)).toContain(espera);
      await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });
    };

    // 1. Solo la pieza de $300: vuelve al inventario y se le devuelve el valor de esa pieza, sin envío.
    await registrar(primera.nombre, 20);
    const [d1] = await consultaPg<{ ids: string[] }>(
      "select pedido_item_ids::text[] as ids from public.devoluciones where pedido_id = $1",
      [p.id],
    );
    expect(d1.ids).toEqual([primera.id]);

    // B7-ter T1 (D-b): con esa devolución abierta, registrar la otra pieza (otro mensaje, otra hora) no
    // crea otra solicitud: el panel lo dice y no recarga como si hubiera salido bien.
    const segunda = nombres.find((n) => n.variante === varianteIds[1])!;
    await llenar(segunda.nombre, 10);
    await expect(registro).toContainText(
      "Esta solicitud ya estaba registrada (con el mismo mensaje o la misma hora) o hay una devolución de este pedido que sigue abierta; no se creó otra. Si es otro mensaje, regístralo con su propia hora; otra devolución se registra cuando se resuelva la abierta.",
      { timeout: 15_000 },
    );
    await expect(registro.getByLabel("Tipo"), "sin recarga: el formulario sigue lleno").toHaveValue("revocacion");
    expect(
      await consultaPg("select 1 from public.devoluciones where pedido_id = $1", [p.id]),
      "no se creó otra solicitud",
    ).toHaveLength(1);

    await recibir("Esas piezas regresan al inventario y nace el reembolso por el valor de esas piezas, sin envío.");
    expect(await estadoDe(p.id)).toBe("entregado");
    expect((await compensaciones(p.id)).map((c) => [c.causa, c.pago])).toEqual([["revocacion", 300]]);
    expect(await inventarioDe(varianteIds[0])).toEqual({ ...inv0, stock_actual: inv0.stock_actual + 1 });
    expect(await inventarioDe(varianteIds[1])).toEqual(inv1);

    // 2. El resto: la búsqueda ya solo ofrece la pieza que queda; todo el pedido se cancela.
    await ir(page, "/panel/reembolsos?pestana=devoluciones");
    await registro.getByLabel("Número de pedido").fill(p.numero);
    await expect(async () => {
      if (!(await registro.getByLabel("Tipo").isVisible())) {
        await registro.getByRole("button", { name: "Buscar pedido" }).click({ timeout: 2_000 });
      }
      await expect(registro.getByLabel("Tipo")).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(registro.getByRole("checkbox")).toHaveCount(1);
    await expect(registro.getByRole("checkbox", { name: new RegExp(primera.nombre) })).toHaveCount(0);
    await registrar(null, 5);
    await recibir("se cancela el pedido");
    expect(await estadoDe(p.id)).toBe("cancelado");
    const comps = await compensaciones(p.id);
    expect(comps.map((c) => [c.causa, c.pago])).toEqual([
      ["revocacion", 300],
      ["revocacion", total - 300],
    ]);
    // Entre las dos, exactamente lo que pagó: nada dos veces.
    expect(comps.reduce((s, c) => s + c.pago, 0)).toBe(total);
    expect(await inventarioDe(varianteIds[1])).toEqual({ ...inv1, stock_actual: inv1.stock_actual + 1 });
    expect(await inventarioDe(varianteIds[0]), "la primera pieza no vuelve dos veces").toEqual({
      ...inv0,
      stock_actual: inv0.stock_actual + 1,
    });
  });

  test("«Falta dinero» en la revisión rápida: dice cuánto falta, no gasta un intento y el correo y «Mi pedido» lo dicen (F9/2)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 410, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    subidos.push(await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png"));
    const [{ monto }] = await consultaPg<{ monto: number }>("select monto::float8 as monto from public.pagos where id = $1", [
      p.pagoId,
    ]);

    await ir(page, `/panel/validacion-pagos/rapida?pedido=${p.id}`);
    await expect(async () => {
      if (!(await page.getByRole("button", { name: "El monto no coincide" }).isVisible())) {
        await page.getByRole("button", { name: "✕ Rechazar" }).click({ timeout: 2_000 });
      }
      await page.getByRole("button", { name: "El monto no coincide" }).click({ timeout: 2_000 });
      await expect(page.getByLabel("Falta dinero (no gasta un intento)")).toBeChecked({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await page.getByLabel("Cuánto falta").fill("100");
    await page.getByRole("button", { name: "Confirmar rechazo" }).click();
    // El aviso tras la recarga dura (la página tiene dos lugares para avisos; el que habla es el suyo).
    await expect(page.getByRole("status").filter({ hasText: `Rechazado ${p.numero}` })).toBeVisible({ timeout: 15_000 });

    const [c] = await consultaPg<{ estado: string; tipo: string; faltante: number }>(
      `select estado_revision::text as estado, tipo_rechazo::text as tipo, faltante::float8 as faltante
         from public.comprobantes where pago_id = $1`,
      [p.pagoId],
    );
    expect(c).toEqual({ estado: "rechazado", tipo: "monto_incompleto", faltante: 100 });
    // No gasta un intento: le siguen quedando los 3 (plazos.max_rechazos).
    const [aviso] = await consultaPg<{ datos: { faltante: number; intentos_restantes: number }; render: Render }>(
      `select a.datos, public._render_aviso(a) as render
         from public.avisos a where a.pedido_id = $1 and a.tipo = 'comprobante_rechazado'`,
      [p.id],
    );
    expect(aviso.datos).toMatchObject({ faltante: 100, intentos_restantes: 3 });
    // El correo que le llega (la plantilla con lo que la base congeló).
    const correo = PLANTILLAS.comprobante_rechazado(aviso.render, "http://localhost:3100");
    const texto = correo.parrafos.join(" ");
    expect(texto).toContain(`Recibimos ${mxn(monto - 100)}; faltan ${mxn(100)}.`);
    expect(texto).toContain("Te quedan 3 intentos.");

    // «Mi pedido» por su enlace dice lo mismo.
    const contexto = await nuevoContexto(browser);
    try {
      const clienta = await contexto.newPage();
      await clienta.goto(`/p/${p.respuesta.token as string}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      const sigue = clienta.getByRole("region", { name: "Lo que sigue" });
      await expect(sigue).toContainText(`Recibimos ${mxn(monto - 100)}; faltan ${mxn(100)}.`);
      await expect(sigue).toContainText("Te quedan 3 intentos.");
    } finally {
      await contexto.close();
    }
  });
});
