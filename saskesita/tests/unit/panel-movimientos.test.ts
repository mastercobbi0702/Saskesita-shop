/**
 * B4 T11 (revisión de T1–T3) · «Últimos movimientos» de Inventario: las notas que dejan
 * las RPC (`reposicion_cancelacion`, `en_camino_cancelado`…) son claves internas que la BD
 * compara tal cual; la pantalla las muestra con un texto legible. La nota libre que escribe
 * el personal sale igual.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NOTAS_MOVIMIENTO, textoNotaMovimiento } from "@/lib/panel/movimientos";

const MIGRACIONES = join(__dirname, "../../supabase/migrations");
/** Valores del enum motivo_movimiento: van en la columna motivo, no son notas. */
const MOTIVOS = new Set(["venta_web", "venta_bazar"]);

/** Las claves en snake_case que algún insert de la BD escribe en movimientos_inventario. */
function notasDeLaBd(): Set<string> {
  const notas = new Set<string>();
  for (const archivo of readdirSync(MIGRACIONES).filter((a) => a.endsWith(".sql"))) {
    const sql = readFileSync(join(MIGRACIONES, archivo), "utf8");
    for (const insert of sql.match(/insert into (?:public\.)?movimientos_inventario[\s\S]*?;/gi) ?? []) {
      for (const [, clave] of insert.matchAll(/'([a-z]+(?:_[a-z]+)+)'/g)) {
        if (!MOTIVOS.has(clave)) notas.add(clave);
      }
    }
  }
  return notas;
}

describe("textoNotaMovimiento", () => {
  it("traduce las claves internas a un texto legible", () => {
    expect(textoNotaMovimiento("ajuste_manual_editor")).toBe("Cambio de stock en el editor del producto");
    expect(textoNotaMovimiento("reposicion_cancelacion")).toBe("Volvió al inventario desde un pedido cancelado o devuelto");
    expect(textoNotaMovimiento("reposicion_reembolso")).toBe("Volvió al inventario por un pago reembolsado");
    expect(textoNotaMovimiento("en_camino_cancelado")).toBe(
      "Pedido cancelado en camino: no cuenta hasta que el paquete vuelva",
    );
    expect(textoNotaMovimiento("devolucion_con_dano")).toBe("Devolución con daño: no vuelve a la venta");
  });

  it("la nota libre del personal sale tal cual; sin nota, nada", () => {
    expect(textoNotaMovimiento("Llegó caja")).toBe("Llegó caja");
    expect(textoNotaMovimiento(null)).toBeNull();
    expect(textoNotaMovimiento("")).toBeNull();
  });

  it("ningún texto deja ver la clave interna", () => {
    for (const texto of Object.values(NOTAS_MOVIMIENTO)) expect(texto).not.toMatch(/_/);
  });

  it("cada nota que escribe la BD o el editor tiene su texto (guarda)", () => {
    const esperadas = [...notasDeLaBd(), "ajuste_manual_editor"];
    expect(esperadas).toContain("reposicion_cancelacion");
    expect(esperadas).toContain("en_camino_cancelado");
    for (const clave of esperadas) expect(Object.keys(NOTAS_MOVIMIENTO), clave).toContain(clave);
  });
});
