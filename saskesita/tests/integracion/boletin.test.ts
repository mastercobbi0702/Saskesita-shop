/**
 * Pruebas de INTEGRACIÓN del boletín (migración 0024) contra la Supabase LOCAL.
 *
 * Ejercitan la RPC SECURITY DEFINER `suscribir_boletin(email)`: el ÚNICO camino
 * de alta pública (la tabla `suscriptores` no expone INSERT a anon). Contrato
 * real: devuelve 'ok' (alta o reactivación idempotente, email normalizado a
 * minúsculas/sin espacios) o 'invalido' (no pasa la validación de formato).
 *
 * Se SALTAN si no hay credenciales (CI sin Docker). Los correos llevan la MARCA
 * y se borran en `afterAll` (limpieza propia: `limpiarPorMarca` no conoce la
 * tabla `suscriptores`).
 */
import { afterAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";

const HAY_DB = credencialesPresentes();

/** Lee un suscriptor por email exacto con service_role (omite RLS). */
async function suscriptorDe(
  email: string,
): Promise<{ email: string; activo: boolean } | null> {
  const { data } = await admin()
    .from("suscriptores")
    .select("email, activo")
    .eq("email", email)
    .maybeSingle();
  return (data as { email: string; activo: boolean } | null) ?? null;
}

describe.skipIf(!HAY_DB)("Integración · boletín (suscribir_boletin)", () => {
  afterAll(async () => {
    await admin().from("suscriptores").delete().like("email", `${MARCA}-%`);
  });

  it("alta nueva: devuelve 'ok' y crea el suscriptor activo", async () => {
    const email = `${MARCA}-alta@saskesita.test`;
    const { data, error } = await anonimo().rpc("suscribir_boletin", {
      p_email: email,
    });
    expect(error).toBeNull();
    expect(data).toBe("ok");
    const fila = await suscriptorDe(email);
    expect(fila).not.toBeNull();
    expect(fila!.activo).toBe(true);
  });

  it("normaliza el correo: minúsculas y sin espacios alrededor", async () => {
    const email = `${MARCA}-mayus@saskesita.test`;
    const { data } = await anonimo().rpc("suscribir_boletin", {
      p_email: `   ${email.toUpperCase()}   `,
    });
    expect(data).toBe("ok");
    // Se guardó en minúsculas (la versión en mayúsculas NO existe).
    expect(await suscriptorDe(email)).not.toBeNull();
    expect(await suscriptorDe(email.toUpperCase())).toBeNull();
  });

  it("duplicado idempotente: repetir el alta devuelve 'ok' sin error ni fila extra", async () => {
    const email = `${MARCA}-dupe@saskesita.test`;
    const primera = await anonimo().rpc("suscribir_boletin", { p_email: email });
    const segunda = await anonimo().rpc("suscribir_boletin", { p_email: email });
    expect(primera.data).toBe("ok");
    expect(segunda.error).toBeNull();
    expect(segunda.data).toBe("ok"); // no truena por el unique(email)
    const { count } = await admin()
      .from("suscriptores")
      .select("id", { count: "exact", head: true })
      .eq("email", email);
    expect(count).toBe(1); // una sola fila
  });

  it("reactiva a un suscriptor dado de baja (activo=false → true)", async () => {
    const email = `${MARCA}-baja@saskesita.test`;
    await anonimo().rpc("suscribir_boletin", { p_email: email });
    await admin()
      .from("suscriptores")
      .update({ activo: false })
      .eq("email", email);
    const { data } = await anonimo().rpc("suscribir_boletin", {
      p_email: email,
    });
    expect(data).toBe("ok");
    const fila = await suscriptorDe(email);
    expect(fila!.activo).toBe(true);
  });

  it("rechaza correos inválidos con 'invalido' y no inserta nada", async () => {
    // Formatos que la regex de la RPC debe rechazar: sin arroba, sin dominio
    // con punto, con espacios, vacío y null.
    const invalidos = [
      `${MARCA}-sin-arroba.test`,
      `${MARCA}-sin-punto@dominio`,
      `${MARCA} con-espacios@x.test`,
      "",
    ];
    for (const email of invalidos) {
      const { data, error } = await anonimo().rpc("suscribir_boletin", {
        p_email: email,
      });
      expect(error).toBeNull();
      expect(data).toBe("invalido");
    }
    const nulo = await anonimo().rpc("suscribir_boletin", { p_email: null });
    expect(nulo.data).toBe("invalido");
    // Ninguno de los intentos inválidos dejó fila.
    const { count } = await admin()
      .from("suscriptores")
      .select("id", { count: "exact", head: true })
      .like("email", `%${MARCA}-sin-%`);
    expect(count).toBe(0);
  });
});
