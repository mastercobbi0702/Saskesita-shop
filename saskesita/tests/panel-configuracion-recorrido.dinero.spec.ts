/**
 * B7-bis T7 · Configuración de la tienda por la pantalla, contra la base (área 6 y su barrido):
 *  - P16/5 y PANT-TIENDA/7 · contacto y horario: un WhatsApp sin lada o un correo incompleto no se
 *    guardan; los buenos sí, y /contacto los enseña con sus enlaces (wa.me y mailto).
 *  - P16/2 · tarifas desde 4 piezas y tiempos de entrega: se guardan, crear_pedido cobra la tarifa
 *    nueva con 4 piezas y la ficha enseña el rango de días.
 *  - P16/9 · interruptores de preventa y reglas legales de la pena (con su confirmación).
 *  - P16/13 · cada guardado deja su asiento en la bitácora con la administradora que lo hizo, el
 *    valor de antes y el de después; los intentos rechazados no dejan nada.
 *  - PANT-PANEL/11 · todo lo anterior, por las tarjetas de /panel/configuracion.
 *
 * Toca filas GLOBALES que leen casi todas las E2E: corre con el candado de la configuración
 * EXCLUSIVO (tests/helpers/candado.ts) y cada prueba devuelve lo que cambió antes de soltarlo.
 * La devolución va por SQL; luego se vuelve a guardar el horario por el panel (que lee la base, no
 * la caché) para invalidar la caché `config`, y se borran de la bitácora los asientos de la prueba.
 * Proyecto `dinero` con la sesión de la administradora (auth.setup); la clienta, sin sesión.
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { crearVariante, limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";

test.use({ storageState: ESTADO_SESION, configGlobal: "exclusivo" });
test.describe.configure({ mode: "serial" });

type Fila = { clave: string; valor: unknown };

async function respaldar(claves: string[]): Promise<Fila[]> {
  return consultaPg<Fila>("select clave, valor from public.configuracion where clave = any($1)", [claves]);
}

async function valorEnBase<T>(clave: string): Promise<T> {
  return (await consultaPg<{ valor: T }>("select valor from public.configuracion where clave = $1", [clave]))[0].valor;
}

/** La hora de la base (su reloj, no el de la Mac: los asientos se fechan con `now()`). */
async function ahoraEnBase(): Promise<string> {
  return (await consultaPg<{ t: string }>("select now()::text as t"))[0].t;
}

type Asiento = {
  clave: string;
  antes: unknown;
  despues: unknown;
  rol: string | null;
  activa: boolean | null;
  actor: string | null;
};

/** Asientos de la bitácora de Configuración desde `desde`, con quién los hizo (auth uid) y su rol. */
async function asientosDesde(desde: string, claves: string[]): Promise<Asiento[]> {
  return consultaPg<Asiento>(
    `select a.datos_despues->>'clave' as clave, a.datos_antes->'valor' as antes, a.datos_despues->'valor' as despues,
            ua.rol::text as rol, ua.activo as activa, a.actor_auth_uid::text as actor
       from public.auditoria_pedidos a left join public.usuarios_admin ua on ua.auth_user_id = a.actor_auth_uid
      where a.tabla = 'configuracion' and a.creado_en >= $1::timestamptz and a.datos_despues->>'clave' = any($2)
      order by a.creado_en, a.id`,
    [desde, claves],
  );
}

/** auth uid de la administradora de la sesión compartida (auth.setup entra con QA_ADMIN_EMAIL). */
async function idAdminSesion(): Promise<string> {
  const email = process.env.QA_ADMIN_EMAIL;
  expect(email, "Falta QA_ADMIN_EMAIL: es la cuenta con la que auth.setup guarda la sesión").toBeTruthy();
  const [u] = await consultaPg<{ id: string }>("select id::text as id from auth.users where lower(email) = lower($1)", [email]);
  expect(u, "la administradora de la sesión existe en la base local").toBeTruthy();
  return u.id;
}

/** La tarjeta de /panel/configuracion con ese título (las de la fase 3 son regiones con nombre). */
const region = (page: Page, titulo: string): Locator => page.getByRole("region", { name: titulo, exact: true });

/** Las tarjetas viejas (formularios-config) son un <form> con su título. */
const tarjeta = (page: Page, titulo: string): Locator =>
  page.locator("form").filter({ has: page.getByRole("heading", { name: titulo, exact: true }) });

/**
 * Devuelve las filas como estaban, invalida la caché `config` volviendo a guardar el horario por el
 * panel (ya con el valor devuelto) y borra los asientos de la prueba, también el de ese guardado.
 */
async function restaurar(page: Page, filas: Fila[], desde: string): Promise<void> {
  for (const { clave, valor } of filas) {
    await consultaPg("update public.configuracion set valor = $2::jsonb where clave = $1", [clave, JSON.stringify(valor)]);
  }
  await ir(page, "/panel/configuracion");
  const horario = region(page, "Horario de atención");
  const texto = (await valorEnBase<{ texto: string }>("horario_atencion")).texto;
  await expect(horario.getByLabel("Horario de atención")).toHaveValue(texto);
  const antes = (await asientosDesde(desde, ["horario_atencion"])).length;
  await horario.getByRole("button", { name: "Guardar horario" }).click();
  await expect.poll(async () => (await asientosDesde(desde, ["horario_atencion"])).length, { timeout: 15_000 }).toBe(antes + 1);
  await consultaPg(
    `delete from public.auditoria_pedidos
      where tabla = 'configuracion' and creado_en >= $1::timestamptz and datos_despues->>'clave' = any($2)`,
    [desde, [...filas.map((f) => f.clave), "horario_atencion"]],
  );
}

test.describe("E2E · B7-bis T7: la configuración de la tienda de la pantalla a la base", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("contacto y horario: lo mal escrito no se guarda; lo bueno sí, queda en la bitácora y /contacto lo enseña (P16/5, P16/13, PANT-TIENDA/7)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const CLAVES = ["contacto", "horario_atencion"];
    const originales = await respaldar(CLAVES);
    const desde = await ahoraEnBase();
    const contactoAntes = originales.find((f) => f.clave === "contacto")!.valor as Record<string, string>;
    const horarioAntes = originales.find((f) => f.clave === "horario_atencion")!.valor;
    const whatsapp = "+52 744 000 1122";
    const correo = `contacto-${MARCA}@saskesita.test`;
    const horario = `Lunes a sábado de 10:00 a 18:00 (prueba ${MARCA})`;
    try {
      await ir(page, "/panel/configuracion");
      const contacto = tarjeta(page, "Contacto");

      // Un WhatsApp sin la lada de México no se guarda (wa.me no lo abriría).
      await contacto.getByLabel("WhatsApp").fill("744 000 1122");
      await contacto.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(contacto.getByRole("alert")).toHaveText("Escribe el WhatsApp con la lada de México: +52 y los 10 dígitos.");

      // Un correo sin dominio completo pasa el navegador (type=email) pero no el servidor.
      await contacto.getByLabel("WhatsApp").fill(` ${whatsapp} `);
      await contacto.getByLabel("Email").fill("hola@saskesita");
      await contacto.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(contacto.getByRole("alert")).toHaveText("El correo no es válido: escríbelo completo, como nombre@dominio.com.");
      expect(await valorEnBase("contacto")).toEqual(contactoAntes);

      await contacto.getByLabel("Email").fill(correo);
      await contacto.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(contacto.getByRole("status")).toHaveText("✓ Guardado");
      const contactoNuevo = { ...contactoAntes, whatsapp, email: correo };
      expect(await valorEnBase("contacto")).toEqual(contactoNuevo);

      await ir(page, "/panel/configuracion");
      const tarjetaHorario = region(page, "Horario de atención");
      await tarjetaHorario.getByLabel("Horario de atención").fill(horario);
      await tarjetaHorario.getByRole("button", { name: "Guardar horario" }).click();
      await expect.poll(async () => (await valorEnBase<{ texto: string }>("horario_atencion")).texto).toBe(horario);

      // La bitácora: un asiento por guardado (los dos rechazados no dejan nada), con quien lo hizo: la
      // administradora de la sesión (activa), no solo «alguna administradora». El asiento lo escribe la
      // acción DESPUÉS de guardar el valor (anotarBitacora): se espera a él, no basta con ver el valor.
      const yo = await idAdminSesion();
      await expect
        .poll(() => asientosDesde(desde, CLAVES), { timeout: 15_000 })
        .toEqual([
          { clave: "contacto", antes: contactoAntes, despues: contactoNuevo, rol: "administradora", activa: true, actor: yo },
          {
            clave: "horario_atencion",
            antes: horarioAntes,
            despues: { texto: horario },
            rol: "administradora",
            activa: true,
            actor: yo,
          },
        ]);

      // La clienta, sin sesión, ve el contacto nuevo en /contacto con sus enlaces.
      const ctx = await nuevoContexto(browser);
      try {
        const clienta = await ctx.newPage();
        await ir(clienta, "/contacto");
        await expect(clienta.getByText(whatsapp, { exact: true })).toBeVisible();
        const wa = clienta.getByRole("link", { name: "Escríbenos por WhatsApp" });
        await expect(wa).toHaveAttribute("href", "https://wa.me/527440001122");
        await expect(wa).toHaveAttribute("target", "_blank");
        await expect(clienta.getByRole("link", { name: correo })).toHaveAttribute("href", `mailto:${correo}`);
      } finally {
        await ctx.close();
      }
    } finally {
      await restaurar(page, originales, desde);
    }
  });

  test("tarifas desde 4 piezas y tiempos de entrega: se guardan, el pedido de 4 piezas cobra la nueva y la ficha enseña los días (P16/2, P16/13)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const CLAVES = ["tarifas_envio_desde_4", "tiempos_entrega"];
    const originales = await respaldar(CLAVES);
    const desde = await ahoraEnBase();
    const tarifas = { estafeta: 261, fedex: 312, correos: 153 };
    const tiempos = {
      acapulco: "Al día siguiente hábil, a domicilio",
      paqueteria: { estafeta: { min: 2, max: 5 }, fedex: { min: 1, max: 3 }, correos: { min: 4, max: 9 } },
    };
    try {
      await ir(page, "/panel/configuracion");
      const desde4 = region(page, "Envío desde 4 piezas");
      await desde4.getByLabel("Estafeta (4 piezas o más)").fill(String(tarifas.estafeta));
      await desde4.getByLabel("FedEx (4 piezas o más)").fill(String(tarifas.fedex));
      await desde4.getByLabel("Correos de México (4 piezas o más)").fill(String(tarifas.correos));
      await desde4.getByRole("button", { name: "Guardar tarifas desde 4 piezas" }).click();
      await expect.poll(() => valorEnBase("tarifas_envio_desde_4")).toEqual(tarifas);

      await ir(page, "/panel/configuracion");
      const dias = region(page, "Tiempos de entrega");
      for (const [k, nombre] of [
        ["estafeta", "Estafeta"],
        ["fedex", "FedEx"],
        ["correos", "Correos de México"],
      ] as const) {
        await dias.getByLabel(`${nombre}: mínimo de días hábiles`).fill(String(tiempos.paqueteria[k].min));
        await dias.getByLabel(`${nombre}: máximo de días hábiles`).fill(String(tiempos.paqueteria[k].max));
      }
      await dias.getByLabel("Entrega en Acapulco").fill(tiempos.acapulco);
      await dias.getByRole("button", { name: "Guardar tiempos" }).click();
      await expect.poll(() => valorEnBase("tiempos_entrega")).toEqual(tiempos);

      // Los asientos llegan después de los valores (anotarBitacora): se esperan.
      const yo = await idAdminSesion();
      await expect
        .poll(async () => (await asientosDesde(desde, CLAVES)).map((a) => [a.clave, a.despues, a.rol, a.activa, a.actor]), {
          timeout: 15_000,
        })
        .toEqual([
          ["tarifas_envio_desde_4", tarifas, "administradora", true, yo],
          ["tiempos_entrega", tiempos, "administradora", true, yo],
        ]);

      // crear_pedido cobra la tarifa nueva desde 4 piezas (y la de siempre con 3).
      const v = await crearVariante({ precio: 100, stock: 10 });
      const cuatro = await pedir([{ variante_id: v.varianteId, cantidad: 4 }]);
      const tres = await pedir([{ variante_id: v.varianteId, cantidad: 3 }]);
      const envio = async (id: string) =>
        (await consultaPg<{ e: number }>("select envio_costo::float8 as e from public.pedidos where id = $1", [id]))[0].e;
      expect(await envio(cuatro.id)).toBe(tarifas.estafeta);
      const tarifaHasta3 = (await valorEnBase<Record<string, number>>("tarifas_envio")).estafeta;
      expect(await envio(tres.id)).toBe(Number(tarifaHasta3));

      // La ficha (sin sesión) enseña el rango de días de las tres paqueterías.
      const [{ slug }] = await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [v.productoId]);
      const ctx = await nuevoContexto(browser);
      try {
        const clienta = await ctx.newPage();
        await ir(clienta, `/producto/${slug}`);
        await expect(clienta.getByText("Paquetería: llega en 1–9 días hábiles")).toBeVisible();
      } finally {
        await ctx.close();
      }
    } finally {
      await restaurar(page, originales, desde);
    }
  });

  test("interruptores de preventa y reglas legales de la pena: se guardan con su confirmación y quedan en la bitácora (P16/9, P16/13)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const CLAVES = [
      "compensaciones_preventa",
      "preventa_no_liquidada",
      "preventa_no_liquidada_legado",
      "plazos",
      "banderas_legales",
    ];
    const originales = await respaldar(CLAVES);
    const desde = await ahoraEnBase();
    const compensaciones = await valorEnBase<{ bono_pct: number; bono_activo: boolean; detector_retraso_activo: boolean }>(
      "compensaciones_preventa",
    );
    const plazos = await valorEnBase<Record<string, unknown>>("plazos");
    const banderas = await valorEnBase<{ consentimiento_expreso_clabe: boolean; revocacion_descuenta_envio: boolean }>(
      "banderas_legales",
    );
    // Cada control se mueve al lado contrario del que tiene la base ahora.
    const topeNuevo = plazos.pena_preventa_tope === "anticipo_minimo" ? "todo_lo_adelantado" : "anticipo_minimo";
    try {
      await ir(page, "/panel/configuracion");
      const interruptores = region(page, "Bono y detector de retrasos");
      await interruptores.getByLabel(/^Bono del \d+ % en saldo a favor/).setChecked(!compensaciones.bono_activo);
      await interruptores
        .getByLabel("Detector de preventas retrasadas (propuestas a los 90 días)")
        .setChecked(!compensaciones.detector_retraso_activo);
      await interruptores.getByRole("button", { name: "Guardar interruptores" }).click();
      await expect
        .poll(() => valorEnBase("compensaciones_preventa"))
        .toEqual({
          ...compensaciones,
          bono_activo: !compensaciones.bono_activo,
          detector_retraso_activo: !compensaciones.detector_retraso_activo,
        });

      await ir(page, "/panel/configuracion");
      const reglas = region(page, "Reglas legales (dependen del abogado)");
      await reglas.getByLabel("Qué se retiene con la pena").selectOption(topeNuevo);
      await reglas
        .getByLabel("Pedir consentimiento expreso al capturar la CLABE")
        .setChecked(!banderas.consentimiento_expreso_clabe);
      await reglas.getByRole("button", { name: "Guardar reglas" }).click();
      const dialogo = page.locator("dialog[data-confirmacion][open]");
      await expect(dialogo).toContainText("Estas reglas dependen del visto bueno del abogado y quedan en la bitácora. ¿Guardar?");
      await dialogo.locator("[data-confirmar]").click();
      // La acción guarda las cuatro claves una tras otra y deja el asiento de cada una después de su
      // valor (anotarBitacora): con los cinco asientos ya está todo escrito (antes se esperaba solo el
      // tope de `plazos`, y `banderas_legales`, que va después, podía no estar todavía).
      await expect
        .poll(async () => (await asientosDesde(desde, CLAVES)).map((a) => a.clave).sort(), { timeout: 15_000 })
        .toEqual([...CLAVES].sort());
      // Las sub-claves que la pantalla no toca se conservan.
      expect(await valorEnBase("plazos")).toEqual({ ...plazos, pena_preventa_tope: topeNuevo });
      expect(await valorEnBase("banderas_legales")).toEqual({
        ...banderas,
        consentimiento_expreso_clabe: !banderas.consentimiento_expreso_clabe,
      });

      // Bitácora: el interruptor y las cuatro claves de las reglas, todas de la administradora de la sesión.
      const asientos = await asientosDesde(desde, CLAVES);
      expect(asientos.map((a) => a.clave).sort()).toEqual([...CLAVES].sort());
      const yo = await idAdminSesion();
      for (const a of asientos) expect([a.rol, a.activa, a.actor], a.clave).toEqual(["administradora", true, yo]);
      const dePlazos = asientos.find((a) => a.clave === "plazos")!;
      expect(dePlazos.antes).toEqual(plazos);
      expect(dePlazos.despues).toEqual({ ...plazos, pena_preventa_tope: topeNuevo });
    } finally {
      await restaurar(page, originales, desde);
    }
  });
});
