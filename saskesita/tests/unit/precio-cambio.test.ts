/**
 * B2 T6 · A/H1 · El mensaje de `PRECIO_CAMBIO` en el checkout.
 *
 * `errorDePrecio(codigo, detalle)` lee el `error.details` de crear_pedido
 * (JSON `{productos:[{producto, variante_id, campo}], total?, hoy?, a_pagar?, envio?}`)
 * y dice qué cambió, como `errorDePreventa` (src/lib/preventas/estado.ts).
 */
import { describe, expect, it } from "vitest";
import { errorDePrecio } from "@/lib/checkout/precio-cambio";
import { mensajeDeError } from "@/lib/errores/codigos";

const GENERICO = mensajeDeError("PRECIO_CAMBIO");
const detalle = (productos: unknown[], extra: object = {}) => JSON.stringify({ productos, ...extra });

describe("errorDePrecio", () => {
  it("un producto con otro precio lo nombra", () => {
    expect(
      errorDePrecio("PRECIO_CAMBIO", detalle([{ producto: "Figura X", variante_id: "v1", campo: "precio" }])),
    ).toBe("El precio de Figura X cambió; revisa tu resumen antes de confirmar.");
  });

  it("un anticipo distinto lo nombra", () => {
    expect(
      errorDePrecio("PRECIO_CAMBIO", detalle([{ producto: "Figura X", variante_id: "v1", campo: "anticipo" }])),
    ).toBe("El anticipo de Figura X cambió; revisa tu resumen antes de confirmar.");
  });

  it("varios productos: cuántas piezas del carrito", () => {
    const productos = ["A", "B", "C"].map((p, i) => ({ producto: `Figura ${p}`, variante_id: `v${i}`, campo: i ? "precio" : "anticipo" }));
    expect(errorDePrecio("PRECIO_CAMBIO", detalle(productos))).toBe(
      "Cambiaron los precios de 3 piezas de tu carrito; revisa tu resumen antes de confirmar.",
    );
  });

  it("sin productos (cambió el total, el envío o el saldo) o sin detalle legible: el mensaje general", () => {
    expect(errorDePrecio("PRECIO_CAMBIO", detalle([], { total: 900, hoy: 900, a_pagar: 900, envio: 250 }))).toBe(GENERICO);
    expect(errorDePrecio("PRECIO_CAMBIO", "{no es json")).toBe(GENERICO);
    expect(errorDePrecio("PRECIO_CAMBIO", null)).toBe(GENERICO);
    expect(errorDePrecio("PRECIO_CAMBIO", undefined)).toBe(GENERICO);
    expect(errorDePrecio("PRECIO_CAMBIO", JSON.stringify({ productos: "x" }))).toBe(GENERICO);
    // Un renglón sin nombre no se puede nombrar.
    expect(errorDePrecio("PRECIO_CAMBIO", detalle([{ variante_id: "v1", campo: "precio" }]))).toBe(GENERICO);
    expect(GENERICO).toBe("El total de tu pedido cambió; revisa tu resumen antes de confirmar.");
  });

  it("otro código no es suyo", () => {
    expect(errorDePrecio("SIN_STOCK", detalle([{ producto: "Figura X", variante_id: "v1", campo: "precio" }]))).toBeNull();
  });
});
