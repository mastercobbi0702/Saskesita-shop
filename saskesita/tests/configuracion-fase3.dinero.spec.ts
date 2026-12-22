/**
 * E2E · Configuración de la fase 3 (3j, spec §8.7). Toca filas GLOBALES de la
 * base local (avisos, proveedor, un día inhábil y las pruebas de correo): corre
 * en serie y las restaura al terminar.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { sql } from "./helpers/pedido-y-pago";
import { esperarRecarga } from "./helpers/recarga-panel";

test.use({ storageState: ESTADO_SESION });
test.describe.configure({ mode: "serial" });

const DIA_PRUEBA = "2099-01-05";

test.describe("E2E · Configuración de la fase 3", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let original: { clave: string; valor: unknown }[] = [];
  let inicio = "";

  test.beforeAll(async () => {
    // El reloj de la base, no el de la Mac (el contenedor a veces va ~90 s atrás).
    inicio = (await sql<{ v: string }>("select now()::text as v"))[0].v;
    original = await sql<{ clave: string; valor: unknown }>(
      "select clave, valor from public.configuracion where clave = any ($1)",
      [["avisos", "proveedor"]],
    );
  });

  test.afterAll(async () => {
    for (const fila of original) {
      await sql("update public.configuracion set valor = $2::jsonb where clave = $1", [fila.clave, JSON.stringify(fila.valor)]);
    }
    await sql("delete from public.dias_inhabiles where fecha = $1 and not fijo", [DIA_PRUEBA]);
    await sql("delete from public.avisos where tipo = 'prueba' and creado_en >= $1", [inicio]);
    // La config está cacheada con el tag «config»: se refresca si el entorno trae CRON_SECRET (3f).
    if (process.env.CRON_SECRET) {
      await fetch(`${test.info().project.use.baseURL ?? "http://localhost:3000"}/api/cron/revalidar-config`, {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      }).catch(() => undefined);
    }
  });

  test("correos de la tienda y sus dos pruebas", async ({ page }) => {
    const correo = `tienda-${MARCA}@saskesita.test`;
    await page.goto("/panel/configuracion");
    const correos = page.getByRole("region", { name: "Correos de la tienda" });
    const lista = correos.getByLabel("Correos que reciben los avisos de la tienda (uno por línea)");
    await lista.fill(correo);
    // Cada botón recarga la página al terminar (bug de Next #86055) y lo de abajo mira la recargada. Si la
    // lista ya tenía un correo (la suite encendida), la página vieja ya habilitaba las pruebas y ya listaba
    // las de antes: sin esperar, las aserciones pasaban sobre ella y los clics caían en la que se iba.
    await esperarRecarga(page, () => correos.getByRole("button", { name: "Guardar correos" }).click());
    // Con la lista guardada (tras la recarga) se habilitan las pruebas.
    await expect(correos.getByRole("button", { name: "Enviar prueba", exact: true })).toBeEnabled();
    await expect(lista).toHaveValue(correo);
    await page.waitForLoadState("networkidle");

    await esperarRecarga(page, () => correos.getByRole("button", { name: "Enviar prueba", exact: true }).click());
    await expect(correos.getByText(/^Inmediata · creada/)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await esperarRecarga(page, () => correos.getByRole("button", { name: "Enviar prueba programada" }).click());
    await expect(correos.getByText(/^Programada · creada/)).toBeVisible();

    // La lista muestra las dos últimas pruebas, también las de antes (con la suite encendida, las
    // de la compuerta del activar): que la línea se vea no dice que la acción ya terminó. Se
    // espera a la BD (B7 T2: parpadeó en la cuarta corrida encendida).
    await expect
      .poll(async () =>
        (
          await sql<{ programado: string }>(
            "select datos->>'programado' as programado from public.avisos where tipo = 'prueba' and creado_en >= $1 order by id",
            [inicio],
          )
        ).map((f) => f.programado),
      )
      .toEqual(["false", "true"]);
  });

  test("agregar un día inhábil; los oficiales no se pueden quitar", async ({ page }) => {
    await page.goto("/panel/configuracion");
    const dias = page.getByRole("region", { name: "Días inhábiles" });
    await dias.getByLabel("Fecha", { exact: true }).fill(DIA_PRUEBA);
    await dias.getByLabel("Motivo del día inhábil").fill("Vacaciones (e2e 3j)");
    await dias.getByRole("button", { name: "Agregar día" }).click();
    await expect(dias.getByText("Vacaciones (e2e 3j)")).toBeVisible();
    await expect(dias.getByText("Oficial").first()).toBeVisible();
    await expect(dias.getByRole("button", { name: /Quitar|Borrar/ })).toHaveCount(0);
  });

  test("el proveedor se guarda solo completo", async ({ page }) => {
    await page.goto("/panel/configuracion");
    const prov = page.getByRole("region", { name: "Datos del proveedor" });
    await prov.getByLabel("Nombre comercial").fill("Saskesita");
    await prov.getByLabel("Tipo de persona").selectOption("fisica");
    await prov.getByLabel("Titular o razón social").fill("Ana María Pérez López");
    await prov.getByLabel("RFC", { exact: true }).fill("abc");
    await prov.getByLabel("Calle", { exact: true }).fill("Av. Costera Miguel Alemán");
    await prov.getByLabel("Número", { exact: true }).fill("100");
    await prov.getByLabel("Colonia").fill("Centro");
    await prov.getByLabel("Código postal").fill("39300");
    await prov.getByLabel("Municipio").fill("Acapulco de Juárez");
    await prov.getByLabel("Estado", { exact: true }).fill("Guerrero");
    await prov.getByLabel("Teléfono").fill("744 123 4567");
    await prov.getByLabel("Correo del proveedor").fill("hola@saskesita.test");
    await expect(prov.getByRole("status")).toContainText("RFC de 12 o 13 caracteres");
    await expect(prov.getByRole("button", { name: "Guardar proveedor" })).toBeDisabled();

    await prov.getByLabel("RFC", { exact: true }).fill("pela800101ab1");
    await expect(prov.getByRole("status")).toContainText("Completo para el encendido");
    await prov.getByRole("button", { name: "Guardar proveedor" }).click();
    await expect(prov.getByLabel("RFC", { exact: true })).toHaveValue("PELA800101AB1");
  });

  test("Mercado Pago no se enciende sin la tienda nueva; axe sin violaciones", async ({ page }) => {
    await page.goto("/panel/configuracion");
    const mp = page.getByRole("region", { name: "Mercado Pago" });
    // Con toda la suite encendida (B7 T2) la tienda nueva ya cumple; sigue sin encenderse por lo
    // demás que falta (las llaves de Mercado Pago, los Términos que lo mencionen).
    if (TIENDA_ENCENDIDA) {
      await expect(mp).toContainText("✓ Cumple: Tienda nueva encendida");
    } else {
      await expect(mp).toContainText("Primero se enciende la tienda nueva");
    }
    await expect(mp.getByRole("button", { name: "Encender Mercado Pago" })).toBeDisabled();
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });
});
