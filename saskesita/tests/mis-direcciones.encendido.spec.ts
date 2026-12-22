/**
 * B1 T12 · «Mis direcciones» de punta a punta, con la tienda encendida
 * (0045 §3; FX-12/1-2, F8/5, PANT-CUENTA/5).
 *
 * Una clienta nueva entra, compra por la pantalla con domicilio y lo ve en
 * /cuenta/datos; una segunda compra con el mismo domicilio no lo duplica, y
 * «Quitar» lo borra.
 * Corre solo con PRUEBA_ENCENDIDO=1 (ver playwright.config.ts).
 */
import "./helpers/setup-ws";
import type { BrowserContext } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin, crearUsuario } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const SIN_DIRECCIONES =
  "Aún no tienes direcciones guardadas. Cuando compres con tu cuenta, guardamos la dirección de envío (hasta 10).";

test.describe.configure({ mode: "serial" });

function articulo(varianteId: string) {
  return {
    varianteId, slug: `${MARCA}-direcciones`, nombre: "Producto de direcciones", categoria: "Figura", emoji: "🎎",
    varianteDesc: null, precio: 300, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 50,
  };
}

/** Compra por la pantalla, con domicilio y transferencia, en una pestaña del contexto. Devuelve el número. */
async function comprar(contexto: BrowserContext, email: string, varianteId: string): Promise<string> {
  const page = await contexto.newPage();
  try {
    await page.addInitScript(
      ([clave, a]) => window.localStorage.setItem(clave as string, JSON.stringify(a)),
      [CLAVE_CARRITO, [articulo(varianteId)]] as const,
    );
    await page.goto("/checkout");
    await page.getByPlaceholder("Tu nombre completo").fill("QA Direcciones");
    await page.getByPlaceholder("correo@ejemplo.com").fill(email);
    await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
    await page.getByRole("checkbox", { name: /Leí y acepto los Términos/ }).check();
    await page.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ }).check();
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    return decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
  } finally {
    await page.close();
  }
}

test.describe("E2E · Mis direcciones con la tienda encendida (T12)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("la compra con cuenta guarda el domicilio una sola vez y «Quitar» lo borra", async ({ browser }) => {
    const clienta = await crearUsuario();
    const v = await crearVariante({ precio: 300, stock: 5 });
    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await entrarPorPantalla(page, clienta.email, clienta.password);
      await page.goto("/cuenta/datos");
      await expect(page.getByText(SIN_DIRECCIONES)).toBeVisible();

      // 1. Compra por la pantalla con domicilio: el pedido queda en su cuenta.
      const numero = await comprar(contexto, clienta.email, v.varianteId);
      const { data: pedido } = await admin().from("pedidos").select("cliente_id").eq("numero", numero).single();
      expect(pedido?.cliente_id).toBe(clienta.clienteId);

      // 2. En /cuenta/datos ve su dirección, como principal.
      await page.reload();
      const seccion = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "Mis direcciones" }) });
      const quitar = seccion.getByRole("button", { name: /^Quitar/ });
      await expect(quitar).toHaveCount(1);
      for (const texto of ["QA Direcciones", "Calle de Prueba 1", "C.P. 39300", "Acapulco, Guerrero", "Principal"]) {
        await expect(seccion.getByText(texto, { exact: true })).toBeVisible();
      }
      await expect(page.getByText(SIN_DIRECCIONES)).toHaveCount(0);

      // 3. Otra compra con el mismo domicilio: sigue habiendo una sola.
      await comprar(contexto, clienta.email, v.varianteId);
      await page.reload();
      await expect(quitar).toHaveCount(1);

      // 4. «Quitar» la borra.
      await expect(quitar).toHaveAccessibleName("Quitar la dirección Calle de Prueba 1");
      await quitar.click();
      await expect(page.getByText(SIN_DIRECCIONES)).toBeVisible();
      await expect(quitar).toHaveCount(0);
      const { data: quedan } = await admin().from("direcciones").select("id").eq("cliente_id", clienta.clienteId!);
      expect(quedan).toEqual([]);
    } finally {
      await contexto.close();
    }
  });
});
