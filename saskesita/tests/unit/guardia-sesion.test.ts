/**
 * B1 T5 · La guardia del proxy (F13/4, F13/5).
 *
 * `decidirRedireccion` es la regla pura que decide a dónde va cada petición:
 * sin sesión al login, con 2FA pendiente al código, y con ENFORCE_2FA el
 * personal sin factor a la página de Seguridad, sin bucle. Con sesión, /login
 * y /registro llevan al personal activo a /panel y a la clienta a /cuenta
 * (D1, decisión del 2026-12-23). Las consultas son
 * falsas y cuentan cuántas veces se llaman: el proxy no debe gastar red en
 * rutas que no la necesitan.
 *
 * También cubre `necesitaSegundoFactor` (falla cerrado),
 * `faltaEnrolarSegundoFactor` (falla abierto) y `redirigirConCookies`, que no
 * debe perder las cookies de la sesión renovada al redirigir.
 */
import { NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { decidirRedireccion, type EntradaGuardia } from "@/lib/auth/guardia";
import {
  faltaEnrolarSegundoFactor,
  necesitaSegundoFactor,
  redirigirConCookies,
} from "@/lib/auth/middleware";

type Respuestas = {
  requiere2fa?: boolean;
  faltaEnrolar?: boolean;
  soyPersonal?: boolean;
};

function consultasFalsas(r: Respuestas = {}) {
  return {
    requiere2fa: vi.fn(async () => r.requiere2fa ?? false),
    faltaEnrolar: vi.fn(async () => r.faltaEnrolar ?? false),
    soyPersonal: vi.fn(async () => r.soyPersonal ?? false),
  };
}

function entrada(
  ruta: string,
  o: Partial<Omit<EntradaGuardia, "ruta" | "consultas">> & {
    consultas?: ReturnType<typeof consultasFalsas>;
  } = {},
) {
  const consultas = o.consultas ?? consultasFalsas();
  const e: EntradaGuardia = {
    ruta,
    busqueda: o.busqueda ?? "",
    hayUsuario: o.hayUsuario ?? true,
    exigir2fa: o.exigir2fa ?? false,
    consultas,
  };
  return { e, consultas };
}

describe("decidirRedireccion · sin sesión", () => {
  it("el panel manda al login con la ruta y la búsqueda en redirect", async () => {
    const { e, consultas } = entrada("/panel/pedidos", {
      hayUsuario: false,
      busqueda: "?estado=pagado",
    });
    expect(await decidirRedireccion(e)).toBe(
      "/login?redirect=%2Fpanel%2Fpedidos%3Festado%3Dpagado",
    );
    expect(consultas.requiere2fa).not.toHaveBeenCalled();
  });

  it("Mi cuenta manda al login con su ruta", async () => {
    const { e } = entrada("/cuenta/puntos", { hayUsuario: false });
    expect(await decidirRedireccion(e)).toBe("/login?redirect=%2Fcuenta%2Fpuntos");
  });

  it("la tienda pública no redirige", async () => {
    const { e, consultas } = entrada("/catalogo", { hayUsuario: false });
    expect(await decidirRedireccion(e)).toBeNull();
    expect(consultas.requiere2fa).not.toHaveBeenCalled();
  });

  it("una ruta que solo empieza con las mismas letras no es del panel ni de la cuenta", async () => {
    expect(await decidirRedireccion(entrada("/panelito", { hayUsuario: false }).e)).toBeNull();
    expect(await decidirRedireccion(entrada("/cuentas", { hayUsuario: false }).e)).toBeNull();
  });
});

describe("decidirRedireccion · panel con sesión", () => {
  it("con 2FA pendiente va al código, con la ruta y la búsqueda en redirect", async () => {
    const consultas = consultasFalsas({ requiere2fa: true });
    const { e } = entrada("/panel/x", { busqueda: "?y=1", consultas });
    expect(await decidirRedireccion(e)).toBe("/verificar-2fa?redirect=%2Fpanel%2Fx%3Fy%3D1");
    expect(consultas.requiere2fa).toHaveBeenCalledTimes(1);
  });

  it("ENFORCE: el personal sin factor va a la página de Seguridad", async () => {
    const consultas = consultasFalsas({ faltaEnrolar: true, soyPersonal: true });
    const { e } = entrada("/panel/pedidos", { exigir2fa: true, consultas });
    expect(await decidirRedireccion(e)).toBe("/panel/seguridad/2fa");
    expect(consultas.requiere2fa).toHaveBeenCalledTimes(1);
  });

  it("ENFORCE: en la propia página de Seguridad no redirige (no hay bucle)", async () => {
    const consultas = consultasFalsas({ faltaEnrolar: true, soyPersonal: true });
    const { e } = entrada("/panel/seguridad/2fa", { exigir2fa: true, consultas });
    expect(await decidirRedireccion(e)).toBeNull();
  });

  it("ENFORCE: una clienta sin factor no va a Seguridad (el layout la manda a /cuenta)", async () => {
    const consultas = consultasFalsas({ faltaEnrolar: true, soyPersonal: false });
    const { e } = entrada("/panel", { exigir2fa: true, consultas });
    expect(await decidirRedireccion(e)).toBeNull();
  });

  it("ENFORCE: con factor ya dado de alta no pregunta si es del personal", async () => {
    const consultas = consultasFalsas({ faltaEnrolar: false, soyPersonal: true });
    const { e } = entrada("/panel", { exigir2fa: true, consultas });
    expect(await decidirRedireccion(e)).toBeNull();
    expect(consultas.soyPersonal).not.toHaveBeenCalled();
  });

  it("ENFORCE apagado: no llama faltaEnrolar ni soyPersonal", async () => {
    const consultas = consultasFalsas({ faltaEnrolar: true, soyPersonal: true });
    const { e } = entrada("/panel/pedidos", { exigir2fa: false, consultas });
    expect(await decidirRedireccion(e)).toBeNull();
    expect(consultas.faltaEnrolar).not.toHaveBeenCalled();
    expect(consultas.soyPersonal).not.toHaveBeenCalled();
  });
});

describe("decidirRedireccion · login y registro con sesión", () => {
  it("/login va a /cuenta; con 2FA pendiente, a /verificar-2fa", async () => {
    expect(await decidirRedireccion(entrada("/login").e)).toBe("/cuenta");
    const consultas = consultasFalsas({ requiere2fa: true });
    expect(await decidirRedireccion(entrada("/login", { consultas }).e)).toBe("/verificar-2fa");
    expect(consultas.requiere2fa).toHaveBeenCalledTimes(1);
  });

  it("el personal activo va de /login y /registro a /panel; la clienta, el personal dado de baja o sin fila en usuarios_admin, a /cuenta (D1)", async () => {
    for (const ruta of ["/login", "/registro"]) {
      const personal = consultasFalsas({ soyPersonal: true });
      expect(await decidirRedireccion(entrada(ruta, { consultas: personal }).e), ruta).toBe("/panel");
      expect(personal.soyPersonal).toHaveBeenCalledTimes(1);
      // soy_personal() da falso a quien no tiene fila activa en usuarios_admin.
      const clienta = consultasFalsas({ soyPersonal: false });
      expect(await decidirRedireccion(entrada(ruta, { consultas: clienta }).e), ruta).toBe("/cuenta");
    }
  });

  it("con 2FA pendiente, el personal va al código y no se pregunta si es del personal", async () => {
    const consultas = consultasFalsas({ requiere2fa: true, soyPersonal: true });
    expect(await decidirRedireccion(entrada("/login", { consultas }).e)).toBe("/verificar-2fa");
    expect(consultas.soyPersonal).not.toHaveBeenCalled();
  });

  it("respeta un redirect interno", async () => {
    const { e } = entrada("/login", { busqueda: "?redirect=/cuenta/puntos" });
    expect(await decidirRedireccion(e)).toBe("/cuenta/puntos");
  });

  it("con un redirect interno, el personal va ahí sin consultar su rol", async () => {
    const consultas = consultasFalsas({ soyPersonal: true });
    const { e } = entrada("/login", { busqueda: "?redirect=%2Fpanel%2Fpedidos", consultas });
    expect(await decidirRedireccion(e)).toBe("/panel/pedidos");
    expect(consultas.soyPersonal).not.toHaveBeenCalled();
  });

  it("un redirect a otro dominio cae en /cuenta; al personal, en /panel", async () => {
    const { e } = entrada("/login", { busqueda: "?redirect=//evil.com" });
    expect(await decidirRedireccion(e)).toBe("/cuenta");
    const consultas = consultasFalsas({ soyPersonal: true });
    expect(
      await decidirRedireccion(entrada("/login", { busqueda: "?redirect=//evil.com", consultas }).e),
    ).toBe("/panel");
  });

  it("ENFORCE: el personal sin factor va de /login a /panel y de ahí a Seguridad, que ya no redirige (sin bucle)", async () => {
    // Sigue las redirecciones como el navegador, con un tope para detectar un bucle.
    for (const inicio of ["/login", "/registro"]) {
      const consultas = consultasFalsas({ faltaEnrolar: true, soyPersonal: true });
      const visitadas = [inicio];
      let destino = await decidirRedireccion(entrada(inicio, { exigir2fa: true, consultas }).e);
      while (destino && visitadas.length < 6) {
        visitadas.push(destino);
        destino = await decidirRedireccion(entrada(destino, { exigir2fa: true, consultas }).e);
      }
      expect(visitadas).toEqual([inicio, "/panel", "/panel/seguridad/2fa"]);
    }
  });

  it("con 2FA pendiente lleva el redirect interno al código, y descarta el externo", async () => {
    const pendiente = () => consultasFalsas({ requiere2fa: true });
    expect(
      await decidirRedireccion(
        entrada("/login", { busqueda: "?redirect=%2Fpanel%2Fpedidos", consultas: pendiente() }).e,
      ),
    ).toBe("/verificar-2fa?redirect=%2Fpanel%2Fpedidos");
    expect(
      await decidirRedireccion(
        entrada("/login", { busqueda: "?redirect=//evil.com", consultas: pendiente() }).e,
      ),
    ).toBe("/verificar-2fa");
  });

  it("/registro se comporta igual que /login", async () => {
    expect(await decidirRedireccion(entrada("/registro").e)).toBe("/cuenta");
    expect(
      await decidirRedireccion(entrada("/registro", { busqueda: "?redirect=/cuenta/puntos" }).e),
    ).toBe("/cuenta/puntos");
    expect(
      await decidirRedireccion(entrada("/registro", { busqueda: "?redirect=//evil.com" }).e),
    ).toBe("/cuenta");
    const personal = consultasFalsas({ soyPersonal: true });
    expect(
      await decidirRedireccion(
        entrada("/registro", { busqueda: "?redirect=//evil.com", consultas: personal }).e,
      ),
    ).toBe("/panel");
    const consultas = consultasFalsas({ requiere2fa: true });
    expect(await decidirRedireccion(entrada("/registro", { consultas }).e)).toBe("/verificar-2fa");
  });

  it("una ruta pública con sesión no redirige y no consulta requiere2fa", async () => {
    const consultas = consultasFalsas({ requiere2fa: true, faltaEnrolar: true, soyPersonal: true });
    const { e } = entrada("/catalogo", { exigir2fa: true, consultas });
    expect(await decidirRedireccion(e)).toBeNull();
    expect(consultas.requiere2fa).not.toHaveBeenCalled();
    expect(consultas.faltaEnrolar).not.toHaveBeenCalled();
    expect(consultas.soyPersonal).not.toHaveBeenCalled();
  });
});

type Resultado = { data: unknown; error: { message: string } | null } | Error;

function clienteMfa(aal: Resultado, factores: Resultado) {
  const responder = (r: Resultado) =>
    vi.fn(async () => {
      if (r instanceof Error) throw r;
      return r;
    });
  const mfa = {
    getAuthenticatorAssuranceLevel: responder(aal),
    listFactors: responder(factores),
  };
  return {
    sb: { auth: { mfa } } as unknown as Parameters<typeof necesitaSegundoFactor>[0],
    mfa,
  };
}

const nivel = (currentLevel: string, nextLevel: string): Resultado => ({
  data: { currentLevel, nextLevel, currentAuthenticationMethods: [] },
  error: null,
});
const FALLA: Resultado = { data: null, error: { message: "no se pudo leer" } };
const VERIFICADO = { id: "f1", factor_type: "totp", status: "verified" };
const SIN_VERIFICAR = { id: "f2", factor_type: "totp", status: "unverified" };

describe("necesitaSegundoFactor (falla cerrado)", () => {
  it("aal1 con factor (aal1/aal2) pide el código; aal2/aal2 no", async () => {
    expect(await necesitaSegundoFactor(clienteMfa(nivel("aal1", "aal2"), FALLA).sb)).toBe(true);
    expect(await necesitaSegundoFactor(clienteMfa(nivel("aal2", "aal2"), FALLA).sb)).toBe(false);
  });

  it("sin cuenta con factor (aal1/aal1) no pide el código", async () => {
    expect(await necesitaSegundoFactor(clienteMfa(nivel("aal1", "aal1"), FALLA).sb)).toBe(false);
  });

  it("si no lee el nivel y hay un factor verificado, pide el código", async () => {
    const { sb } = clienteMfa(FALLA, {
      data: { all: [VERIFICADO], totp: [VERIFICADO] },
      error: null,
    });
    expect(await necesitaSegundoFactor(sb)).toBe(true);
  });

  it("si no lee el nivel y no hay factores verificados, no pide el código", async () => {
    const { sb } = clienteMfa(FALLA, {
      data: { all: [SIN_VERIFICAR], totp: [] },
      error: null,
    });
    expect(await necesitaSegundoFactor(sb)).toBe(false);
  });

  it("si las dos consultas fallan (con error o tronando), pide el código", async () => {
    expect(await necesitaSegundoFactor(clienteMfa(FALLA, FALLA).sb)).toBe(true);
    expect(
      await necesitaSegundoFactor(clienteMfa(new Error("red"), new Error("red")).sb),
    ).toBe(true);
  });
});

describe("faltaEnrolarSegundoFactor (falla abierto)", () => {
  it("aal1/aal1 (sin factor) da verdadero", async () => {
    expect(await faltaEnrolarSegundoFactor(clienteMfa(nivel("aal1", "aal1"), FALLA).sb)).toBe(true);
  });

  it("con factor (aal1/aal2 o aal2/aal2) da falso", async () => {
    expect(await faltaEnrolarSegundoFactor(clienteMfa(nivel("aal1", "aal2"), FALLA).sb)).toBe(false);
    expect(await faltaEnrolarSegundoFactor(clienteMfa(nivel("aal2", "aal2"), FALLA).sb)).toBe(false);
  });

  it("un error da falso (no empuja a nadie a un bucle)", async () => {
    expect(await faltaEnrolarSegundoFactor(clienteMfa(FALLA, FALLA).sb)).toBe(false);
    expect(await faltaEnrolarSegundoFactor(clienteMfa(new Error("red"), FALLA).sb)).toBe(false);
  });
});

describe("redirigirConCookies", () => {
  it("copia al redirect las cookies de la sesión renovada", () => {
    const renovada = NextResponse.next();
    renovada.cookies.set("sb-prueba-auth-token", "sesion-renovada", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 3600,
    });
    renovada.cookies.set("sb-prueba-auth-token.1", "segunda-parte", { path: "/" });

    const r = redirigirConCookies(
      new URL("http://localhost:3100/login?redirect=%2Fpanel"),
      renovada,
    );

    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe("http://localhost:3100/login?redirect=%2Fpanel");
    expect(r.cookies.get("sb-prueba-auth-token")).toMatchObject({
      value: "sesion-renovada",
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 3600,
    });
    expect(r.cookies.get("sb-prueba-auth-token.1")?.value).toBe("segunda-parte");
  });

  it("sin cookies renovadas, el redirect sale sin cookies", () => {
    const r = redirigirConCookies(new URL("http://localhost:3100/cuenta"), NextResponse.next());
    expect(r.cookies.getAll()).toEqual([]);
  });
});
