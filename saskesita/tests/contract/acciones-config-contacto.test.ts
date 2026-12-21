/**
 * B7-bis T7 (P16/5) · Contacto de Configuración: el correo y el WhatsApp que la tienda web enseña
 * (pie, /contacto, botones de WhatsApp y los correos de la tienda) se revisan antes de guardarse.
 * Un correo mal escrito o un WhatsApp sin la lada de México (wa.me la necesita) dejaban enlaces
 * muertos sin que la dueña lo supiera. Vacíos se siguen aceptando: la tienda web solo oculta el dato.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  crearClienteAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
  updateTag: vi.fn(),
  after: vi.fn(),
  capturarError: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import { guardarConfigAction } from "@/lib/datos/acciones-config";

const ERROR_CORREO = "El correo no es válido: escríbelo completo, como nombre@dominio.com.";
const ERROR_WHATSAPP = "Escribe el WhatsApp con la lada de México: +52 y los 10 dígitos.";

/** Sesión falsa: `configuracion` guarda con `upsert`; la bitácora, con `insert`. */
function sesion() {
  const upsert = vi.fn(async () => ({ error: null }));
  m.createClient.mockResolvedValue({
    from: vi.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { valor: {} }, error: null }) }) }),
      upsert,
    })),
    auth: { getUser: async () => ({ data: { user: { id: "uid-jefa" } }, error: null }) },
  });
  m.crearClienteAdmin.mockReturnValue({ from: vi.fn(() => ({ insert: vi.fn(async () => ({ error: null })) })) });
  return upsert;
}

const CONTACTO = {
  whatsapp: "+52 744 000 1122",
  email: "hola@saskesita.test",
  ciudad: "Acapulco, Guerrero",
  facebook: "",
  instagram: "",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: true });
});

describe("guardarConfigAction · contacto", () => {
  it("con el correo y el WhatsApp bien escritos guarda, sin espacios de más", async () => {
    const upsert = sesion();
    expect(
      await guardarConfigAction("contacto", { ...CONTACTO, email: "  hola@saskesita.test ", whatsapp: " 52 (744) 000-1122 " }),
    ).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith(
      { clave: "contacto", valor: { ...CONTACTO, whatsapp: "52 (744) 000-1122" } },
      { onConflict: "clave" },
    );
  });

  it("el WhatsApp con el 1 de celular (+52 1 y los 10 dígitos) se guarda, como el teléfono de la compra", async () => {
    // Misma regla que telefonoMx (src/lib/validacion.ts) y crear_pedido (0046): 52 o 521 delante.
    const upsert = sesion();
    expect(await guardarConfigAction("contacto", { ...CONTACTO, whatsapp: "+52 1 744 000 1122" })).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith(
      { clave: "contacto", valor: { ...CONTACTO, whatsapp: "+52 1 744 000 1122" } },
      { onConflict: "clave" },
    );
  });

  it("un correo sin arroba, sin dominio o con espacios no se guarda", async () => {
    const upsert = sesion();
    for (const email of ["hola.saskesita.test", "hola@saskesita", "ho la@saskesita.test", "@saskesita.test"]) {
      expect(await guardarConfigAction("contacto", { ...CONTACTO, email }), email).toEqual({ ok: false, error: ERROR_CORREO });
    }
    expect(upsert).not.toHaveBeenCalled();
  });

  it("un WhatsApp sin la lada 52, con dígitos de más o de menos, o con letras no se guarda", async () => {
    const upsert = sesion();
    for (const whatsapp of [
      "744 000 1122",
      "+52 744 000 112",
      "+52 744 000 11223",
      "+52 744 OOO 1122",
      "+1 744 000 1122",
      "+52 044 000 1122",
      "+52 1 744 000 112",
      "+52 1 044 000 1122",
    ]) {
      expect(await guardarConfigAction("contacto", { ...CONTACTO, whatsapp }), whatsapp).toEqual({
        ok: false,
        error: ERROR_WHATSAPP,
      });
    }
    expect(upsert).not.toHaveBeenCalled();
  });

  it("vacíos se aceptan: la tienda web solo deja de enseñar ese dato", async () => {
    const upsert = sesion();
    expect(await guardarConfigAction("contacto", { ...CONTACTO, email: " ", whatsapp: "" })).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith(
      { clave: "contacto", valor: { ...CONTACTO, email: "", whatsapp: "" } },
      { onConflict: "clave" },
    );
  });
});
