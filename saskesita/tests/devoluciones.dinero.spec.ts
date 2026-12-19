/**
 * E2E · Pestaña «Devoluciones» (3j; spec A.2, decisiones 11 y 17). Una
 * cancelación después de recibir, registrada desde WhatsApp y recibida, cancela
 * el pedido (T20) y deja el reembolso del 100 % esperando elección; una
 * reclamación con 11 días sale en ámbar y se compensa a mano.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { sql } from "./helpers/pedido-y-pago";
import { pedidoEntregado } from "./helpers/reembolsos-e2e";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

/** Valor de un datetime-local en la hora de esta máquina (la del navegador de la prueba). */
function local(msAtras: number): string {
  const d = new Date(Date.now() - msAtras);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

test.describe("E2E · Devoluciones", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("cancelación después de recibir: registrar, recibir y reembolso del 100 %", async ({ page }) => {
    test.setTimeout(90_000);
    const p = await pedidoEntregado(jefa);

    await page.goto("/panel/reembolsos?pestana=devoluciones");
    const registro = page.getByRole("region", { name: "Registrar una devolución o reclamación" });
    await registro.getByLabel("Número de pedido").fill(p.numero);
    await registro.getByRole("button", { name: "Buscar pedido" }).click();
    await registro.getByLabel("Tipo").selectOption("revocacion");
    await registro.getByLabel("Llegó por").selectOption("whatsapp");
    await registro.getByLabel("Fecha y hora del mensaje").fill(local(30 * 60_000));
    await registro.getByLabel("Nota o evidencias").fill("Quiere devolverla; no la abrió");
    await registro.getByRole("button", { name: "Registrar", exact: true }).click();
    // La recarga dura limpia el formulario: así se sabe que la Server Action terminó.
    await expect(registro.getByLabel("Tipo")).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("Cancelación después de recibir");
    await tarjeta.getByText("Devolución recibida", { exact: true }).click();
    await tarjeta.getByLabel("Nota de la recepción").fill("Llegó completa y en su caja");
    await tarjeta.getByRole("button", { name: "Marcar recibida" }).click();
    // Todo el pedido: la confirmación avisa que se cancela (T20), no promete el 100 % a secas.
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText("se cancela el pedido");
    await dialogo.locator("[data-confirmar]").click();
    await expect(tarjeta).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toContainText(
      "La clienta canceló o devolvió",
    );
    const [pedido] = await sql<{ estado: string; cancelado_origen: string }>(
      "select estado::text as estado, cancelado_origen from public.pedidos where id = $1",
      [p.id],
    );
    expect(pedido).toEqual({ estado: "cancelado", cancelado_origen: "clienta" });
  });

  test("una reclamación con 11 días sale en ámbar y se compensa a mano", async ({ page }) => {
    const p = await pedidoEntregado(jefa, 520);
    await sql("update public.pedidos set entregado_en = now() - interval '12 days' where id = $1", [p.id]);
    const r = await jefa.sb.rpc("registrar_devolucion_panel", {
      p_pedido_id: p.id,
      p_tipo: "defecto",
      p_origen: "whatsapp",
      p_avisado_en: new Date(Date.now() - 11 * 86_400_000).toISOString(),
      p_item_ids: null,
      p_nota: "Llegó con la caja rota (e2e 3j)",
    });
    expect(r.error, r.error?.message).toBeNull();

    await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toHaveAttribute("data-semaforo", "ambar");
    await expect(tarjeta).toContainText("Ya lleva 10 días");
    await tarjeta.getByText("Registrar compensación", { exact: true }).click();
    await tarjeta.getByLabel("Motivo de la compensación").selectOption("defecto");
    await tarjeta.getByLabel("Nota de la compensación").fill("Reembolso o saldo a favor por la pieza rota");
    await tarjeta.getByRole("button", { name: "Ofrecer compensación" }).click();
    await expect(tarjeta).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toContainText(
      "Pieza dañada, incompleta o distinta",
    );
  });

  test("el registro y las acciones de una devolución abierta pasan axe (AA)", async ({ page }) => {
    const p = await pedidoEntregado(jefa);
    const r = await jefa.sb.rpc("registrar_devolucion_panel", {
      p_pedido_id: p.id,
      p_tipo: "revocacion",
      p_origen: "correo",
      p_avisado_en: new Date(Date.now() - 60 * 60_000).toISOString(),
      p_item_ids: null,
      p_nota: "Quiere devolverla (e2e 3j, axe)",
    });
    expect(r.error, r.error?.message).toBeNull();

    await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    const registro = page.getByRole("region", { name: "Registrar una devolución o reclamación" });
    await registro.getByLabel("Número de pedido").fill(p.numero);
    await registro.getByRole("button", { name: "Buscar pedido" }).click();
    await expect(registro.getByLabel("Tipo")).toBeVisible();
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    // B4 T5: también «Recibir con descuento por daño» (fotos, monto con su tope, motivo y casilla).
    for (const resumen of ["Registrar que la mandó", "Devolución recibida", "Recibir con descuento por daño", "Rechazar"]) {
      await tarjeta.getByText(resumen, { exact: true }).click();
    }
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
});
