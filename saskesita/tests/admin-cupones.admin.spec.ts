import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { crearPedidoComoTienda } from "./helpers/crear-pedido";
import { consultaPg } from "./helpers/pedido-confiable";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo, payloadPedido } from "./helpers/siembra";

/**
 * Pruebas E2E del panel admin · Cupones (/panel/cupones), con sesión de
 * administradora (proyecto `admin`, sesión de `auth.setup.ts`).
 *
 * La primera parte NO muta la base: estructura, estado local del formulario
 * (tipo de descuento, mayúsculas del código) y la validación de "código
 * vacío", que es 100% de cliente: retorna ANTES de llamar a la Server Action.
 *
 * La tabla `cupones` no trae semilla, así que el listado puede estar vacío
 * ("Aún no hay cupones.") o con filas si otra corrida creó alguno: las
 * aserciones del listado cubren ambos escenarios.
 *
 * B7 T5 (inv: Panel 7, Barrido 4, Faltantes 8): la segunda parte SÍ crea, edita,
 * desactiva y borra un cupón de la MARCA por la pantalla, y fija la regla de hoy
 * para un cupón ya usado (ver su describe). Lo limpia `limpiarTodo()`.
 */

test.describe("Panel · Cupones (/panel/cupones)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/cupones");
  });

  test("muestra el encabezado 'Cupones' con su subtítulo", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Cupones", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Códigos de descuento para el checkout (no aplican a preventas)",
      ),
    ).toBeVisible();
  });

  test("el enlace 'Cupones' del menú lateral queda marcado como activo", async ({
    page,
  }) => {
    const nav = page.getByRole("navigation", { name: "Secciones del panel" });
    await expect(
      nav.getByRole("link", { name: "Cupones", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });

  test("el formulario 'Nuevo cupón' muestra todos sus campos", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Nuevo cupón" }),
    ).toBeVisible();

    // Campos etiquetados (label → input/select).
    await expect(page.getByLabel("Código", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Tipo de descuento")).toBeVisible();
    await expect(page.getByLabel("Valor (%)")).toBeVisible();
    await expect(
      page.getByLabel("Compra mínima ($, opcional)"),
    ).toBeVisible();
    await expect(page.getByLabel("Límite de usos (opcional)")).toBeVisible();
    await expect(page.getByLabel("Vence el (opcional)")).toBeVisible();

    // Botón de alta presente y habilitado (NO se hace clic aquí).
    await expect(
      page.getByRole("button", { name: "Crear cupón" }),
    ).toBeEnabled();
  });

  test("el selector de tipo tiene Porcentaje/Monto y cambia la etiqueta del valor", async ({
    page,
  }) => {
    const tipo = page.getByLabel("Tipo de descuento");
    await expect(
      tipo.getByRole("option", { name: "Porcentaje (%)" }),
    ).toHaveCount(1);
    await expect(
      tipo.getByRole("option", { name: "Monto fijo ($)" }),
    ).toHaveCount(1);

    // Cambiar a monto fijo re-etiqueta el campo de valor (estado local, no muta).
    await tipo.selectOption("monto");
    await expect(page.getByLabel("Valor ($)")).toBeVisible();

    // Y de regreso a porcentaje.
    await tipo.selectOption("porcentaje");
    await expect(page.getByLabel("Valor (%)")).toBeVisible();
  });

  test("el campo Código convierte a mayúsculas lo tecleado (estado local)", async ({
    page,
  }) => {
    const codigo = page.getByLabel("Código", { exact: true });
    await codigo.fill("kawaii10");
    await expect(codigo).toHaveValue("KAWAII10");
  });

  test("el checkbox 'Cupón activo' viene marcado por defecto", async ({
    page,
  }) => {
    await expect(
      page.getByRole("checkbox", { name: /Cupón activo/ }),
    ).toBeChecked();
  });

  test("guardar con código vacío muestra error y NO crea nada", async ({
    page,
  }) => {
    // El código queda vacío; la validación de cliente corta antes de llamar
    // a la Server Action, así que no se muta la base de datos.
    await page.getByLabel("Código", { exact: true }).fill("");
    await page.getByRole("button", { name: "Crear cupón" }).click();

    await expect(
      page.getByText("El código del cupón es obligatorio."),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/panel/cupones");
  });

  test("el listado muestra la tabla con sus columnas o el estado vacío", async ({
    page,
  }) => {
    // La sección de listado lleva el contador en el título: "Cupones (N)".
    const seccion = page.locator("section").filter({
      has: page.getByRole("heading", { name: /^Cupones \(\d+\)$/ }),
    });
    await expect(
      seccion.getByRole("heading", { name: /^Cupones \(\d+\)$/ }),
    ).toBeVisible();

    const vacio = seccion.getByText("Aún no hay cupones.");
    if ((await vacio.count()) > 0) {
      // Sin cupones: solo el estado vacío, sin tabla.
      await expect(vacio).toBeVisible();
      await expect(seccion.getByRole("table")).toHaveCount(0);
    } else {
      // Con cupones: tabla con las 6 columnas y al menos una fila con su
      // insignia de estado y botones Editar/Borrar habilitados (sin clic).
      const tabla = seccion.getByRole("table");
      for (const col of [
        "Código",
        "Descuento",
        "Mínimo",
        "Usos",
        "Vence",
        "Estado",
      ]) {
        await expect(
          tabla.getByRole("columnheader", { name: col, exact: true }),
        ).toBeVisible();
      }

      const filas = tabla.locator("tbody tr");
      const n = await filas.count();
      expect(n).toBeGreaterThanOrEqual(1);
      for (let i = 0; i < n; i++) {
        await expect(
          filas.nth(i).getByText(/^(Activo|Inactivo)$/),
        ).toBeVisible();
        await expect(
          filas.nth(i).getByRole("button", { name: "Editar", exact: true }),
        ).toBeEnabled();
        await expect(
          filas.nth(i).getByRole("button", { name: "Borrar", exact: true }),
        ).toBeEnabled();
      }
    }
  });
});

/**
 * B7 T5 · El CRUD de verdad, con un cupón de la MARCA que ya usó un pedido. La regla de hoy, que
 * esta prueba fija:
 *  - el pedido guarda el descuento que le tocó (`pedidos.descuento`): editar el cupón después no
 *    lo cambia, y el siguiente pedido ya cobra la regla nueva;
 *  - desactivarlo hace que el checkout lo rechace («El cupón no es válido.»);
 *  - borrarlo NO borra ni cambia los pedidos que lo usaron: conservan su descuento y su total, su
 *    «Mi pedido» lo sigue mostrando, y el pedido solo pierde la liga (`cupon_id` queda vacío por la
 *    llave `on delete set null`), que la bitácora conserva.
 */
test.describe("Panel · Cupones · crear, editar, desactivar y borrar uno ya usado (B7 T5)", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  // El panel guarda el código en mayúsculas; la limpieza los busca sin importar mayúsculas.
  const CODIGO = `${MARCA}-CRUD`.toUpperCase();
  const seccionListado = (page: import("@playwright/test").Page) =>
    page.locator("section").filter({ has: page.getByRole("heading", { name: /^Cupones \(\d+\)$/ }) });
  const fila = (page: import("@playwright/test").Page) =>
    seccionListado(page).getByRole("row").filter({ has: page.getByRole("cell", { name: CODIGO, exact: true }) });

  type Pedido = { id: string; numero: string; token: string };
  const pedidos: Pedido[] = [];
  let varianteId = "";

  async function comprarCon(codigo: string) {
    return crearPedidoComoTienda({ ...payloadPedido([{ variante_id: varianteId, cantidad: 1 }]), cupon: codigo });
  }

  async function pedidoEnBase(id: string) {
    return (
      await consultaPg<{ descuento: string; total: string; subtotal: string; cupon_id: string | null }>(
        "select descuento, total, subtotal, cupon_id from public.pedidos where id = $1",
        [id],
      )
    )[0];
  }

  async function cuponEnBase() {
    return (
      await consultaPg<{ id: string; tipo: string; valor: string; minimo_compra: string; usos_maximos: number | null; usos_actuales: number; activo: boolean }>(
        "select id, tipo, valor, minimo_compra, usos_maximos, usos_actuales, activo from public.cupones where codigo = $1",
        [CODIGO],
      )
    )[0];
  }

  test.beforeAll(async () => {
    varianteId = (await crearVariante({ precio: 500, stock: 20 })).varianteId;
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("crear: el cupón nuevo sale en el listado y en la base", async ({ page }) => {
    await page.goto("/panel/cupones");
    await page.getByLabel("Código", { exact: true }).fill(CODIGO.toLowerCase());
    await page.getByLabel("Tipo de descuento").selectOption("porcentaje");
    await page.getByLabel("Valor (%)").fill("10");
    await page.getByLabel("Compra mínima ($, opcional)").fill("100");
    await page.getByLabel("Límite de usos (opcional)").fill("5");
    await page.getByRole("button", { name: "Crear cupón" }).click();

    await expect(fila(page)).toBeVisible();
    await expect(fila(page).getByRole("cell", { name: "10%", exact: true })).toBeVisible();
    await expect(fila(page).getByRole("cell", { name: "$100.00", exact: true })).toBeVisible();
    await expect(fila(page).getByRole("cell", { name: "0 / 5", exact: true })).toBeVisible();
    await expect(fila(page).getByText("Activo", { exact: true })).toBeVisible();
    // El formulario vuelve a «Nuevo cupón» vacío.
    await expect(page.getByLabel("Código", { exact: true })).toHaveValue("");

    expect(await cuponEnBase()).toMatchObject({
      tipo: "porcentaje",
      valor: "10.00",
      minimo_compra: "100.00",
      usos_maximos: 5,
      usos_actuales: 0,
      activo: true,
    });
  });

  test("un pedido lo usa: se lleva el 10 % y el listado cuenta el uso", async ({ page }) => {
    const r = await comprarCon(CODIGO);
    expect(r.error, r.error?.message).toBeNull();
    const d = r.data as { numero: string; token: string };
    const id = (await consultaPg<{ id: string }>("select id from public.pedidos where numero = $1", [d.numero]))[0].id;
    pedidos.push({ id, numero: d.numero, token: d.token });

    const p = await pedidoEnBase(id);
    expect(Number(p.descuento)).toBe(50);
    expect((await cuponEnBase()).usos_actuales).toBe(1);
    expect(p.cupon_id).toBe((await cuponEnBase()).id);

    await page.goto("/panel/cupones");
    await expect(fila(page).getByRole("cell", { name: "1 / 5", exact: true })).toBeVisible();
  });

  test("editar: el pedido que ya lo usó conserva su descuento y el siguiente cobra la regla nueva", async ({ page }) => {
    const [primero] = pedidos;
    const antes = await pedidoEnBase(primero.id);

    await page.goto("/panel/cupones");
    await fila(page).getByRole("button", { name: "Editar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Editar cupón" })).toBeVisible();
    await expect(page.getByLabel("Código", { exact: true })).toHaveValue(CODIGO);
    await page.getByLabel("Valor (%)").fill("25");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(fila(page).getByRole("cell", { name: "25%", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Nuevo cupón" })).toBeVisible();
    expect((await cuponEnBase()).valor).toBe("25.00");

    // El que ya compró se queda con lo suyo.
    expect(await pedidoEnBase(primero.id)).toEqual(antes);

    // El siguiente pedido cobra la regla que el código tiene hoy: 25 % de $500.
    const r = await comprarCon(CODIGO);
    expect(r.error, r.error?.message).toBeNull();
    const numero = (r.data as { numero: string }).numero;
    const id = (await consultaPg<{ id: string }>("select id from public.pedidos where numero = $1", [numero]))[0].id;
    pedidos.push({ id, numero, token: (r.data as { token: string }).token });
    expect(Number((await pedidoEnBase(id)).descuento)).toBe(125);
    expect((await cuponEnBase()).usos_actuales).toBe(2);
  });

  test("desactivar: queda «Inactivo» y el checkout ya no lo acepta", async ({ page }) => {
    await page.goto("/panel/cupones");
    await fila(page).getByRole("button", { name: "Editar", exact: true }).click();
    await page.getByRole("checkbox", { name: /Cupón activo/ }).uncheck();
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(fila(page).getByText("Inactivo", { exact: true })).toBeVisible();
    expect((await cuponEnBase()).activo).toBe(false);

    const r = await comprarCon(CODIGO);
    expect(r.error?.message).toContain("CUPON_INVALIDO");
    expect((await cuponEnBase()).usos_actuales).toBe(2);
  });

  test("borrar: el cupón desaparece y los pedidos que lo usaron conservan su descuento y su total", async ({
    page,
    browser,
  }) => {
    const cupon = await cuponEnBase();
    const antes = await Promise.all(pedidos.map((p) => pedidoEnBase(p.id)));

    await aceptarConfirmaciones(page);
    await page.goto("/panel/cupones");
    await fila(page).getByRole("button", { name: "Borrar", exact: true }).click();
    await expect(fila(page)).toHaveCount(0);
    await expect(page.getByText("No se pudo eliminar el cupón.")).toHaveCount(0);
    expect(await cuponEnBase()).toBeUndefined();

    for (const [i, p] of pedidos.entries()) {
      const ahora = await pedidoEnBase(p.id);
      expect(ahora).toEqual({ ...antes[i], cupon_id: null });
    }
    // La bitácora guarda con qué cupón se compró.
    const bitacora = await consultaPg<{ n: string }>(
      `select count(*) as n from public.auditoria_pedidos
        where tabla = 'pedidos' and registro_id = any($1::uuid[]) and datos_antes->>'cupon_id' = $2
          and datos_despues->>'cupon_id' is null`,
      [pedidos.map((p) => p.id), cupon.id],
    );
    expect(Number(bitacora[0].n)).toBe(pedidos.length);

    // «Mi pedido» de la primera compra sigue mostrando su descuento.
    const contexto = await nuevoContexto(browser);
    try {
      const clienta = await contexto.newPage();
      await clienta.goto(`/p/${pedidos[0].token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${pedidos[0].numero}$`));
      // En `main`: el ticket imprimible (oculto, fuera de main) repite el renglón.
      await expect(clienta.locator("main").getByText("−$50.00", { exact: true })).toBeVisible();
    } finally {
      await contexto.close();
    }
  });
});
