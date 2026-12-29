import type { MensajeVista } from "@/lib/chat/vista";
import { formatearInstante } from "@/lib/fechas";

/**
 * Un mensaje (diseño 4.3). El texto va como texto de React, con sus saltos de línea: una dirección web
 * no se vuelve enlace (decisión 10). Con solo fotos no pinta párrafo y dice cuántas a los lectores de
 * pantalla. Cada miniatura apunta a una ruta propia que firma por 120 s (diseño 8). Safari pinta la hora
 * distinta que el servidor («12:00 pm» contra «12:00 p.m.»): el `<time>` lleva `suppressHydrationWarning`.
 */
const CUANDO: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

export function Burbuja({
  mensaje: m,
  urlFoto,
  onVerFoto,
}: {
  mensaje: MensajeVista;
  urlFoto: (fotoId: string) => string;
  onVerFoto: (fotoId: string) => void;
}) {
  const fotos = m.fotos.length;
  return (
    <li className={`flex ${m.mio ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-[14px] border px-4 py-3 ${
          m.mio ? "border-rosa-vivo/30 bg-rosa-suave" : "border-linea bg-white"
        }`}
      >
        <p className="mb-1 flex flex-wrap items-baseline gap-x-2 text-[12px] text-gris">
          <span className="font-semibold text-tinta">{m.firma}</span>
          <time dateTime={m.creadoEn} suppressHydrationWarning>
            {formatearInstante(m.creadoEn, CUANDO)}
          </time>
        </p>
        {m.pedido ? (
          <p className="mb-1 text-[12px] text-gris">
            {m.pedido.href ? (
              <a href={m.pedido.href} className="underline">
                Sobre el pedido {m.pedido.numero}
              </a>
            ) : (
              <>Sobre el pedido {m.pedido.numero}</>
            )}
          </p>
        ) : null}
        {m.texto ? <p className="whitespace-pre-wrap break-words text-[14px] text-tinta">{m.texto}</p> : null}
        {fotos > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-2">
            {m.fotos.map((id, i) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onVerFoto(id)}
                  className="block overflow-hidden rounded-[10px] border border-linea hover:border-rosa-vivo"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- la ruta propia responde 302 a una URL firmada (diseño 8) */}
                  <img
                    src={urlFoto(id)}
                    alt={`Foto ${i + 1} de ${fotos}`}
                    loading="lazy"
                    className="h-24 w-24 object-cover"
                  />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {!m.texto && fotos > 0 ? <span className="sr-only">{fotos === 1 ? "1 foto" : `${fotos} fotos`}</span> : null}
      </div>
    </li>
  );
}
