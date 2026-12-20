/**
 * B7 T5 (inv: Panel 2 y 3, Barrido 3) · La configuración de dinero se guarda por la pantalla de
 * /panel/configuracion y llega a la clienta sin esperar:
 *  - datos bancarios con una CLABE válida → «Mi pedido» de una transferencia muestra la nueva;
 *  - una CLABE con el dígito verificador mal da error y no guarda;
 *  - la tarifa de Estafeta y el umbral de envío gratis nuevos los cobra el checkout en la primera
 *    visita (las acciones invalidan con `updateTag("config")`, B2 T13).
 *
 * Toca filas GLOBALES que leen casi todas las E2E (tarifas, envío gratis, CLABE): corre con el
 * candado de la configuración EXCLUSIVO (tests/helpers/candado.ts, tests/fixtures.ts) y cada
 * prueba devuelve lo que cambió antes de soltarlo. La CLABE de la base local no pasa el dígito
 * verificador (es un marcador de prueba), así que se devuelve por SQL y la caché `config` se
 * invalida volviendo a guardar el envío gratis, que ya quedó como estaba.
 * La clienta compra en un contexto sin sesión; la administradora usa la sesión compartida.
 */
import "./helpers/setup-ws";
import type { Browser, Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { marcarCasillasLegales } from "./helpers/checkout";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";
import { pesos } from "../src/lib/formato";
import { digitoVerificadorClabe } from "../src/lib/validacion";

test.use({ storageState: ESTADO_SESION, configGlobal: "exclusivo" });
test.describe.configure({ mode: "serial" });

const CLAVE_CARRITO = "saskesita_carrito_v1";
// CLABE de prueba: 17 dígitos inventados y su verificador calculado (no es una cuenta de nadie).
const BASE_CLABE = "13218000012345678";
const CLABE_NUEVA = `${BASE_CLABE}${digitoVerificadorClabe(BASE_CLABE)}`;
const CLABE_MALA = `${BASE_CLABE}${(digitoVerificadorClabe(BASE_CLABE) + 1) % 10}`;

type Fila = { clave: string; valor: unknown };

async function respaldar(claves: string[]): Promise<Fila[]> {
  return consultaPg<Fila>("select clave, valor from public.configuracion where clave = any($1)", [claves]);
}

/** Las claves de dinero que esta spec cambia (y el envío gratis, que guarda para invalidar). */
const CLAVES_DINERO = ["datos_bancarios", "tarifas_envio", "umbral_envio_gratis"];

/** La hora de la base (su reloj, no el de la Mac: los asientos se fechan con `now()`). */
async function ahoraEnBase(): Promise<string> {
  return (await consultaPg<{ t: string }>("select now()::text as t"))[0].t;
}

/** Asientos de la bitácora de esas claves desde `desde`: cada guardado por el panel deja uno. */
async function asientosDesde(desde: string): Promise<number> {
  return (
    await consultaPg<{ n: number }>(
      `select count(*)::int as n from public.auditoria_pedidos
        where tabla = 'configuracion' and creado_en >= $1::timestamptz and datos_despues->>'clave' = any($2)`,
      [desde, CLAVES_DINERO],
    )
  )[0].n;
}

async function valorEnBase<T>(clave: string): Promise<T> {
  return (await consultaPg<{ valor: T }>("select valor from public.configuracion where clave = $1", [clave]))[0]
    .valor;
}

/** La tarjeta de /panel/configuracion con ese título exacto. */
function tarjeta(page: Page, titulo: string): Locator {
  return page.locator("form").filter({ has: page.getByRole("heading", { name: titulo, exact: true }) });
}

async function guardar(form: Locator): Promise<void> {
  await form.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(form.getByRole("status")).toHaveText("✓ Guardado");
}

/**
 * Devuelve las filas tal como estaban y luego invalida la caché `config` guardando por el panel
 * el envío gratis, que ya leyó de la base el valor devuelto. Al final borra de la bitácora los
 * asientos de la prueba (desde `desde`): la devolución por SQL no deja el suyo, y sin esto la
 * bitácora local mostraría como último cambio unos datos de prueba que ya no están. Con el
 * candado exclusivo nadie más guarda esas claves mientras tanto.
 */
async function restaurar(page: Page, filas: Fila[], desde: string): Promise<void> {
  for (const { clave, valor } of filas) {
    await consultaPg("update public.configuracion set valor = $2::jsonb where clave = $1", [
      clave,
      JSON.stringify(valor),
    ]);
  }
  await page.goto("/panel/configuracion");
  await guardar(tarjeta(page, "Envío gratis"));
  await consultaPg(
    `delete from public.auditoria_pedidos
      where tabla = 'configuracion' and creado_en >= $1::timestamptz and datos_despues->>'clave' = any($2)`,
    [desde, CLAVES_DINERO],
  );
}

/** Un monto en pesos dentro del nombre accesible de una opción («$237.00»). */
function enPesos(monto: number): RegExp {
  return new RegExp(pesos(monto).replace(/[$.]/g, "\\$&"));
}

function articulo(varianteId: string, precio: number, cantidad: number) {
  return {
    varianteId, slug: `${MARCA}-config`, nombre: "Producto config", categoria: "Figura", emoji: "🎎",
    varianteDesc: null, precio, esPreventa: false, anticipoPct: null, cantidad, stockMax: 50,
  };
}

/** La clienta, sin sesión, llega al checkout con su carrito y sus datos. */
async function checkoutDeClienta(browser: Browser, art: ReturnType<typeof articulo>, email: string): Promise<Page> {
  const contexto = await nuevoContexto(browser);
  const p = await contexto.newPage();
  await p.addInitScript(
    ([clave, a]) => window.localStorage.setItem(clave as string, JSON.stringify([a])),
    [CLAVE_CARRITO, art] as const,
  );
  await p.goto("/checkout");
  await p.getByPlaceholder("Tu nombre completo").fill("QA Config");
  await p.getByPlaceholder("correo@ejemplo.com").fill(email);
  await p.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await p.getByPlaceholder("Acapulco").fill("Acapulco");
  await p.getByPlaceholder("Guerrero").fill("Guerrero");
  await p.getByPlaceholder("39300").fill("39300");
  await p.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await p.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
  return p;
}

async function confirmar(p: Page) {
  await marcarCasillasLegales(p);
  await p.getByRole("button", { name: /Confirmar pedido/ }).click();
  await p.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
  const numero = decodeURIComponent(p.url().split("/").pop()!.split("?")[0]);
  const { data } = await admin().from("pedidos").select("subtotal, envio_costo, total").eq("numero", numero).single();
  return { subtotal: Number(data!.subtotal), envio: Number(data!.envio_costo), total: Number(data!.total) };
}

test.describe("E2E · configuración de dinero por el panel (B7 T5)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("datos bancarios: una CLABE válida se guarda y «Mi pedido» de una transferencia la muestra", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const antes = await respaldar(["datos_bancarios"]);
    const desde = await ahoraEnBase();
    try {
      await page.goto("/panel/configuracion");
      const form = tarjeta(page, "Datos bancarios");
      await form.getByLabel("Banco", { exact: true }).fill("Banco QA");
      await form.getByLabel("Titular de la cuenta").fill(`Titular ${MARCA}`);
      await form.getByLabel("CLABE interbancaria").fill(CLABE_NUEVA);
      await guardar(form);
      expect(await valorEnBase("datos_bancarios")).toEqual({
        banco: "Banco QA",
        clabe: CLABE_NUEVA,
        titular: `Titular ${MARCA}`,
      });

      const pedido = await pedidoConToken();
      const contexto = await nuevoContexto(browser);
      try {
        const clienta = await contexto.newPage();
        await clienta.goto(`/p/${pedido.token}`);
        await expect(clienta).toHaveURL(new RegExp(`/pedido/${pedido.numero}$`));
        const datos = clienta.locator("dl").filter({ has: clienta.getByText("CLABE", { exact: true }) });
        await expect(datos).toContainText(CLABE_NUEVA);
        await expect(datos).toContainText("Banco QA");
        await expect(datos).toContainText(`Titular ${MARCA}`);
      } finally {
        await contexto.close();
      }
    } finally {
      await restaurar(page, antes, desde);
    }
    // La bitácora no se queda con los datos bancarios de prueba (revisión de T5).
    expect(await asientosDesde(desde)).toBe(0);
  });

  test("una CLABE con el dígito verificador mal da error y no guarda", async ({ page }) => {
    const antes = await valorEnBase("datos_bancarios");
    await page.goto("/panel/configuracion");
    const form = tarjeta(page, "Datos bancarios");
    await form.getByLabel("Banco", { exact: true }).fill("Banco QA");
    await form.getByLabel("Titular de la cuenta").fill(`Titular ${MARCA}`);
    await form.getByLabel("CLABE interbancaria").fill(CLABE_MALA);
    await form.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(form.getByRole("alert")).toHaveText(
      "Esa CLABE no es válida: su dígito verificador no cuadra. Revisa que no se haya cambiado o saltado ningún número.",
    );
    await expect(form.getByRole("status")).toHaveCount(0);
    expect(await valorEnBase("datos_bancarios")).toEqual(antes);
  });

  test("la tarifa de Estafeta y el umbral de envío gratis nuevos los cobra el checkout sin esperar", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const antes = await respaldar(["tarifas_envio", "umbral_envio_gratis"]);
    const tarifas = await valorEnBase<{ estafeta: number }>("tarifas_envio");
    const tarifa = Number(tarifas.estafeta) + 37;
    const umbral = 1_000;
    const v = await crearVariante({ precio: 400, stock: 20 });
    const desde = await ahoraEnBase();
    try {
      // Revisión de T5: la caché del checkout se llena antes con lo de siempre. Si estuviera vacía,
      // la primera visita de después leería de la base y pasaría aunque el panel no la invalidara.
      const previa = await checkoutDeClienta(browser, articulo(v.varianteId, 400, 3), `${MARCA}-previa@saskesita.test`);
      try {
        // Tres piezas ($1,200) no llegan al umbral de siempre: Estafeta cobra la tarifa de antes.
        await expect(previa.getByRole("radio", { name: /Estafeta/ })).toHaveAccessibleName(
          enPesos(Number(tarifas.estafeta)),
        );
      } finally {
        await previa.context().close();
      }

      await page.goto("/panel/configuracion");
      const formTarifas = tarjeta(page, "Tarifas de envío");
      await formTarifas.getByLabel("Estafeta", { exact: true }).fill(String(tarifa));
      await guardar(formTarifas);
      const formUmbral = tarjeta(page, "Envío gratis");
      await formUmbral.getByLabel("Monto a partir del cual el envío es gratis").fill(String(umbral));
      await guardar(formUmbral);
      expect(await valorEnBase("tarifas_envio")).toMatchObject({ estafeta: tarifa });
      expect(await valorEnBase("umbral_envio_gratis")).toEqual({ monto: umbral });

      // Una pieza de $400 (debajo del umbral nuevo): Estafeta con la tarifa nueva, en la primera visita.
      const una = await checkoutDeClienta(browser, articulo(v.varianteId, 400, 1), `${MARCA}-tarifa@saskesita.test`);
      try {
        await expect(una.getByRole("radio", { name: /Estafeta/ })).toHaveAccessibleName(enPesos(tarifa));
        expect(await confirmar(una)).toEqual({ subtotal: 400, envio: tarifa, total: 400 + tarifa });
      } finally {
        await una.context().close();
      }

      // Tres piezas ($1,200): pasan el umbral nuevo de $1,000 (con el de siempre pagarían envío).
      const tres = await checkoutDeClienta(browser, articulo(v.varianteId, 400, 3), `${MARCA}-gratis@saskesita.test`);
      try {
        await expect(tres.getByText(`¡Tu compra supera ${pesos(umbral)}: envío gratis`, { exact: false })).toBeVisible();
        expect(await confirmar(tres)).toEqual({ subtotal: 1_200, envio: 0, total: 1_200 });
      } finally {
        await tres.context().close();
      }
    } finally {
      await restaurar(page, antes, desde);
    }

    // De vuelta: la siguiente clienta ya ve la tarifa de antes (la caché no quedó con la de prueba).
    const despues = await checkoutDeClienta(browser, articulo(v.varianteId, 400, 1), `${MARCA}-despues@saskesita.test`);
    try {
      await expect(despues.getByRole("radio", { name: /Estafeta/ })).toHaveAccessibleName(
        enPesos(Number(tarifas.estafeta)),
      );
    } finally {
      await despues.context().close();
    }
    // La bitácora no se queda con la tarifa ni el umbral de prueba (revisión de T5).
    expect(await asientosDesde(desde)).toBe(0);
  });
});
