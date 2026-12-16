/** «Ventas por mes» de Reportes (spec panel-hoy §1): agrupa lo que devuelve `ventas_por_mes()`. */

export interface FilaVentasMes {
  mes: string;
  tipo: "existencia" | "preventa";
  pedidos: number;
  piezas: number;
  monto: number | string;
}

export interface MesVentas {
  mes: string;
  existencia: { pedidos: number; monto: number };
  preventa: { pedidos: number; monto: number };
  total: number;
}

export function agruparVentasPorMes(filas: FilaVentasMes[]): MesVentas[] {
  const meses = new Map<string, MesVentas>();
  for (const f of filas) {
    const m = meses.get(f.mes) ?? {
      mes: f.mes,
      existencia: { pedidos: 0, monto: 0 },
      preventa: { pedidos: 0, monto: 0 },
      total: 0,
    };
    m[f.tipo] = { pedidos: f.pedidos, monto: Number(f.monto) };
    m.total = Math.round((m.existencia.monto + m.preventa.monto) * 100) / 100;
    meses.set(f.mes, m);
  }
  return [...meses.values()].sort((a, b) => b.mes.localeCompare(a.mes));
}

/** «noviembre de 2026». Se arma a mediodía UTC del día 15 para que ninguna zona lo mueva de mes. */
export function nombreMes(mes: string): string {
  const [anio, num] = mes.split("-").map(Number);
  return new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(anio, num - 1, 15, 12)),
  );
}
