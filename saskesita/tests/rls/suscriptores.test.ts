/**
 * Pruebas de RLS de la tabla `suscriptores` (migración 0024) contra la
 * Supabase LOCAL.
 *
 * La tabla tiene RLS habilitado y SOLO la política `suscriptores_admin_all`
 * (es_admin): la lista de correos del boletín es dato personal y NADIE salvo
 * el admin debe poder leerla. El alta pública ocurre exclusivamente vía la RPC
 * SECURITY DEFINER `suscribir_boletin` (sin INSERT directo para anon/cliente).
 *
 * Se SALTAN si no hay credenciales (CI sin Docker).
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
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("RLS · suscriptores (boletín)", () => {
  let cliente: UsuarioPrueba;
  let adminUser: UsuarioPrueba;
  const EMAIL = `${MARCA}-boletin-rls@saskesita.test`;

  beforeAll(async () => {
    cliente = await crearUsuario();
    adminUser = await crearAdmin();
    // Siembra por el ÚNICO camino público: la RPC.
    const { data, error } = await anonimo().rpc("suscribir_boletin", {
      p_email: EMAIL,
    });
    if (error || data !== "ok")
      throw new Error(`siembra boletín: ${error?.message ?? data}`);
  });

  afterAll(async () => {
    await admin().from("suscriptores").delete().like("email", `${MARCA}-%`);
    await limpiarTodo();
  });

  // ───────────────────── Lectura: solo admin ─────────────────────
  it("un visitante ANÓNIMO no puede leer suscriptores", async () => {
    const { data } = await anonimo()
      .from("suscriptores")
      .select("email")
      .eq("email", EMAIL);
    expect(data ?? []).toEqual([]); // la fila existe pero RLS la oculta
  });

  it("un CLIENTE autenticado (no admin) tampoco puede leer suscriptores", async () => {
    const { data } = await cliente.sb
      .from("suscriptores")
      .select("email")
      .eq("email", EMAIL);
    expect(data ?? []).toEqual([]);
  });

  it("un ADMIN (usuarios_admin) sí puede leer la lista", async () => {
    const { data, error } = await adminUser.sb
      .from("suscriptores")
      .select("email, activo")
      .eq("email", EMAIL);
    expect(error).toBeNull();
    expect((data ?? []).map((s) => s.email)).toContain(EMAIL);
  });

  // ───────────────────── Escritura directa: prohibida ─────────────────────
  it("un ANÓNIMO no puede INSERTAR directamente en suscriptores", async () => {
    const { error } = await anonimo()
      .from("suscriptores")
      .insert({ email: `${MARCA}-directo-anon@saskesita.test` });
    expect(error).not.toBeNull();
  });

  it("un CLIENTE no puede INSERTAR directamente en suscriptores", async () => {
    const { error } = await cliente.sb
      .from("suscriptores")
      .insert({ email: `${MARCA}-directo-cli@saskesita.test` });
    expect(error).not.toBeNull();
  });

  it("un CLIENTE no puede ACTUALIZAR un suscriptor (darlo de baja)", async () => {
    const { data } = await cliente.sb
      .from("suscriptores")
      .update({ activo: false })
      .eq("email", EMAIL)
      .select();
    expect(data ?? []).toEqual([]); // RLS no expone la fila → 0 afectadas
    const real = await admin()
      .from("suscriptores")
      .select("activo")
      .eq("email", EMAIL)
      .single();
    expect(real.data!.activo).toBe(true); // intacto
  });

  it("un ANÓNIMO no puede BORRAR suscriptores", async () => {
    const { data } = await anonimo()
      .from("suscriptores")
      .delete()
      .eq("email", EMAIL)
      .select();
    expect(data ?? []).toEqual([]);
    const sigue = await admin()
      .from("suscriptores")
      .select("id")
      .eq("email", EMAIL)
      .maybeSingle();
    expect(sigue.data).not.toBeNull(); // sigue existiendo
  });

  // ───────────────── El flujo permitido SÍ funciona (RPC) ─────────────────
  it("el alta vía RPC funciona para el ANÓNIMO (flujo permitido)", async () => {
    const email = `${MARCA}-alta-anon@saskesita.test`;
    const { data, error } = await anonimo().rpc("suscribir_boletin", {
      p_email: email,
    });
    expect(error).toBeNull();
    expect(data).toBe("ok");
    // La fila quedó (verificado con service_role, que omite RLS).
    const fila = await admin()
      .from("suscriptores")
      .select("email")
      .eq("email", email)
      .maybeSingle();
    expect(fila.data).not.toBeNull();
  });

  it("el alta vía RPC también funciona para un CLIENTE autenticado", async () => {
    const email = `${MARCA}-alta-cli@saskesita.test`;
    const { data, error } = await cliente.sb.rpc("suscribir_boletin", {
      p_email: email,
    });
    expect(error).toBeNull();
    expect(data).toBe("ok");
  });
});
