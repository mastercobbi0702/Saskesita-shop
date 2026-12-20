/**
 * E2E · «Mostrar agotados en la tienda» (Anexo A de panel-hoy; S6-4). Toca la
 * fila GLOBAL `mostrar_agotados`: la apaga y la vuelve a encender desde el panel,
 * así la etiqueta de caché `config` queda invalidada con el valor de siempre.
 * B7 T7: con el candado de la configuración EXCLUSIVO (tests/helpers/candado.ts): mientras está
 * apagado, las specs que listan agotados en otros workers (catálogo sembrado) no los verían.
 * Lo que pasa en la tienda con el interruptor lo prueba agotados-interruptor.dinero.spec.ts.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";

test.use({ storageState: ESTADO_SESION, configGlobal: "exclusivo" });
test.describe.configure({ mode: "serial" });

const valorEnBase = async () =>
  (await admin().from("configuracion").select("valor").eq("clave", "mostrar_agotados").single()).data!.valor;

test.describe("E2E · Mostrar agotados en la tienda", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.afterAll(async () => {
    // Red de seguridad: la prueba termina encendiéndolo desde el panel.
    await admin().from("configuracion").upsert({ clave: "mostrar_agotados", valor: true }, { onConflict: "clave" });
  });

  test("se apaga y se vuelve a encender desde Configuración", async ({ page }) => {
    await admin().from("configuracion").upsert({ clave: "mostrar_agotados", valor: true }, { onConflict: "clave" });
    await page.goto("/panel/configuracion");
    const seccion = () => page.getByRole("region", { name: "Mostrar agotados en la tienda" });
    const interruptor = () => seccion().getByRole("switch", { name: "Mostrar agotados" });

    await expect(interruptor()).toBeChecked();
    await expect(seccion().getByRole("button", { name: "Guardar interruptor" })).toBeDisabled();
    await interruptor().uncheck();
    await Promise.all([page.waitForEvent("load"), seccion().getByRole("button", { name: "Guardar interruptor" }).click()]);
    await expect(interruptor()).not.toBeChecked();
    expect(await valorEnBase()).toBe(false);

    await interruptor().check();
    await Promise.all([page.waitForEvent("load"), seccion().getByRole("button", { name: "Guardar interruptor" }).click()]);
    await expect(interruptor()).toBeChecked();
    expect(await valorEnBase()).toBe(true);
  });
});
