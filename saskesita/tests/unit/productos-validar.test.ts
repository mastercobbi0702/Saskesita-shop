/**
 * 3j · Validación del producto en el panel (spec §8.6; A.5 RL-13, RL-14 y país
 * de origen). `hoy` = 2026-11-28 en hora del Centro.
 */
import { describe, expect, it } from "vitest";
import { validarProducto, varianteRepetida, type DatosProductoValidar } from "@/lib/productos/validar";

const HOY = "2026-11-28";
const BASE: DatosProductoValidar = {
  nombre: "Figura Kuromi",
  precioBase: 900,
  estado: "activo",
  esPreventa: false,
  anticipoPct: null,
  anticipoMinimoMonto: null,
  fechaEstimadaLlegada: null,
  paisOrigen: "Japón",
  variantes: [{ talla: null, color: null, stock: 3, precioOverride: null, sku: "KUR-1", detallesEmpaque: null }],
};
const PREVENTA: DatosProductoValidar = {
  ...BASE,
  esPreventa: true,
  anticipoPct: 30,
  fechaEstimadaLlegada: "2027-02-15",
};

describe("validarProducto", () => {
  it("un producto de contado completo y una preventa con porcentaje pasan", () => {
    expect(validarProducto(BASE, HOY)).toBeNull();
    expect(validarProducto(PREVENTA, HOY)).toBeNull();
  });

  it("el anticipo es un porcentaje de 1 a 100 o un monto por pieza, solo uno", () => {
    expect(validarProducto({ ...PREVENTA, anticipoPct: 1 }, HOY)).toBeNull();
    expect(validarProducto({ ...PREVENTA, anticipoPct: 100 }, HOY)).toBeNull();
    expect(validarProducto({ ...PREVENTA, anticipoPct: 0 }, HOY)).toMatch(/entero de 1 a 100/);
    expect(validarProducto({ ...PREVENTA, anticipoPct: 33.5 }, HOY)).toMatch(/entero de 1 a 100/);
    expect(validarProducto({ ...PREVENTA, anticipoPct: null, anticipoMinimoMonto: 250 }, HOY)).toBeNull();
    expect(validarProducto({ ...PREVENTA, anticipoMinimoMonto: 250 }, HOY)).toMatch(/solo uno/);
    expect(validarProducto({ ...PREVENTA, anticipoPct: null }, HOY)).toMatch(/solo uno/);
  });

  it("el monto por pieza es mayor que 0 y no mayor que el precio", () => {
    expect(validarProducto({ ...PREVENTA, anticipoPct: null, anticipoMinimoMonto: 0 }, HOY)).toMatch(/mayor que 0/);
    expect(validarProducto({ ...PREVENTA, anticipoPct: null, anticipoMinimoMonto: 901 }, HOY)).toMatch(/mayor que el precio/);
  });

  it("una preventa activa exige fecha futura (RL-14); en borrador también lleva fecha (fase 5)", () => {
    expect(validarProducto({ ...PREVENTA, fechaEstimadaLlegada: null }, HOY)).toMatch(/fecha estimada de llegada futura/);
    expect(validarProducto({ ...PREVENTA, fechaEstimadaLlegada: HOY }, HOY)).toMatch(/futura/);
    expect(validarProducto({ ...PREVENTA, fechaEstimadaLlegada: "2026-11-29" }, HOY)).toBeNull();
    // Fase 5 (spec preventas §1): chk_productos_preventa_fecha vale también para borradores.
    expect(validarProducto({ ...PREVENTA, estado: "borrador", fechaEstimadaLlegada: null }, HOY)).toMatch(
      /aunque esté en borrador/,
    );
    expect(validarProducto({ ...PREVENTA, estado: "borrador", fechaEstimadaLlegada: "2026-01-10" }, HOY)).toBeNull();
  });

  it("país de origen de 2 a 60 caracteres o vacío", () => {
    expect(validarProducto({ ...BASE, paisOrigen: null }, HOY)).toBeNull();
    expect(validarProducto({ ...BASE, paisOrigen: "J" }, HOY)).toMatch(/país de origen/);
    expect(validarProducto({ ...BASE, paisOrigen: "x".repeat(61) }, HOY)).toMatch(/país de origen/);
  });

  it("detalles del empaque de 3 a 300 caracteres o vacíos (RL-13)", () => {
    const con = (detallesEmpaque: string | null) => ({ ...BASE, variantes: [{ ...BASE.variantes[0], detallesEmpaque }] });
    expect(validarProducto(con("Caja con esquina golpeada"), HOY)).toBeNull();
    expect(validarProducto(con("ab"), HOY)).toMatch(/detalles del empaque/);
    expect(validarProducto(con("x".repeat(301)), HOY)).toMatch(/detalles del empaque/);
  });

  it("conserva las reglas de antes: nombre, precio, variantes, stock y SKU", () => {
    expect(validarProducto({ ...BASE, nombre: " " }, HOY)).toMatch(/nombre/);
    expect(validarProducto({ ...BASE, precioBase: -1 }, HOY)).toMatch(/precio base/);
    expect(validarProducto({ ...BASE, variantes: [] }, HOY)).toMatch(/al menos una variante/);
    expect(validarProducto({ ...BASE, variantes: [{ ...BASE.variantes[0], stock: 1.5 }] }, HOY)).toMatch(/stock/);
    expect(
      validarProducto({ ...BASE, variantes: [BASE.variantes[0], { ...BASE.variantes[0] }] }, HOY),
    ).toMatch(/SKUs repetidos/);
  });

  // B4 T11 (revisión de T1): el editor manda a ajustar_inventario la diferencia de stock,
  // y la 0048 rechaza un cambio de más de 9,999 piezas (DELTA_INVALIDO). Se dice antes.
  it("el stock de una variante cambia como máximo 9,999 piezas por guardado (el tope de ajustar_inventario)", () => {
    const con = (stock: number, stockOriginal?: number | null) => ({
      ...BASE,
      variantes: [{ ...BASE.variantes[0], stock, stockOriginal }],
    });
    // Variante existente: cuenta la diferencia con lo que tenía al abrir el editor.
    expect(validarProducto(con(10_004, 5), HOY)).toBeNull();
    expect(validarProducto(con(10_005, 5), HOY)).toMatch(/9,999 piezas/);
    expect(validarProducto(con(0, 10_000), HOY)).toMatch(/9,999 piezas/);
    expect(validarProducto(con(1, 10_000), HOY)).toBeNull();
    // Variante nueva: se cuenta desde 0.
    expect(validarProducto(con(9_999), HOY)).toBeNull();
    expect(validarProducto(con(10_000, null), HOY)).toMatch(/en dos pasos/);
  });
});

describe("fase 5 · cierre, cupo y límite por persona (spec preventas §1 y §6)", () => {
  it("son opcionales; si vienen, cupo y límite son enteros mayores que 0", () => {
    expect(
      validarProducto({ ...PREVENTA, preventaCierreEn: null, preventaCupo: null, preventaLimitePorPersona: null }, HOY),
    ).toBeNull();
    expect(validarProducto({ ...PREVENTA, preventaCupo: 20, preventaLimitePorPersona: 2 }, HOY)).toBeNull();
    expect(validarProducto({ ...PREVENTA, preventaCupo: 0 }, HOY)).toMatch(/cupo/);
    expect(validarProducto({ ...PREVENTA, preventaCupo: 2.5 }, HOY)).toMatch(/cupo/);
    expect(validarProducto({ ...PREVENTA, preventaLimitePorPersona: 0 }, HOY)).toMatch(/límite por persona/);
  });

  it("el cierre es un instante válido", () => {
    expect(validarProducto({ ...PREVENTA, preventaCierreEn: "2026-12-15T23:30:00.000Z" }, HOY)).toBeNull();
    expect(validarProducto({ ...PREVENTA, preventaCierreEn: "mañana" }, HOY)).toMatch(/cierre/);
  });

  it("en un producto de contado no se revisan", () => {
    expect(validarProducto({ ...BASE, preventaCupo: 0, preventaCierreEn: "x" }, HOY)).toBeNull();
  });
});

describe("B5 T3 · B/PV-02: fecha bloqueada por pedidos por llegar (T&C 6.1, D5)", () => {
  const AYER = "2026-11-27";

  const YA_ACTIVO = { fechaBloqueada: true, estadoPrevio: "activo" } as const;

  it("con la fecha bloqueada, una fecha ya pasada no impide guardar lo demás", () => {
    expect(validarProducto({ ...PREVENTA, fechaEstimadaLlegada: AYER }, HOY, YA_ACTIVO)).toBeNull();
    // Lo demás se sigue revisando.
    expect(validarProducto({ ...PREVENTA, fechaEstimadaLlegada: AYER, nombre: " " }, HOY, YA_ACTIVO)).toMatch(
      /nombre/,
    );
  });

  // B5-bis T15 (3): el bloqueo solo perdona la fecha vencida de una preventa que YA estaba activa.
  it("de borrador o inactivo a activo con la fecha vencida y piezas por llegar: manda a «Cambiar fecha y avisar»", () => {
    const vencida = { ...PREVENTA, fechaEstimadaLlegada: AYER };
    for (const estadoPrevio of ["borrador", "inactivo", null, undefined] as const) {
      expect(validarProducto(vencida, HOY, { fechaBloqueada: true, estadoPrevio }), String(estadoPrevio)).toBe(
        "Para activar esta preventa necesita una fecha estimada de llegada futura. Como tiene piezas por llegar, cámbiala primero con «Cambiar fecha y avisar» en Preventas (les avisa por correo) y después actívala.",
      );
    }
    // Si no se activa, la fecha vencida no estorba (sigue inactiva).
    expect(
      validarProducto({ ...vencida, estado: "inactivo" }, HOY, { fechaBloqueada: true, estadoPrevio: "inactivo" }),
    ).toBeNull();
  });

  // B6 T10 (7): una preventa cancelada (preventa_cancelada_en) no tiene «Cambiar fecha y avisar» (Preventas solo
  // ofrece terminar de cancelarla): su mensaje no manda ahí.
  it("con la preventa cancelada, activarla con la fecha vencida tiene su propio mensaje (sin «Cambiar fecha y avisar»)", () => {
    const vencida = { ...PREVENTA, fechaEstimadaLlegada: AYER };
    for (const estadoPrevio of ["borrador", "inactivo", null] as const) {
      const r = validarProducto(vencida, HOY, { fechaBloqueada: true, estadoPrevio, preventaCancelada: true });
      expect(r, String(estadoPrevio)).toBe(
        "Esta preventa está cancelada y todavía tiene piezas por llegar: no se puede activar con su fecha vencida. Termina de cancelarla en Preventas («Cancelar la preventa a todas», después de revisar sus comprobantes) y luego ponle una fecha futura.",
      );
      expect(r).not.toContain("Cambiar fecha y avisar");
    }
    // Sin activarla no estorba; y sin cancelar, el mensaje de siempre.
    expect(
      validarProducto({ ...vencida, estado: "inactivo" }, HOY, {
        fechaBloqueada: true,
        estadoPrevio: "inactivo",
        preventaCancelada: true,
      }),
    ).toBeNull();
    expect(
      validarProducto(vencida, HOY, { fechaBloqueada: true, estadoPrevio: "inactivo", preventaCancelada: false }),
    ).toMatch(/Cambiar fecha y avisar/);
  });

  it("sin la opción (o sin bloqueo) sigue exigiendo una fecha futura en la preventa activa", () => {
    const vencida = { ...PREVENTA, fechaEstimadaLlegada: AYER };
    expect(validarProducto(vencida, HOY)).toBe("Una preventa activa necesita una fecha estimada de llegada futura.");
    expect(validarProducto(vencida, HOY, { fechaBloqueada: false })).toBe(
      "Una preventa activa necesita una fecha estimada de llegada futura.",
    );
  });
});

// D2 (decisión del usuario, 2026-12-23): dos variantes del mismo producto no pueden tener la misma talla y
// el mismo color. Se compara sin mayúsculas, sin acentos y sin espacios de sobra; el vacío cuenta como un
// valor. Aplica al guardar (no hay índice único: los productos que ya los tengan siguen como están).
describe("D2 · variantes con la misma talla y el mismo color", () => {
  const REPETIDA = "Ya hay una variante con esa talla y ese color.";
  const v = (talla: string | null, color: string | null, sku: string) => ({ ...BASE.variantes[0], talla, color, sku });
  const con = (...variantes: ReturnType<typeof v>[]) => ({ ...BASE, variantes });

  it("no se guardan, aunque cambien las mayúsculas, los acentos o los espacios", () => {
    expect(validarProducto(con(v("Chica", "Rosa", "A"), v("Chica", "Rosa", "B")), HOY)).toBe(REPETIDA);
    expect(validarProducto(con(v("Única", "Azul cielo", "A"), v("  unica ", "AZUL   CIELO", "B")), HOY)).toBe(REPETIDA);
    // También en una preventa y aunque haya otras variantes en medio.
    expect(
      validarProducto({ ...PREVENTA, variantes: [v("S", "Rosa", "A"), v("M", "Rosa", "B"), v("s", "rosá", "C")] }, HOY),
    ).toBe(REPETIDA);
  });

  it("el vacío cuenta como un valor", () => {
    expect(validarProducto(con(v(null, null, "A"), v(null, null, "B")), HOY)).toBe(REPETIDA);
    expect(validarProducto(con(v("M", null, "A"), v("m", "   ", "B")), HOY)).toBe(REPETIDA);
    // Vacío y con algo escrito son distintos.
    expect(validarProducto(con(v("M", null, "A"), v("M", "Rosa", "B")), HOY)).toBeNull();
    expect(validarProducto(con(v(null, "Rosa", "A"), v("M", "Rosa", "B")), HOY)).toBeNull();
  });

  it("con otra talla o con otro color sí se guardan", () => {
    expect(validarProducto(con(v("Chica", "Rosa", "A"), v("Grande", "Rosa", "B")), HOY)).toBeNull();
    expect(validarProducto(con(v("Chica", "Rosa", "A"), v("Chica", "Negro", "B")), HOY)).toBeNull();
    // La talla de una no se confunde con el color de la otra.
    expect(validarProducto(con(v("a b", null, "A"), v("a", "b", "B")), HOY)).toBeNull();
  });

  it("señala la fila que repite a una anterior (la primera que lo hace), o -1 si ninguna", () => {
    expect(varianteRepetida([v("S", "Rosa", "A"), v("M", "Rosa", "B"), v(" s", "ROSA", "C"), v("M", "rosa", "D")])).toBe(2);
    expect(varianteRepetida([{ talla: "", color: "" }, { talla: null, color: null }])).toBe(1);
    expect(varianteRepetida([v("S", "Rosa", "A"), v("M", "Rosa", "B")])).toBe(-1);
    expect(varianteRepetida([])).toBe(-1);
  });
});
