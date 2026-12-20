/**
 * B7 T8 · Preventas 7: «Saltar», «Cancelar la preventa a todas» y «Pasar a existencia» en
 * /panel/preventas/<id> con la sesión real de la administradora. Hasta ahora solo tenían contratos
 * con Supabase simulado (tests/contract/acciones-preventas-producto.test.ts), que no ven un fallo de
 * permisos (RLS) ni de un CHECK o trigger al escribir con la sesión: aquí cada botón se pulsa y se
 * revisa la base.
 * Proyecto `dinero` (sesión de la administradora de tests/.auth/admin.json). Pasa con la tienda
 * apagada y con toda la suite encendida (TIENDA_ENCENDIDA=1).
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, inventarioDe, limpiarTodo } from "./helpers/siembra";
import { apartar, crearPreventaProducto, enFila, renglonDe } from "./helpers/fila";

test.use({ storageState: ESTADO_SESION });

const MOTIVO_SALTO = "No contesta desde hace un mes";
const MOTIVO_PROVEEDOR = "El fabricante canceló la producción";

const productoDe = async (productoId: string) =>
  (
    await consultaPg<{
      nombre: string; slug: string; estado: string; es_preventa: boolean; cancelada: boolean;
      anticipo_pct: number | null; fecha: string | null; cupo: number | null;
    }>(
      `select nombre, slug, estado::text as estado, es_preventa, preventa_cancelada_en is not null as cancelada,
              anticipo_pct, fecha_estimada_llegada::text as fecha, preventa_cupo as cupo
         from public.productos where id = $1`,
      [productoId],
    )
  )[0];

const estadoDe = async (pedidoId: string) =>
  (await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [pedidoId]))[0]
    .estado;

/** Confirma el diálogo del panel (`pedirConfirmacion`). */
async function confirmar(page: Page): Promise<void> {
  await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
}

test.describe("E2E · acciones de «Preventas» con la sesión real (B7 T8)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("«Saltar»: lo guardado pasa a la siguiente y queda en la bitácora con su motivo", async ({ page }) => {
    test.setTimeout(90_000);
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 2);
    const b = await enFila(jefa, p.varianteId, 1);
    const llegada = await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1 });
    expect(llegada.error, llegada.error?.message).toBeNull();
    const ra = await renglonDe(a.id, p.varianteId);
    expect(ra).toMatchObject({ llegada: false, piezas_apartadas: 1 });

    await page.goto(`/panel/preventas/${p.productoId}`);
    const fila = page.getByRole("table", { name: "Fila de pedidos" }).getByRole("row").filter({ hasText: a.numero });
    await fila.locator("summary", { hasText: "Saltar" }).click();
    await fila.getByLabel(`Motivo para saltar el pedido ${a.numero}`).fill(MOTIVO_SALTO);
    await fila.locator("details button", { hasText: "Saltar" }).click();
    await confirmar(page);

    await expect.poll(async () => (await renglonDe(a.id, p.varianteId)).saltado, { timeout: 15_000 }).toBe(true);
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ piezas_apartadas: 0, cancelado: false });
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 1 });
    const bitacora = await consultaPg<{ motivo: string }>(
      "select datos_despues->>'motivo' as motivo from public.auditoria_pedidos where registro_id = $1 and accion = 'SALTAR_EN_FILA'",
      [ra.id],
    );
    expect(bitacora).toEqual([{ motivo: MOTIVO_SALTO }]);
    expect(await estadoDe(a.id), "saltar no cancela: conserva su lugar para la próxima llegada").toBe("preventa_anticipo");
  });

  test("«Cancelar la preventa a todas»: cancela, compensa a quien pagó y saca el producto de la tienda web", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const p = await crearPreventaProducto();
    const pagada = await enFila(jefa, p.varianteId, 1); // anticipo verificado: le toca su compensación
    const otra = await enFila(jefa, p.varianteId, 2);
    const sinPagar = await apartar(p.varianteId, 1); // sin comprobante: se cancela sin nada que devolver
    const { nombre, slug } = await productoDe(p.productoId);

    await page.goto(`/panel/preventas/${p.productoId}`);
    await page.getByLabel("Motivo (queda en la bitácora)").fill(MOTIVO_PROVEEDOR);
    await page.getByRole("button", { name: "Cancelar la preventa a todas" }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await dialogo.getByLabel(`Escribe «${nombre}» para confirmar`).fill(nombre);
    await dialogo.locator("[data-confirmar]").click();

    // Sin nada que revisar primero, la página se recarga sola con la preventa ya cancelada.
    await expect.poll(async () => (await productoDe(p.productoId)).cancelada, { timeout: 20_000 }).toBe(true);
    await expect(page.getByText("No hay pedidos abiertos de esta preventa.")).toBeVisible({ timeout: 15_000 });
    expect(await productoDe(p.productoId)).toMatchObject({ estado: "inactivo" });
    for (const x of [pagada, otra, sinPagar]) {
      expect(await estadoDe(x.id)).toBe("cancelado");
      expect(await renglonDe(x.id, p.varianteId)).toMatchObject({ cancelado: true });
    }
    const compensaciones = await consultaPg<{ pedido_id: string; causa: string; estado: string; monto: number; opciones: string[] }>(
      `select pedido_id, causa, estado, (monto_de_pago + monto_de_saldo)::float8 as monto, opciones
         from public.compensaciones where pedido_id = any ($1::uuid[]) order by monto`,
      [[pagada.id, otra.id, sinPagar.id]],
    );
    // Cada una con lo que pagó (anticipo del 50 % + el envío); la que no pagó, nada.
    expect(compensaciones.map(({ pedido_id, causa, estado, opciones }) => ({ pedido_id, causa, estado, opciones }))).toEqual([
      { pedido_id: pagada.id, causa: "proveedor", estado: "esperando_eleccion", opciones: ["reembolso", "credito"] },
      { pedido_id: otra.id, causa: "proveedor", estado: "esperando_eleccion", opciones: ["reembolso", "credito"] },
    ]);
    const bitacora = await consultaPg<{ nota: string; cancelados: number }>(
      `select datos_despues->>'nota' as nota, (datos_despues->>'cancelados')::int as cancelados
         from public.auditoria_pedidos where registro_id = $1 and accion = 'CANCELAR_PREVENTA_PROVEEDOR'`,
      [p.productoId],
    );
    expect(bitacora).toEqual([{ nota: MOTIVO_PROVEEDOR, cancelados: 3 }]);

    // La tienda web ya no la ofrece.
    const visita = await nuevoContexto(page.context().browser()!);
    const clienta = await visita.newPage();
    const r = await clienta.goto(`/producto/${slug}`);
    expect(r?.status()).toBe(404);
    await visita.close();
  });

  test("«Pasar a existencia»: lo que sobró se vende de existencia y a quien ya le llegó no le cambia nada", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const p = await crearPreventaProducto({ precio: 700, cupo: 5 });
    const a = await enFila(jefa, p.varianteId, 1);
    const llegada = await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 3 });
    expect(llegada.error, llegada.error?.message).toBeNull();
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    const saldoAntes = await consultaPg<{ monto: number; estado: string }>(
      "select monto::float8 as monto, estado::text as estado from public.pagos where pedido_id = $1 and concepto = 'saldo'",
      [a.id],
    );
    expect(saldoAntes).toEqual([{ monto: 350, estado: "pendiente" }]);

    await page.goto(`/panel/preventas/${p.productoId}`);
    await expect(page.getByText("Sobran 2 pieza(s) sin pedido: pásala a existencia para venderlas.")).toBeVisible();
    await page.getByRole("button", { name: "Pasar a existencia" }).click();
    await confirmar(page);

    await expect.poll(async () => (await productoDe(p.productoId)).es_preventa, { timeout: 15_000 }).toBe(false);
    expect(await productoDe(p.productoId)).toMatchObject({ estado: "activo", anticipo_pct: null, fecha: null, cupo: null });
    // A la clienta que ya tenía su pieza no le cambia nada: su renglón y su saldo siguen igual.
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1, cancelado: false });
    expect(
      await consultaPg("select monto::float8 as monto, estado::text as estado from public.pagos where pedido_id = $1 and concepto = 'saldo'", [
        a.id,
      ]),
    ).toEqual(saldoAntes);
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 1 });

    // En la ficha ya es de existencia: las 2 que sobraron se compran completas.
    const { slug } = await productoDe(p.productoId);
    const visita = await nuevoContexto(page.context().browser()!);
    const clienta = await visita.newPage();
    await clienta.goto(`/producto/${slug}`);
    await expect(clienta.getByRole("button", { name: "Agregar al carrito" })).toBeEnabled();
    await expect(clienta.getByText("¡Últimas 2 piezas!")).toBeVisible();
    await expect(clienta.getByRole("button", { name: /^Apartar con/ })).toHaveCount(0);
    await visita.close();
  });
});
