"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  eliminarEtiquetaAction,
  guardarEtiquetaAction,
} from "@/lib/datos/acciones-etiquetas";
import type { EtiquetaAdmin } from "@/lib/datos/etiquetas-admin";
import {
  generarSlug,
  NOMBRE_TIPO,
  type EtiquetaInput,
  type TipoEtiqueta,
} from "@/lib/datos/etiquetas-catalogo";
import { pedirConfirmacion } from "./confirmacion";

/**
 * Gestor de Series o Fabricantes (Sección 6 §2.9) con el patrón del gestor de
 * categorías: formulario de alta/edición arriba y tabla abajo. Cada acción
 * llama a una Server Action y refresca los datos del servidor al terminar.
 */

const CLASE_INPUT =
  "w-full rounded-[10px] border border-linea px-3 py-2 text-sm text-tinta outline-none focus:border-rosa-vivo";
const CLASE_LABEL = "mb-1.5 block text-xs uppercase tracking-wider text-gris";

const VACIO: EtiquetaInput = {
  nombre: "",
  slug: "",
  alias: "",
  activo: true,
  enPortada: false,
  orden: 0,
  imagen: "",
};

export function GestorEtiquetas({
  tipo,
  etiquetas,
}: {
  tipo: TipoEtiqueta;
  etiquetas: EtiquetaAdmin[];
}) {
  const router = useRouter();
  const textos = NOMBRE_TIPO[tipo];
  const esSerie = tipo === "franquicias";
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** null = creando; si no, la fila que se edita. */
  const [editando, setEditando] = useState<EtiquetaAdmin | null>(null);
  const [form, setForm] = useState<EtiquetaInput>({
    ...VACIO,
    orden: etiquetas.length + 1,
  });

  function campo<K extends keyof EtiquetaInput>(k: K, v: EtiquetaInput[K]) {
    setForm((prev) => ({ ...prev, [k]: v }));
  }

  function empezarCrear() {
    setEditando(null);
    setForm({ ...VACIO, orden: etiquetas.length + 1 });
    setError(null);
  }

  function empezarEditar(e: EtiquetaAdmin) {
    setEditando(e);
    setForm({
      nombre: e.nombre,
      slug: e.slug,
      alias: e.alias.join(", "),
      activo: e.activo,
      enPortada: e.enPortada,
      orden: e.orden,
      imagen: e.imagen ?? "",
    });
    setError(null);
  }

  async function guardar() {
    setError(null);
    if (!form.nombre.trim()) {
      setError("El nombre es obligatorio.");
      return;
    }
    // La página de una serie usa su slug: cambiarlo rompe los enlaces que ya
    // se compartieron (Sección 6 §2.9).
    if (
      esSerie &&
      editando &&
      editando.numProductos > 0 &&
      generarSlug(form.slug.trim() || form.nombre) !== editando.slug &&
      !(await pedirConfirmacion(
        `«${editando.nombre}» tiene ${editando.numProductos} producto(s): el enlace anterior dejará de mostrar productos. ¿Continuar?`,
      ))
    ) {
      return;
    }
    startTransition(async () => {
      const res = await guardarEtiquetaAction(tipo, editando?.id ?? null, form);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      empezarCrear();
      router.refresh();
    });
  }

  async function eliminar(e: EtiquetaAdmin) {
    const extra = tipo === "fabricantes" ? " y se borrará su marca" : "";
    const msg =
      e.numProductos > 0
        ? `Si borras «${e.nombre}», se quitará de ${e.numProductos} producto(s)${extra}. Los productos no se borran. ¿Continuar?`
        : `¿Borrar «${e.nombre}»?`;
    if (!(await pedirConfirmacion(msg))) return;
    setError(null);
    startTransition(async () => {
      const res = await eliminarEtiquetaAction(tipo, e.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (editando?.id === e.id) empezarCrear();
      router.refresh();
    });
  }

  return (
    <div className="max-w-4xl">
      {/* Alta / edición */}
      <section className="mb-5 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">
          {editando ? textos.editar : textos.nuevo}
        </h2>
        <p className="mb-5 text-sm text-gris">
          El slug se usa en la dirección de la tienda web; déjalo vacío para
          generarlo del nombre. En «Otros nombres» escribe cómo más lo buscan
          las clientas, separados por coma
          {esSerie ? " (ej. Demon Slayer, KNY)" : " (ej. GSC)"}.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={CLASE_LABEL} htmlFor="et-nombre">
              Nombre
            </label>
            <input
              id="et-nombre"
              type="text"
              value={form.nombre}
              onChange={(e) => campo("nombre", e.target.value)}
              disabled={pendiente}
              maxLength={80}
              className={CLASE_INPUT}
              placeholder={esSerie ? "Ej. Kimetsu no Yaiba" : "Ej. Good Smile Company"}
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="et-slug">
              Slug (URL)
            </label>
            <input
              id="et-slug"
              type="text"
              value={form.slug}
              onChange={(e) => campo("slug", e.target.value)}
              disabled={pendiente}
              maxLength={80}
              className={CLASE_INPUT}
              placeholder="Se genera del nombre si lo dejas vacío"
            />
          </div>
          <div className="sm:col-span-2">
            <label className={CLASE_LABEL} htmlFor="et-alias">
              Otros nombres
            </label>
            <input
              id="et-alias"
              type="text"
              value={form.alias}
              onChange={(e) => campo("alias", e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
              placeholder="Separados por coma"
            />
          </div>
          {esSerie ? (
            <>
              <div>
                <label className={CLASE_LABEL} htmlFor="et-orden">
                  Orden
                </label>
                <input
                  id="et-orden"
                  type="number"
                  step="1"
                  inputMode="numeric"
                  value={form.orden}
                  onChange={(e) => campo("orden", Number(e.target.value))}
                  disabled={pendiente}
                  className={`${CLASE_INPUT} max-w-[120px] font-mono`}
                />
              </div>
              <div>
                <label className={CLASE_LABEL} htmlFor="et-imagen">
                  Imagen (URL)
                </label>
                <input
                  id="et-imagen"
                  type="url"
                  value={form.imagen}
                  onChange={(e) => campo("imagen", e.target.value)}
                  disabled={pendiente}
                  className={CLASE_INPUT}
                  placeholder="https://…"
                />
              </div>
            </>
          ) : null}
        </div>

        {esSerie ? (
          <div className="mt-4 space-y-2">
            <label className="flex cursor-pointer items-center gap-3 text-sm text-tinta">
              <input
                type="checkbox"
                checked={form.activo}
                onChange={(e) => campo("activo", e.target.checked)}
                disabled={pendiente}
                className="h-4 w-4 accent-rosa-vivo"
              />
              Serie activa (visible en la tienda web)
            </label>
            <label className="flex cursor-pointer items-center gap-3 text-sm text-tinta">
              <input
                type="checkbox"
                checked={form.enPortada}
                onChange={(e) => campo("enPortada", e.target.checked)}
                disabled={pendiente}
                className="h-4 w-4 accent-rosa-vivo"
              />
              Mostrar en la portada
            </label>
          </div>
        ) : null}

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
            {pendiente ? "Guardando…" : editando ? "Guardar cambios" : textos.crear}
          </button>
          {editando ? (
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
          {textos.plural} ({etiquetas.length})
        </h2>
        {etiquetas.length === 0 ? (
          <p className="text-sm text-gris">{textos.vacio}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                  <th className="px-2 py-2 font-semibold">Nombre</th>
                  <th className="px-2 py-2 font-semibold">Slug</th>
                  <th className="px-2 py-2 font-semibold">Otros nombres</th>
                  {esSerie ? (
                    <>
                      <th className="px-2 py-2 font-semibold">Orden</th>
                      <th className="px-2 py-2 font-semibold">Estado</th>
                    </>
                  ) : null}
                  <th className="px-2 py-2 font-semibold">Productos</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {etiquetas.map((e) => (
                  <tr key={e.id} className="border-b border-linea last:border-0">
                    <td className="px-2 py-2 font-medium text-tinta">{e.nombre}</td>
                    <td className="px-2 py-2 font-mono text-xs text-gris">{e.slug}</td>
                    <td className="px-2 py-2 text-gris">
                      {e.alias.length > 0 ? e.alias.join(", ") : "—"}
                    </td>
                    {esSerie ? (
                      <>
                        <td className="px-2 py-2 font-mono">{e.orden}</td>
                        <td className="px-2 py-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs ${
                              e.activo ? "bg-[#e8f3ea] text-verde" : "bg-[#f0eef0] text-gris"
                            }`}
                          >
                            {e.activo ? "Activa" : "Oculta"}
                          </span>
                          {e.enPortada ? (
                            <span className="ml-1 rounded-full bg-rosa-suave px-2.5 py-0.5 text-xs text-tinta">
                              En portada
                            </span>
                          ) : null}
                        </td>
                      </>
                    ) : null}
                    <td className="px-2 py-2 font-mono">{e.numProductos}</td>
                    <td className="px-2 py-2">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => empezarEditar(e)}
                          disabled={pendiente}
                          className="rounded-[8px] border border-linea px-3 py-1.5 text-xs text-gris transition-colors hover:border-dorado hover:text-dorado-osc disabled:opacity-50"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => eliminar(e)}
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
