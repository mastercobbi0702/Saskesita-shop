"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  crearCuponAction,
  actualizarCuponAction,
  eliminarCuponAction,
  type CuponInput,
} from "@/lib/datos/acciones-cupones";
import type { CuponAdmin } from "@/lib/datos/cupones-admin";
import { pesos } from "@/lib/formato";
import { pedirConfirmacion } from "../../_componentes/confirmacion";

/**
 * Gestor de cupones (Client Component): formulario de alta/edición + tabla.
 * Cada acción llama a una Server Action y refresca los datos al terminar.
 */

const CLASE_INPUT =
  "w-full rounded-[10px] border border-linea px-3 py-2 text-sm text-tinta outline-none focus:border-rosa-vivo";
const CLASE_LABEL = "mb-1.5 block text-xs uppercase tracking-wider text-gris";

interface FormCupon {
  codigo: string;
  tipo: "porcentaje" | "monto";
  valor: string;
  minimoCompra: string;
  usosMaximos: string;
  expiraEn: string;
  activo: boolean;
}

const VACIO: FormCupon = {
  codigo: "",
  tipo: "porcentaje",
  valor: "",
  minimoCompra: "",
  usosMaximos: "",
  expiraEn: "",
  activo: true,
};

function aInput(f: FormCupon): CuponInput {
  return {
    codigo: f.codigo,
    tipo: f.tipo,
    valor: f.valor.trim() === "" ? 0 : Number(f.valor),
    minimoCompra: f.minimoCompra.trim() === "" ? 0 : Number(f.minimoCompra),
    usosMaximos: f.usosMaximos.trim() === "" ? null : Number(f.usosMaximos),
    expiraEn: f.expiraEn.trim() === "" ? null : f.expiraEn,
    activo: f.activo,
  };
}

export function GestorCupones({ cupones }: { cupones: CuponAdmin[] }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<FormCupon>(VACIO);

  function campo<K extends keyof FormCupon>(k: K, v: FormCupon[K]) {
    setForm((prev) => ({ ...prev, [k]: v }));
  }

  function empezarCrear() {
    setEditId(null);
    setForm(VACIO);
    setError(null);
  }

  function empezarEditar(c: CuponAdmin) {
    setEditId(c.id);
    setForm({
      codigo: c.codigo,
      tipo: c.tipo === "monto" ? "monto" : "porcentaje",
      valor: c.valor != null ? String(c.valor) : "",
      minimoCompra: c.minimo_compra ? String(c.minimo_compra) : "",
      usosMaximos: c.usos_maximos != null ? String(c.usos_maximos) : "",
      expiraEn: c.expira_en ?? "",
      activo: c.activo,
    });
    setError(null);
  }

  function guardar() {
    setError(null);
    if (!form.codigo.trim()) {
      setError("El código del cupón es obligatorio.");
      return;
    }
    const input = aInput(form);
    startTransition(async () => {
      const res = editId
        ? await actualizarCuponAction(editId, input)
        : await crearCuponAction(input);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      empezarCrear();
      router.refresh();
    });
  }

  async function eliminar(c: CuponAdmin) {
    if (
      !(await pedirConfirmacion({
        texto: `¿Borrar el cupón "${c.codigo}"? Quien ya lo usó conserva su descuento; nadie más podrá usarlo.`,
      }))
    )
      return;
    setError(null);
    startTransition(async () => {
      const res = await eliminarCuponAction(c.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (editId === c.id) empezarCrear();
      router.refresh();
    });
  }

  const descuentoTexto = (c: CuponAdmin) =>
    c.tipo === "porcentaje"
      ? `${c.valor ?? 0}%`
      : pesos(Number(c.valor ?? 0));

  return (
    <div className="max-w-4xl">
      {/* Alta / edición */}
      <section className="mb-5 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">
          {editId ? "Editar cupón" : "Nuevo cupón"}
        </h2>
        <p className="mb-5 text-sm text-gris">
          El comprador escribe el código en el checkout. Solo aplica a pedidos de
          contado (sin preventa).
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={CLASE_LABEL} htmlFor="cup-codigo">
              Código
            </label>
            <input
              id="cup-codigo"
              type="text"
              value={form.codigo}
              onChange={(e) => campo("codigo", e.target.value.toUpperCase())}
              disabled={pendiente}
              className={`${CLASE_INPUT} font-mono uppercase`}
              placeholder="KAWAII10"
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="cup-tipo">
              Tipo de descuento
            </label>
            <select
              id="cup-tipo"
              value={form.tipo}
              onChange={(e) =>
                campo("tipo", e.target.value as "porcentaje" | "monto")
              }
              disabled={pendiente}
              className={CLASE_INPUT}
            >
              <option value="porcentaje">Porcentaje (%)</option>
              <option value="monto">Monto fijo ($)</option>
            </select>
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="cup-valor">
              Valor {form.tipo === "porcentaje" ? "(%)" : "($)"}
            </label>
            <input
              id="cup-valor"
              type="number"
              min="0"
              step={form.tipo === "porcentaje" ? "1" : "0.01"}
              inputMode="decimal"
              value={form.valor}
              onChange={(e) => campo("valor", e.target.value)}
              disabled={pendiente}
              className={`${CLASE_INPUT} font-mono`}
              placeholder={form.tipo === "porcentaje" ? "10" : "50.00"}
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="cup-minimo">
              Compra mínima ($, opcional)
            </label>
            <input
              id="cup-minimo"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={form.minimoCompra}
              onChange={(e) => campo("minimoCompra", e.target.value)}
              disabled={pendiente}
              className={`${CLASE_INPUT} font-mono`}
              placeholder="0"
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="cup-usos">
              Límite de usos (opcional)
            </label>
            <input
              id="cup-usos"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={form.usosMaximos}
              onChange={(e) => campo("usosMaximos", e.target.value)}
              disabled={pendiente}
              className={`${CLASE_INPUT} font-mono`}
              placeholder="Sin límite"
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="cup-expira">
              Vence el (opcional)
            </label>
            <input
              id="cup-expira"
              type="date"
              value={form.expiraEn}
              onChange={(e) => campo("expiraEn", e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
            />
          </div>
        </div>

        <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm text-tinta">
          <input
            type="checkbox"
            checked={form.activo}
            onChange={(e) => campo("activo", e.target.checked)}
            disabled={pendiente}
            className="h-4 w-4 accent-rosa-vivo"
          />
          Cupón activo (canjeable)
        </label>

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-[10px] border border-rojo/40 bg-[#fbedec] px-4 py-3 text-sm text-rojo"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={guardar}
            disabled={pendiente}
            className="rounded-full border border-rosa-vivo bg-rosa-vivo px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-50"
          >
            {pendiente ? "Guardando…" : editId ? "Guardar cambios" : "Crear cupón"}
          </button>
          {editId ? (
            <button
              type="button"
              onClick={empezarCrear}
              disabled={pendiente}
              className="rounded-[10px] border border-linea bg-white px-5 py-2.5 text-sm text-gris transition-colors hover:border-dorado hover:text-dorado-osc disabled:opacity-50"
            >
              Cancelar
            </button>
          ) : null}
        </div>
      </section>

      {/* Listado */}
      <section className="rounded-md border border-linea bg-white p-6">
        <h2 className="mb-4 font-serif text-lg text-tinta">
          Cupones ({cupones.length})
        </h2>
        {cupones.length === 0 ? (
          <p className="text-sm text-gris">Aún no hay cupones.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                  <th className="px-2 py-2 font-semibold">Código</th>
                  <th className="px-2 py-2 font-semibold">Descuento</th>
                  <th className="px-2 py-2 font-semibold">Mínimo</th>
                  <th className="px-2 py-2 font-semibold">Usos</th>
                  <th className="px-2 py-2 font-semibold">Vence</th>
                  <th className="px-2 py-2 font-semibold">Estado</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {cupones.map((c) => (
                  <tr key={c.id} className="border-b border-linea last:border-0">
                    <td className="px-2 py-2 font-mono font-medium text-tinta">
                      {c.codigo}
                    </td>
                    <td className="px-2 py-2">{descuentoTexto(c)}</td>
                    <td className="px-2 py-2">
                      {c.minimo_compra > 0 ? pesos(c.minimo_compra) : "—"}
                    </td>
                    <td className="px-2 py-2 font-mono">
                      {c.usos_actuales} / {c.usos_maximos ?? "∞"}
                    </td>
                    <td className="px-2 py-2 text-gris">
                      {c.expira_en
                        ? new Date(c.expira_en + "T00:00:00").toLocaleDateString(
                            "es-MX",
                            { day: "numeric", month: "short", year: "numeric" },
                          )
                        : "—"}
                    </td>
                    <td className="px-2 py-2">
                      {c.activo ? (
                        <span className="rounded-full bg-[#e8f3ea] px-2.5 py-0.5 text-xs text-verde">
                          Activo
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#f0eef0] px-2.5 py-0.5 text-xs text-gris">
                          Inactivo
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => empezarEditar(c)}
                          disabled={pendiente}
                          className="rounded-[8px] border border-linea px-3 py-1.5 text-xs text-gris transition-colors hover:border-dorado hover:text-dorado-osc disabled:opacity-50"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => eliminar(c)}
                          disabled={pendiente}
                          className="rounded-[8px] bg-[#fbedec] px-3 py-1.5 text-xs text-rojo transition-colors hover:bg-rojo hover:text-white disabled:opacity-40"
                        >
                          Borrar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
