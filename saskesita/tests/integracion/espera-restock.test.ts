/**
 * Lista de espera de reabastecimiento ("avísame cuando vuelva", migración 0032).
 *
 * Verifica el alta pública (función SECURITY DEFINER), su idempotencia y
 * anti-enumeración, que la tabla esté CERRADA a `anon` por RLS, y que la
 * demanda agregada del panel exija rol de admin.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { crearVariante, limpiarTodo, type Variante } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("Espera de reabastecimiento (0032)", () => {
  let agotada: Variante;
  let jefa: UsuarioPrueba;
  const correo = `${MARCA}-espera@saskesita.test`;

  beforeAll(async () => {
    // Producto de contado AGOTADO: el caso real de uso.
    agotada = await crearVariante({ precio: 800, stock: 0 });
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await admin().from("espera_restock").delete().like("email", `${MARCA}%`);
    await limpiarTodo();
  }, 120_000);

  it("un visitante anónimo puede registrarse para el aviso", async () => {
    const { data, error } = await anonimo().rpc("suscribir_espera_restock", {
      p_variante_id: agotada.varianteId,
      p_email: correo,
    });
    expect(error, error?.message).toBeNull();
    expect(data).toBe("ok");

    const { data: filas } = await admin()
      .from("espera_restock")
      .select("email, avisado_en")
      .eq("variante_id", agotada.varianteId);
    expect(filas?.length).toBe(1);
    expect(filas?.[0]?.email).toBe(correo);
    expect(filas?.[0]?.avisado_en, "nace sin avisar").toBeNull();
  }, 120_000);

  it("registrarse dos veces no duplica y NO revela que ya estaba", async () => {
    const segunda = await anonimo().rpc("suscribir_espera_restock", {
      p_variante_id: agotada.varianteId,
      p_email: correo,
    });
    // Anti-enumeración: misma respuesta que en el alta nueva.
    expect(segunda.error).toBeNull();
    expect(segunda.data).toBe("ok");

    const { count } = await admin()
      .from("espera_restock")
      .select("*", { count: "exact", head: true })
      .eq("variante_id", agotada.varianteId);
    expect(count, "sigue habiendo una sola fila").toBe(1);
  }, 120_000);

  it("normaliza el correo y rechaza los mal formados", async () => {
    const mayus = await anonimo().rpc("suscribir_espera_restock", {
      p_variante_id: agotada.varianteId,
      p_email: `  ${MARCA}-MAYUS@Saskesita.TEST  `,
    });
    expect(mayus.data).toBe("ok");
    const { data } = await admin()
      .from("espera_restock")
      .select("email")
      .eq("email", `${MARCA}-mayus@saskesita.test`.toLowerCase());
    expect(data?.length, "se guarda en minúsculas y sin espacios").toBe(1);

    const malo = await anonimo().rpc("suscribir_espera_restock", {
      p_variante_id: agotada.varianteId,
      p_email: "no-es-correo",
    });
    expect(malo.data).toBe("invalido");
  }, 120_000);

  it("rechaza una variante inexistente sin filtrar información", async () => {
    const r = await anonimo().rpc("suscribir_espera_restock", {
      p_variante_id: "00000000-0000-0000-0000-000000000000",
      p_email: correo,
    });
    expect(r.data).toBe("no_disponible");
  }, 120_000);

  it("la tabla está CERRADA a anónimos y a clientes normales (RLS)", async () => {
    const anon = await anonimo().from("espera_restock").select("email");
    expect(anon.data ?? [], "anon no debe leer los correos").toHaveLength(0);

    const cliente = await crearUsuario();
    const suyo = await cliente.sb.from("espera_restock").select("email");
    expect(suyo.data ?? [], "un cliente tampoco").toHaveLength(0);

    // Y no puede insertar saltándose la función.
    const insercion = await anonimo().from("espera_restock").insert({
      variante_id: agotada.varianteId,
      email: "colado@saskesita.test",
    });
    expect(insercion.error, "INSERT directo debe fallar").not.toBeNull();
  }, 180_000);

  it("la demanda agregada exige rol de admin y reporta los conteos", async () => {
    // Un cliente normal NO puede consultarla.
    const cliente = await crearUsuario();
    const negado = await cliente.sb.rpc("demanda_en_espera");
    expect(negado.error?.message ?? "").toMatch(/NO_AUTORIZADO/);

    // La admin sí, y ve a la gente esperando esta variante.
    const { data, error } = await jefa.sb.rpc("demanda_en_espera");
    expect(error, error?.message).toBeNull();
    const fila = (
      (data ?? []) as {
        variante_id: string;
        en_espera: number;
        sin_avisar: number;
        disponible: number;
      }[]
    ).find((d) => d.variante_id === agotada.varianteId);

    expect(fila, "la variante agotada debe aparecer en la demanda").toBeDefined();
    expect(Number(fila!.en_espera)).toBeGreaterThanOrEqual(2);
    expect(Number(fila!.sin_avisar)).toBeGreaterThanOrEqual(2);
    expect(Number(fila!.disponible), "sigue agotada").toBe(0);
  }, 180_000);
});
