import { test, expect } from "./fixtures";
import { TIENDA_ENCENDIDA } from "./helpers/entorno";

/**
 * Pruebas E2E del área "Mi cuenta" con sesión de cliente.
 *
 * Corren en el proyecto `cliente` (ver playwright.config.ts), que reutiliza la
 * sesión guardada por `auth.setup.ts` con la cuenta `qa.cliente@saskesita.test`.
 * NO hay que loguearse: `page.goto("/cuenta")` ya entra autenticado.
 *
 * La cuenta de QA es nueva y SIN pedidos, preventas ni puntos, por lo que estas
 * pruebas validan estructura y estados vacíos. No mutan datos: no canjean
 * puntos, no guardan datos personales ni cierran la sesión compartida.
 */

const CORREO_QA = "qa.cliente@saskesita.test";

test.describe("Mi cuenta · Layout y navegación lateral", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/cuenta");
  });

  test("el sidebar muestra avatar, saludo y correo del cliente", async ({
    page,
  }) => {
    const sidebar = page.getByRole("complementary");

    // Avatar decorativo (sticker de la mascota, <img> aria-hidden) y saludo.
    await expect(sidebar.locator("img").first()).toBeVisible();
    await expect(sidebar.getByText(/^Hola,/)).toBeVisible();
    // El correo de la cuenta de prueba aparece bajo el saludo.
    await expect(sidebar.getByText(CORREO_QA)).toBeVisible();
  });

  test("el sidebar muestra los 4 enlaces de navegación y Cerrar sesión", async ({
    page,
  }) => {
    const sidebar = page.getByRole("complementary");

    await expect(
      sidebar.getByRole("link", { name: "Mis pedidos" }),
    ).toHaveAttribute("href", "/cuenta");
    await expect(
      sidebar.getByRole("link", { name: "Mis preventas y saldo" }),
    ).toHaveAttribute("href", "/cuenta/preventas");
    await expect(
      sidebar.getByRole("link", { name: "Mis puntos" }),
    ).toHaveAttribute("href", "/cuenta/puntos");
    await expect(
      sidebar.getByRole("link", { name: "Mis datos" }),
    ).toHaveAttribute("href", "/cuenta/datos");

    // El botón de cerrar sesión existe (NO se hace clic: invalidaría la sesión).
    await expect(
      sidebar.getByRole("button", { name: "Cerrar sesión" }),
    ).toBeVisible();
  });

  // Revisión de la rama, A4 (D4-1): corre en las dos pasadas del nocturno. Con la tienda apagada (como queda
  // producción después del merge) no hay «Mensajes» y la página dice que pronto; encendida, sí está.
  test("«Mensajes» en el menú solo con la tienda encendida; apagada, la página remite a WhatsApp", async ({
    page,
  }) => {
    const sidebar = page.getByRole("complementary");
    // El menú ya está pintado: un 0 no es una página a medio cargar.
    await expect(sidebar.getByRole("link", { name: "Mis pedidos" })).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Mensajes", exact: true }),
    ).toHaveCount(TIENDA_ENCENDIDA ? 1 : 0);
    if (!TIENDA_ENCENDIDA) {
      await page.goto("/cuenta/mensajes");
      await expect(page.locator("main#contenido")).toContainText(
        "Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.",
      );
    }
  });

  test("el ítem activo se marca con aria-current en la ruta actual", async ({
    page,
  }) => {
    const sidebar = page.getByRole("complementary");

    // En /cuenta el activo es "Mis pedidos".
    await expect(
      sidebar.getByRole("link", { name: "Mis pedidos" }),
    ).toHaveAttribute("aria-current", "page");
    // Y los demás NO están activos.
    await expect(
      sidebar.getByRole("link", { name: "Mis puntos" }),
    ).not.toHaveAttribute("aria-current", "page");
  });

  test("cada enlace navega a su ruta y marca el ítem activo", async ({
    page,
  }) => {
    const sidebar = page.getByRole("complementary");

    const casos: { nombre: string; url: RegExp; heading: string }[] = [
      {
        nombre: "Mis preventas y saldo",
        url: /\/cuenta\/preventas$/,
        heading: "Mis preventas y saldo",
      },
      {
        nombre: "Mis puntos",
        url: /\/cuenta\/puntos$/,
        heading: "Mis puntos",
      },
      { nombre: "Mis datos", url: /\/cuenta\/datos$/, heading: "Mis datos" },
      { nombre: "Mis pedidos", url: /\/cuenta$/, heading: "Mis pedidos" },
    ];

    for (const caso of casos) {
      await sidebar.getByRole("link", { name: caso.nombre }).click();
      await expect(page).toHaveURL(caso.url);
      await expect(
        page.getByRole("heading", { name: caso.heading, level: 1 }),
      ).toBeVisible();
      // El enlace de la sección actual queda marcado como activo.
      await expect(
        sidebar.getByRole("link", { name: caso.nombre }),
      ).toHaveAttribute("aria-current", "page");
    }
  });
});

test.describe("Mi cuenta · Mis pedidos (/cuenta)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/cuenta");
  });

  test("muestra el encabezado 'Mis pedidos'", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Mis pedidos", level: 1 }),
    ).toBeVisible();
  });

  test("sin pedidos: muestra el estado vacío y el botón a la tienda", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Aún no tienes pedidos" }),
    ).toBeVisible();

    const explorar = page.getByRole("link", { name: "Explorar la tienda" });
    await expect(explorar).toBeVisible();
    await expect(explorar).toHaveAttribute("href", "/catalogo");
  });
});

test.describe("Mi cuenta · Mis preventas y saldo (/cuenta/preventas)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/cuenta/preventas");
  });

  test("muestra el encabezado correcto", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Mis preventas y saldo", level: 1 }),
    ).toBeVisible();
  });

  test("muestra el bloque de saldo a favor (en $0)", async ({ page }) => {
    await expect(page.getByText("Saldo a favor disponible")).toBeVisible();
    // Cuenta nueva sin saldo: $0.
    await expect(page.getByText("$0.00")).toBeVisible();
  });

  test("sin preventas: muestra el estado vacío", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Preventas activas", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "No tienes preventas activas" }),
    ).toBeVisible();
  });
});

test.describe("Mi cuenta · Mis puntos (/cuenta/puntos)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/cuenta/puntos");
  });

  test("muestra el encabezado y el saldo de puntos (0)", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Mis puntos", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("0 puntos", { exact: true })).toBeVisible();
  });

  test("muestra la sección 'cómo funciona' con 3 pasos", async ({ page }) => {
    for (const paso of ["Compra", "Acumula", "Canjea"]) {
      await expect(
        page.getByRole("heading", { name: paso, exact: true }),
      ).toBeVisible();
    }
  });

  test("los 3 botones de canje (50/100/200) están deshabilitados", async ({
    page,
  }) => {
    // Sin saldo, el botón no dice "Canjear" sino "Te faltan N".
    await expect(
      page.getByRole("heading", { name: "Canjea tus puntos" }),
    ).toBeVisible();

    for (const faltan of ["Te faltan 50", "Te faltan 100", "Te faltan 200"]) {
      const boton = page.getByRole("button", { name: faltan });
      await expect(boton).toBeVisible();
      await expect(boton).toBeDisabled();
    }

    // No debe haber ningún botón "Canjear" activo en esta cuenta sin puntos.
    await expect(
      page.getByRole("button", { name: "Canjear", exact: true }),
    ).toHaveCount(0);
  });

  test("el historial de puntos está vacío", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Historial de puntos" }),
    ).toBeVisible();
    await expect(
      page.getByText(/Todavía no tienes movimientos de puntos/),
    ).toBeVisible();
  });
});

test.describe("Mi cuenta · Mis datos (/cuenta/datos)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/cuenta/datos");
  });

  test("muestra el encabezado y la sección de datos personales", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Mis datos", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Datos personales" }),
    ).toBeVisible();
  });

  test("muestra los campos de nombre, teléfono y el correo de la cuenta", async ({
    page,
  }) => {
    await expect(page.getByLabel("Nombre")).toBeVisible();
    await expect(page.getByLabel("Teléfono (WhatsApp)")).toBeVisible();

    // El correo es de solo lectura y corresponde a la cuenta de prueba.
    const correo = page.getByLabel("Correo electrónico");
    await expect(correo).toHaveValue(CORREO_QA);
    await expect(correo).toHaveAttribute("readonly", "");
  });

  test("muestra el formulario con botones Guardar y Cancelar (sin guardar)", async ({
    page,
  }) => {
    // Verificamos que existen; NO se hace clic en Guardar para no mutar datos.
    await expect(
      page.getByRole("button", { name: "Guardar cambios" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancelar" })).toBeVisible();
  });

  test("muestra la sección de direcciones", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Mis direcciones" }),
    ).toBeVisible();
  });
});

test.describe("Mi cuenta · Header", () => {
  test("el ícono 👤 del header lleva a /cuenta", async ({ page }) => {
    // Partimos del catálogo para comprobar la navegación desde el header global.
    await page.goto("/catalogo");
    await expect(page.getByRole("heading", { name: "Catálogo" })).toBeVisible();

    // El ícono de cuenta tiene title="Mi cuenta" (emoji 👤). Usamos .first()
    // porque bajo el servidor de desarrollo la cabecera puede duplicarse de
    // forma transitoria durante la hidratación (en SSR/producción hay una sola);
    // ambos enlaces son idénticos y llevan a /cuenta, así que el primero sirve.
    const iconoCuenta = page
      .locator('header a[href="/cuenta"][title="Mi cuenta"]')
      .first();
    await expect(iconoCuenta).toBeVisible();

    await iconoCuenta.click();
    await expect(page).toHaveURL(/\/cuenta$/);
    await expect(
      page.getByRole("heading", { name: "Mis pedidos", level: 1 }),
    ).toBeVisible();
  });
});

test.describe("Mi cuenta · sin bucles de redirección (regresión)", () => {
  // Regresión del bug de producción (jun-2026): un cliente AUTENTICADO que
  // caía en /login —p. ej. tras recuperar contraseña, cuyo flujo termina en
  // /login?reset=ok ya con sesión activa— era enviado por el middleware a
  // /panel; como /panel es solo para staff, el layout lo regresaba a /login,
  // formando un bucle infinito de redirecciones (spinner de carga eterno).
  // El cliente debe terminar en /cuenta, con la página renderizada.

  test("un cliente autenticado que visita /login termina en /cuenta", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page).toHaveURL(/\/cuenta$/);
    await expect(
      page.getByRole("heading", { name: "Mis pedidos", level: 1 }),
    ).toBeVisible();
  });

  test("tras recuperar contraseña (/login?reset=ok) el cliente llega a /cuenta", async ({
    page,
  }) => {
    await page.goto("/login?reset=ok");
    await expect(page).toHaveURL(/\/cuenta$/);
    await expect(
      page.getByRole("heading", { name: "Mis pedidos", level: 1 }),
    ).toBeVisible();
  });

  test("un cliente que entra a /panel es enviado a su cuenta, no a /login", async ({
    page,
  }) => {
    await page.goto("/panel");
    await expect(page).toHaveURL(/\/cuenta$/);
    await expect(
      page.getByRole("heading", { name: "Mis pedidos", level: 1 }),
    ).toBeVisible();
  });

  // F2/7: /registro con sesión hace lo mismo que /login. Sin la regla del
  // proxy, la clienta vería «Crear cuenta» ya con su sesión abierta.
  test("una clienta con sesión que abre /registro termina en /cuenta, sin bucle (F2/7)", async ({
    page,
  }) => {
    await page.goto("/registro");
    await expect(page).toHaveURL(/\/cuenta$/);
    await expect(
      page.getByRole("heading", { name: "Mis pedidos", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Crear cuenta" }),
    ).toHaveCount(0);
  });
});
