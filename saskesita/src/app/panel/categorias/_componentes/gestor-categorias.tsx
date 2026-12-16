"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  crearCategoriaAction,
  actualizarCategoriaAction,
  eliminarCategoriaAction,
  type CategoriaInput,
} from "@/lib/datos/acciones-categorias";
import type { CategoriaAdmin } from "@/lib/datos/categorias-admin";
import { generarSlug } from "@/lib/datos/etiquetas-catalogo";
import { pedirConfirmacion } from "../../_componentes/confirmacion";

/**
 * Gestor de categorías (Client Component): formulario de alta/edición arriba y
 * tabla con todas las categorías abajo, con editar/ocultar/borrar. Cada acción
 * llama a una Server Action y refresca los datos del servidor al terminar.
 */

const CLASE_INPUT =
  "w-full rounded-[10px] border border-linea px-3 py-2 text-sm text-tinta outline-none focus:border-rosa-vivo";
const CLASE_LABEL = "mb-1.5 block text-xs uppercase tracking-wider text-gris";

const VACIO: CategoriaInput = {
  nombre: "",
  slug: "",
  icono: "",
  orden: 0,
  activo: true,
};

export function GestorCategorias({
  categorias,
}: {
  categorias: CategoriaAdmin[];
}) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** null = creando una nueva; un id = editando esa categoría. */
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<CategoriaInput>({
    ...VACIO,
    orden: categorias.length + 1,
  });

  function campo<K extends keyof CategoriaInput>(k: K, v: CategoriaInput[K]) {
    setForm((prev) => ({ ...prev, [k]: v }));
  }

  function empezarCrear() {
    setEditId(null);
    setForm({ ...VACIO, orden: categorias.length + 1 });
    setError(null);
  }

  function empezarEditar(c: CategoriaAdmin) {
    setEditId(c.id);
    setForm({
      nombre: c.nombre,
      slug: c.slug,
      icono: c.icono ?? "",
      orden: c.orden,
      activo: c.activo,
    });
    setError(null);
  }

  async function guardar() {
    setError(null);
    if (!form.nombre.trim()) {
      setError("El nombre de la categoría es obligatorio.");
      return;
    }
    // Cambiar el slug de una categoría con productos rompe los enlaces que ya
    // se compartieron (Sección 6 §2.9).
    const original = categorias.find((c) => c.id === editId);
    if (
      original &&
      original.numProductos > 0 &&
      generarSlug(form.slug.trim() || form.nombre) !== original.slug &&
      !(await pedirConfirmacion(
        `«${original.nombre}» tiene ${original.numProductos} producto(s): el enlace anterior dejará de mostrar productos. ¿Continuar?`,
      ))
    ) {
      return;
    }
    startTransition(async () => {
      const res = editId
        ? await actualizarCategoriaAction(editId, form)
        : await crearCategoriaAction(form);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      empezarCrear();
      router.refresh();
    });
  }

  async function eliminar(c: CategoriaAdmin) {
    const msg =
      c.numProductos > 0
        ? `"${c.nombre}" tiene ${c.numProductos} producto(s). Si la borras, esos productos quedarán SIN categoría (no se eliminan). ¿Continuar?`
        : `¿Borrar la categoría "${c.nombre}"?`;
    if (!(await pedirConfirmacion(msg))) return;
    setError(null);
    startTransition(async () => {
      const res = await eliminarCategoriaAction(c.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (editId === c.id) empezarCrear();
      router.refresh();
    });
  }

  return (
    <div className="max-w-4xl">
      {/* Alta / edición */}
      <section className="mb-5 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">
          {editId ? "Editar categoría" : "Nueva categoría"}
        </h2>
        <p className="mb-5 text-sm text-gris">
          El slug se usa en la URL del catálogo. Déjalo vacío para generarlo del
          nombre. El ícono es un emoji opcional que se muestra en el catálogo.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={CLASE_LABEL} htmlFor="cat-nombre">
              Nombre
            </label>
            <input
              id="cat-nombre"
              type="text"
              value={form.nombre}
              onChange={(e) => campo("nombre", e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
              placeholder="Ej. Figuras coleccionables"
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="cat-slug">
              Slug (URL)
            </label>
            <input
              id="cat-slug"
              type="text"
              value={form.slug}
              onChange={(e) => campo("slug", e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
              placeholder="Se genera del nombre si lo dejas vacío"
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="cat-icono">
              Ícono (emoji)
            </label>
            <input
              id="cat-icono"
              type="text"
              value={form.icono ?? ""}
              onChange={(e) => campo("icono", e.target.value)}
              disabled={pendiente}
              className={`${CLASE_INPUT} max-w-[120px]`}
              placeholder="🎎"
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="cat-orden">
              Orden
            </label>
            <input
              id="cat-orden"
              type="number"
              step="1"
              inputMode="numeric"
              value={form.orden}
              onChange={(e) => campo("orden", Number(e.target.value))}
              disabled={pendiente}
              className={`${CLASE_INPUT} max-w-[120px] font-mono`}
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
          Categoría activa (visible en el catálogo)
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
            {pendiente
              ? "Guardando…"
              : editId
                ? "Guardar cambios"
                : "Crear categoría"}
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
          Categorías ({categorias.length})
        </h2>
        {categorias.length === 0 ? (
          <p className="text-sm text-gris">Aún no hay categorías.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                  <th className="px-2 py-2 font-semibold">Ícono</th>
                  <th className="px-2 py-2 font-semibold">Nombre</th>
                  <th className="px-2 py-2 font-semibold">Slug</th>
                  <th className="px-2 py-2 font-semibold">Orden</th>
                  <th className="px-2 py-2 font-semibold">Estado</th>
                  <th className="px-2 py-2 font-semibold">Productos</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {categorias.map((c) => (
                  <tr key={c.id} className="border-b border-linea last:border-0">
                    <td className="px-2 py-2 text-lg">{c.icono ?? "—"}</td>
                    <td className="px-2 py-2 font-medium text-tinta">
                      {c.nombre}
                    </td>
                    <td className="px-2 py-2 font-mono text-xs text-gris">
                      {c.slug}
                    </td>
                    <td className="px-2 py-2 font-mono">{c.orden}</td>
                    <td className="px-2 py-2">
                      {c.activo ? (
                        <span className="rounded-full bg-[#e8f3ea] px-2.5 py-0.5 text-xs text-verde">
                          Activa
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#f0eef0] px-2.5 py-0.5 text-xs text-gris">
                          Oculta
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 font-mono">{c.numProductos}</td>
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
