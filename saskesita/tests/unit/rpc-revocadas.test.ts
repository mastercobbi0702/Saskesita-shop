/**
 * 3k · Lo que el encendido (0036_activar.sql) y el cierre (0037) les quitan a
 * anon y authenticated ya no lo llama la tienda web con la sesión (spec pedido
 * confiable §2.2 punto 4, §2.3 y §13.4). Si una de estas llamadas quedara, se
 * rompería en el momento de encender (o de aplicar la 0037) sin aviso previo.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const r = join(dir, n);
    if (statSync(r).isDirectory()) return archivos(r);
    return /\.(ts|tsx)$/.test(n) ? [r] : [];
  });
}

const FUENTES = archivos(SRC)
  .filter((f) => !f.endsWith(join("types", "supabase.ts")))
  .map((f) => ({ ruta: relative(SRC, f), texto: readFileSync(f, "utf8") }));

/** Archivos que llaman `.rpc("<nombre>"` (con o sin salto de línea antes del nombre). */
function llamadas(nombre: string): string[] {
  const re = new RegExp(`rpc\\(\\s*["'\`]${nombre}["'\`]`);
  return FUENTES.filter((f) => re.test(f.texto)).map((f) => f.ruta);
}

describe("Unit · RPC que el encendido y la 0037 revocan", () => {
  it.each([
    "validar_pago",
    "validar_pago_saldo",
    "cancelar_pedido",
    "registrar_pago_efectivo",
    "obtener_pedido_publico",
    "crear_pago_saldo_preventa",
  ])("la tienda web ya no llama %s", (nombre) => {
    expect(llamadas(nombre)).toEqual([]);
  });

  it("crear_pedido solo lo llama crearPedidoAction (service role, 3h)", () => {
    expect(llamadas("crear_pedido")).toEqual([join("lib", "datos", "acciones-pedido.ts")]);
  });

  it("consumir_rate_limit solo lo llama rate-limit.ts", () => {
    expect(llamadas("consumir_rate_limit")).toEqual([join("lib", "seguridad", "rate-limit.ts")]);
  });

  it("suscribir_boletin y baja_boletin solo las llama acciones-boletin.ts (service role, 0050)", () => {
    const acciones = [join("lib", "datos", "acciones-boletin.ts")];
    expect(llamadas("suscribir_boletin")).toEqual(acciones);
    expect(llamadas("baja_boletin")).toEqual(acciones);
  });

  it("fuera de rate-limit.ts, dentroDelLimite solo se llama con el cliente admin", () => {
    const conSesion = FUENTES.filter((f) => f.ruta !== join("lib", "seguridad", "rate-limit.ts")).flatMap((f) =>
      [...f.texto.matchAll(/dentroDelLimite\(\s*([A-Za-z_$][\w$]*)/g)]
        .filter((m) => m[1] !== "admin")
        .map((m) => `${f.ruta}: ${m[0]}`),
    );
    expect(conSesion).toEqual([]);
  });

  it("nadie importa obtenerPedidoPublico (su RPC la revoca el encendido)", () => {
    const importan = FUENTES.filter(
      (f) => f.ruta !== join("lib", "datos", "pedidos.ts") && /\bobtenerPedidoPublico\b/.test(f.texto),
    ).map((f) => f.ruta);
    expect(importan).toEqual([]);
  });

  it("las seis funciones de la clienta del chat solo las llaman los archivos del chat con service role (G24)", () => {
    const acciones = join("lib", "datos", "acciones-chat.ts");
    expect(llamadas("mensajes_clienta").sort()).toEqual([join("lib", "chat", "leer.ts"), acciones].sort());
    for (const nombre of [
      "enviar_mensaje_clienta",
      "autorizar_foto_clienta",
      "registrar_foto_clienta",
      "marcar_leida_clienta",
    ]) {
      expect(llamadas(nombre)).toEqual([acciones]);
    }
    expect(llamadas("foto_clienta").sort()).toEqual(
      [
        join("app", "(tienda)", "cuenta", "mensajes", "foto", "[id]", "route.ts"),
        join("app", "(tienda)", "pedido", "[numero]", "mensajes", "foto", "[id]", "route.ts"),
      ].sort(),
    );
  });
});
