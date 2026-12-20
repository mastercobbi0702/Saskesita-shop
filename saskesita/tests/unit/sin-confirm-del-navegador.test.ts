/**
 * Fase 6 · spec panel-hoy §4: las acciones con consecuencias usan el diálogo
 * del panel, nunca `confirm()` del navegador.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = join(process.cwd(), "src/app/panel");

/**
 * Lista CERRADA de acciones que avisan a la clienta, mueven inventario o dinero y no traían
 * texto de consecuencias (spec §4). Cada archivo debe seguir llamándolas Y pasar por el diálogo:
 * `ejecutar(accion, { texto, … })` o `pedirConfirmacion(…)`. Una acción nueva con esas
 * consecuencias se suma aquí.
 */
const CON_CONSECUENCIAS: Record<string, string[]> = {
  "inventario/_componentes/ajuste-stock.tsx": ["ajustarInventarioAction"],
  "_componentes/reenviar-enlace.tsx": ["reenviarEnlaceAction"],
  "validacion-pagos/_componentes/acciones-esperando.tsx": ["extenderPlazoAction"],
  "pedidos/[id]/_componentes/preventa-pedido.tsx": ["registrarLlegadaAction", "enviarLoDeExistenciaAction"],
  "reembolsos/_componentes/acciones-compensacion.tsx": ["marcarTransferidaAction"],
  // B4 T9 (C/H5): la bonificación se registra en el detalle del pedido y le llega un correo a la clienta.
  "pedidos/[id]/_componentes/registrar-bonificacion.tsx": ["registrarBonificacionPedidoAction"],
  // B6 T4 (E/P-07): borra a la persona de la lista del boletín.
  "boletin/_componentes/boton-baja.tsx": ["darDeBajaSuscriptorAction"],
  "preventas/[id]/_componentes/acciones-producto.tsx": [
    "cancelarPreventaProductoAction",
    "registrarLlegadaProductoAction",
  ],
};

describe("el panel no usa confirm() del navegador", () => {
  it("ningún archivo de src/app/panel llama a confirm()", () => {
    const archivos = (readdirSync(RAIZ, { recursive: true }) as string[]).filter((f) => /\.(ts|tsx)$/.test(f));
    const culpables = archivos.filter((f) =>
      /window\.confirm\(|(^|[^.\w])confirm\(/m.test(readFileSync(join(RAIZ, f), "utf8")),
    );
    expect(culpables).toEqual([]);
  });

  it("las acciones con consecuencias de la lista cerrada pasan por el diálogo del panel", () => {
    for (const [archivo, acciones] of Object.entries(CON_CONSECUENCIAS)) {
      const src = readFileSync(join(RAIZ, archivo), "utf8");
      for (const a of acciones) expect(src, `${archivo} debe seguir llamando a ${a}`).toContain(a);
      const dialogos = (src.match(/texto:|pedirConfirmacion\(/g) ?? []).length;
      expect(dialogos, `${archivo}: acciones sin diálogo`).toBeGreaterThanOrEqual(acciones.length);
    }
  });
});
