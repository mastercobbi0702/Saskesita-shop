# Diseño: chat entre clientas y la tienda

**Fecha:** 2026-12-24 · **Rama:** `feat/chat` (sale de `feat/panel-y-respaldo` 6a0f9e9; se rebasa sobre `main` cuando se fusione el PR de funciones 0051/0052)
**Estado de partida:** producción en la migración 0050, tienda apagada y sin clientas. La 0051 (buscador) y la 0052 (corregir datos de entrega) van antes, en el PR de funciones. Este diseño agrega la **0053**.
**Aprobado por el usuario el 2026-12-24:** las 14 decisiones de la sección 2.

Las rutas de código son relativas a `saskesita/`. Las de `docs/`, `scripts/` y `.github/` son de la raíz del repositorio; `.superpowers/` está fuera de git. Las líneas citadas se revisaron en `feat/chat` 6a0f9e9; las de la 0052, en `feat/panel-y-respaldo` e79ab07. Los ejemplos («Ana», «Luz», «SK-01023») son inventados.

---

## 1. Contexto y objetivo

Hoy, después de comprar, la clienta solo habla con la tienda por WhatsApp o por correo. «Mi pedido» la manda a WhatsApp en varios lugares (`src/components/pedido/LoQueSigue.tsx:47`, `:191`, `:246`, `:304`, `:416`), y la dueña tiene que averiguar a mano quién le escribe y de qué pedido habla.

El chat lleva esa conversación a la tienda web. La clienta escribe desde «Mi cuenta» o desde «Mi pedido», con fotos. La dueña o la auxiliar contestan desde el panel, con los datos y los pedidos de la clienta a un lado.

Objetivos:
- Que cada mensaje llegue con su clienta y, si aplica, con su número de pedido.
- Que nada se pierda: correo si un mensaje lleva 15 minutos sin leer, contador en el menú y tarjeta en «Hoy».
- Que la seguridad la imponga la base, como en el resto de «Mi pedido».
- Sin servicios nuevos, sin secretos nuevos y sin tareas programadas nuevas.

## 2. Decisiones del usuario

1. **Quién escribe.** Las clientas con cuenta y quien compró sin cuenta (invitada). Las visitantes que no han comprado no tienen chat: siguen por WhatsApp. No hay reseñas.
2. **Con cuenta.** Página nueva «Mi cuenta → Mensajes», con **una** conversación por clienta. Si escribe desde un pedido («Escríbenos sobre este pedido»), el mensaje queda marcado con ese número.
3. **Sin cuenta.** En «Mi pedido» (`/p/<token>`), una sección «Mensajes con la tienda», con una conversación por pedido y el mismo acceso seguro que la subida de comprobante. Si pierde el enlace, lo recupera como hoy. Si después crea una cuenta con el mismo correo, esos pedidos no pasan a la cuenta (T&C 11.4) ni su conversación: la sigue viendo con su enlace.
4. **Contenido.** Texto de 1 a 2,000 caracteres y hasta 3 fotos por mensaje (cámara o carrete, incluido iPhone), reducidas como los comprobantes (2000 px), en un depósito **privado** nuevo. Se reutilizan la subida y la revisión de bytes de los comprobantes. El personal también manda fotos. Máximo 50 fotos por conversación.
5. **Firma.** La clienta ve las respuestas del personal firmadas «Saskesita»; en el panel se ve quién contestó.
6. **WhatsApp antes de comprar, chat después.** En «Mi pedido» y «Mi cuenta» el botón de WhatsApp se cambia por el chat. WhatsApp se queda en producto, contacto, ayuda y la página para recuperar el enlace. La lista exacta, con archivo y línea, sale de `git grep -nE "whatsapp|wa\.me" -- saskesita/src` (sección 13).
7. **Panel.** Administradora y auxiliar (almacén no).
   - Menú «Mensajes (N)»: N = conversaciones con mensajes de la clienta sin leer por el personal.
   - Bandeja: primero las sin contestar (la que más espera primero) y luego las demás por último mensaje. Cada renglón lleva nombre o «invitada», número de pedido, principio del último mensaje y cuánto lleva esperando. Filtros Sin contestar · Todas · Resueltas. Búsqueda por nombre, correo o número.
   - Conversación: mensajes con fotos (se agrandan al tocarlas). Al lado, los datos de la clienta (nombre, correo, teléfono), sus pedidos y el enlace a su ficha (`/panel/clientes/[id]`). Caja para contestar (texto y fotos). «Marcar como resuelta», que se reabre sola si ella escribe.
   - Al abrir la conversación queda leída: baja N y ya no sale el correo a la tienda.
   - La tienda puede escribir primero («Escribirle a la clienta», desde el pedido o la ficha).
   - En el detalle del pedido, un recuadro «Mensajes de este pedido».
   - En «Hoy», la tarjeta «Mensajes sin contestar: N · el más viejo lleva X h», con «Ver», que abre la bandeja filtrada.
   - Nadie edita ni borra mensajes. Sin respuestas guardadas.
8. **Avisos por correo** con la bandeja de avisos que ya existe. Regla de los 15 minutos: un mensaje sin leer por más de 15 minutos manda **un** correo, y no sale otro de esa conversación hasta que la persona la lea. A la tienda: «Tienes un mensaje nuevo de Ana (pedido SK-01023)», con enlace al panel, a su correo de contacto de la configuración. A la clienta: «Saskesita te contestó», con enlace a «Mi cuenta» o a «Mi pedido». Los correos **no** llevan el texto ni las fotos.
9. **Límites.** La clienta, máximo 20 mensajes cada 10 minutos («Espera unos minutos antes de mandar otro mensaje.»). Se reutiliza el freno de «Avísame», el boletín y «Mi pedido».
10. **Seguridad.** Todo lo impone la base (RLS y funciones). Fotos con enlaces firmados que caducan. Mensajes como texto simple, sin HTML, con los enlaces **no** clicables.
11. **Privacidad.** Finalidad nueva en el Aviso de privacidad, con texto propuesto para el abogado. Las clientas no usan el chat hasta encender (Etapa B). Conservación propuesta: mensajes y fotos se borran solos 12 meses después del último mensaje; lo hace `mantenimiento_diario` (su última versión). Mientras existan, entran al respaldo diario.
12. **Enfoque.** Chat propio, con tablas en la misma base. La página abierta se actualiza cada ~10 s (sin Realtime, sin widgets de terceros).
13. **Pruebas.** Unitarias, de contrato, RLS, integración, E2E por rol y en el celular (incluida una foto del carrete del tamaño de las de iPhone), axe en cada pantalla nueva, flujo nuevo «Chat» en la matriz R15. La futura simulación de 10,000 operaciones incluye mensajes. Los correos van a Mailpit, nunca reales.
14. **Producción.** PR aparte, después de fusionar el de funciones (0051/0052). Migración 0053 con guarda, previas de solo lectura, huellas md5 y reversa probada; runbook §0053; script `aplicar-0053.sh` que corre el usuario; ensayo local. Sin secretos ni variables nuevas en Vercel. El respaldo diario suma el depósito nuevo.

## 3. Enfoque y alternativas descartadas

**Chat propio:**
- **Tablas:** tres tablas nuevas en la misma base, `conversaciones`, `mensajes` y `mensajes_fotos` (sección 6).
- **Clienta:** nunca toca las tablas. Sus Server Actions llaman funciones que solo ejecuta el servidor con service role, como «Mi pedido» (`src/lib/datos/acciones-mi-pedido.ts:3-13`). La base revisa su acceso: el token del enlace con `_acceso_pedido` (`supabase/migrations/0036_pedido_confiable.sql:1067-1117`) o el uid de su sesión.
- **Personal:** funciones `SECURITY DEFINER` que empiezan con `es_personal('{administradora,auxiliar}')` (`0036_pedido_confiable.sql:95`).
- **Actualización:** la página abierta pide los mensajes nuevos cada 10 s con una Server Action, solo mientras la pestaña está a la vista (`document.visibilityState`). Al volver a la pestaña, pide de inmediato.
- **Fotos:** el camino de los comprobantes: URL firmada de subida, revisión de bytes en el servidor, depósito privado y enlaces firmados de 120 s para verlas.
- **Avisos:** la bandeja `avisos` y la tarea de pg_cron de cada 5 minutos que ya existen.

| Alternativa | Por qué se descarta |
|---|---|
| Supabase Realtime | La invitada no tiene sesión de Supabase: su acceso es un token en una cookie `httpOnly` que solo lee el servidor (`src/lib/acceso/cookie.ts:42-56`). Realtime obligaría a abrir la lectura de las tablas al navegador por otro camino. Además suma conexiones abiertas en el plan gratis, y 10 s bastan para el chat de una tienda. |
| Widget de terceros (Crisp, Tawk.to, Intercom…) | Los mensajes y las fotos se irían a otra empresa (encargado nuevo en el Aviso), con su script en la CSP (`src/proxy.ts:87-90`). No sabe de pedidos ni del acceso por enlace, y cuesta. |
| WhatsApp Business API | Costo por conversación, aprobación de Meta y número propio. Tampoco sabe de pedidos. WhatsApp sigue para antes de comprar. |
| Contestar el correo del aviso | Leer correos entrantes pide un buzón con webhook y es fácil de suplantar. Además el correo tendría que llevar el texto, y la decisión 8 lo prohíbe. |
| Borrar las fotos con SQL | `storage.protect_delete()` lo impide y, aunque se forzara, el archivo seguiría en el almacenamiento (sección 12). |
| Tarea nueva de pg_cron para la regla de 15 min | No hace falta: el aviso se encola con `enviar_desde` = ahora + 15 min y lo toma la tarea `avisos-saskesita` de cada 5 min (sección 9). |

## 4. Lo que ve la clienta

### 4.1 Con cuenta: «Mi cuenta → Mensajes»
- `ITEMS` de la navegación de la cuenta (`src/app/(tienda)/cuenta/_componentes/nav-lateral.tsx:7-12`) suma «Mensajes» → `/cuenta/mensajes`, solo con la tienda encendida.
- Página nueva `src/app/(tienda)/cuenta/mensajes/page.tsx`. La protege el layout de la cuenta: sin sesión, manda a `/login` (`src/app/(tienda)/cuenta/layout.tsx:19-20`). Pinta:
  - el título «Mensajes con Saskesita» y la línea «Contestamos {horario}», con el horario de atención de la configuración;
  - la conversación (4.3). Sin mensajes: «Todavía no hay mensajes. ¿En qué te ayudamos?»;
  - la caja para escribir.
- **Desde un pedido.** En `/cuenta/pedidos/[numero]` (`src/app/(tienda)/cuenta/pedidos/[numero]/page.tsx:23-27`) aparece el botón «Escríbenos sobre este pedido», que lleva a `/cuenta/mensajes?pedido=SK-01023`.
  - La caja muestra «Sobre el pedido SK-01023 · Quitar».
  - El mensaje queda marcado con ese pedido. En la conversación lleva la etiqueta «Sobre el pedido SK-01023», que enlaza al pedido.
  - La página revisa el número con `leerMiPedido(numero, { soloSesion: true })`, como `/cuenta/pedidos/[numero]`. Si no es de su cuenta, no pinta la etiqueta; si alguien la forzara, la base respondería `CHAT_PEDIDO_AJENO`.
- Puede escribir aunque no tenga pedidos, porque tiene cuenta (pregunta abierta 7).
- No puede marcar aquí sus pedidos de invitada (hechos sin sesión, aunque sea con el mismo correo): no son de su cuenta (T&C 11.4). La conversación de esos pedidos sigue en su enlace.

### 4.2 Sin cuenta: «Mensajes con la tienda» en «Mi pedido»
- Llega a `/pedido/[numero]` por `/p/<token>` (`src/app/p/[token]/route.ts:33-38`). `VistaMiPedido` suma la sección `id="mensajes"` «Mensajes con la tienda» justo después de «Lo que sigue» (`src/components/pedido/VistaMiPedido.tsx:123-131`).
- **Acceso:** el mismo de la subida de comprobante. La cookie `sk_token` vive solo en la ruta del pedido (`src/lib/acceso/cookie.ts:37-56`). Las Server Actions se mandan desde esa página y la reciben, y la base revisa el token con `_acceso_pedido`.
- Si la tienda le contestó y no lo ha leído, arriba de la página aparece «Saskesita te contestó · Leer», que baja a `#mensajes`.
- **Enlace vencido:** `/p/<token>` la manda a `/pedido/recuperar?motivo=vencido` (`route.ts:42`) y recupera su enlace como hoy. Con el enlace nuevo ve la misma conversación, porque va con el pedido y no con el enlace.
- **Pedido de una cuenta abierto con su enlace:** la sección dice «Este pedido es de una cuenta. Escríbenos desde Mi cuenta → Mensajes», con el enlace a `/cuenta/mensajes?pedido=SK-01023` (la base responde `CHAT_EN_TU_CUENTA`). Así una cuenta tiene una sola conversación (decisión 2).
- Si después crea una cuenta con el mismo correo, nada cambia: su pedido sigue siendo de invitada (`pedidos.cliente_id` vacío) y su conversación sigue en el enlace.

### 4.3 Lo común a las dos
- **Burbujas:**
  - Las suyas van a la derecha («Tú»). Las de la tienda, a la izquierda, firmadas «Saskesita», nunca con el nombre de quien contestó.
  - Llevan fecha y hora del Centro.
  - El texto es simple, con sus saltos de línea (`whitespace-pre-wrap`). Una dirección web se ve como texto, sin enlace (decisión 10).
- **Fotos:**
  - Van como miniaturas bajo el texto. Al tocarlas se abre `VisorFoto`, un diálogo accesible que se cierra con Esc o con «Cerrar».
  - Cada `<img>` apunta a una ruta propia que firma por 120 s (sección 8). El HTML nunca lleva una URL firmada.
- **Caja:**
  - Área de texto con la etiqueta «Tu mensaje» y el contador «0/2,000».
  - «Agregar fotos» (hasta 3, con vista previa y «Quitar») y «Enviar».
  - Bajo las fotos: «Para tu comprobante de pago usa «Subir comprobante» en tu pedido: una foto aquí no cuenta como pago.».
  - Bajo la caja, el aviso simplificado nuevo (`AvisoSimplificado contexto="mensajes"`, sección 17).
- **Actualización:**
  - Cada 10 s con la pestaña a la vista; al volver a ella, de inmediato.
  - Los mensajes nuevos se anuncian a los lectores de pantalla (`role="log"`, `aria-live="polite"`).
- **Leído:** con la pestaña visible y la conversación en pantalla, la página marca como leído hasta el último mensaje que mostró.
- **Historial:** se cargan los últimos 50 mensajes; «Ver mensajes anteriores» trae 50 más.
- **Errores:** salen bajo la caja, con el texto de `src/lib/errores/codigos.ts` (7.6). Si el envío falla, el texto escrito se queda.

### 4.4 Con la tienda apagada
Mientras `pedido_confiable.activo` sea falso (hoy en producción), las clientas no tienen chat:
- «Mi pedido» y «Mi cuenta» quedan como hoy, con WhatsApp (`ctx.activo`, `VistaMiPedido.tsx:126`).
- «Mensajes» no sale en el menú de la cuenta.
- `/cuenta/mensajes` dice «Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.», con el enlace.
- Las funciones responden `CHAT_NO_DISPONIBLE`.

## 5. El panel

### 5.1 Quién lo ve
| Rol | Menú «Mensajes» | Bandeja y conversación | Nombre, correo y teléfono de la clienta | Enlace a la ficha | Tarjeta en «Hoy» |
|---|---|---|---|---|---|
| administradora | sí | sí | sí | sí | sí |
| auxiliar | sí | sí | sí, los da la función de la conversación (pregunta abierta 6) | no: la ficha es solo de la administradora (`src/app/panel/clientes/[id]/page.tsx:33`) | sí |
| almacén | no | no: `requiereRol` la manda a `/panel` y las funciones responden `ROL_INSUFICIENTE` | no | no | no |

Permiso nuevo en `src/lib/auth/permisos.ts`: la unión `Seccion` (`:10-27`) suma `"mensajes"`, y `PERMISOS_POR_SECCION` (`:33-54`) suma `mensajes: ["administradora", "auxiliar"]`. La base repite la regla en cada función con `es_personal('{administradora,auxiliar}')`.

### 5.2 Menú y contador
- `ENLACES_PANEL` (`src/lib/panel/menu.ts:36-71`) suma «Mensajes» → `/panel/mensajes`, en el grupo «Ventas», después de «Comprobantes» y con `contador: "sinLeer"`.
- El tipo de `contador` (`:31`) acepta `"sinLeer"`. `LEYENDA` (`:86`) suma `sinLeer: "sin leer"`. `menuPara` (`:94-113`) recibe `sinLeer`.
- El layout del panel cuenta N para administradora y auxiliar como hoy cuenta «por transferir» (`src/app/panel/layout.tsx:29-36`, `:52-56`): `conversaciones` con `tienda_sin_leer_desde` no vacío, con la sesión y `head: true`. La RLS deja leer a esos dos roles.
- El menú sale aunque la tienda esté apagada; la bandeja queda vacía.
- **Celular:** la barra tiene hasta 5 botones (`src/app/panel/_componentes/barra-inferior.tsx:9`) y ya está llena (`menu.ts:80-84`). «Mensajes» va en «Más», con su contador (pregunta abierta 5). Se actualiza `tests/unit/menu-panel.test.ts:29-47`.

### 5.3 Bandeja: `/panel/mensajes`
Página nueva `src/app/panel/mensajes/page.tsx`, con `requiereRol(["administradora","auxiliar"])` (`src/lib/auth/roles.ts:64`).
- **Filtros:** pestañas con enlace: **Sin contestar** (`?filtro=sin_contestar`), **Todas** (por omisión) y **Resueltas** (`?filtro=resueltas`).
- **Orden:** primero las sin contestar, de la que más espera a la que menos (`esperando_desde` ascendente). Después, las demás por último mensaje, de la más reciente a la más vieja. «Resueltas» va por último mensaje.
- **Búsqueda** `?q=` («Buscar por nombre, correo o número de pedido»):
  - Usa `normalizar_busqueda` (`0038_descubrimiento_modelo.sql:38`) y la regla de número del buscador (`^(SK-?|#)?[0-9]+$`).
  - Un número encuentra la conversación de esa invitada o la de la cuenta dueña de ese pedido.
- **Renglón:**
  - Con cuenta, el nombre de la clienta. De invitada, el nombre de quien recibe el pedido con la marca «invitada» («Ana · invitada»), o solo «Invitada» si no hay nombre (pregunta abierta 9).
  - El número de pedido: el de la invitada, o el del último mensaje marcado.
  - El principio del último mensaje: 80 caracteres, como texto.
  - «espera hace 3 h» si está sin contestar; si no, la hora del último mensaje.
  - Va en negritas si tiene mensajes sin leer, y todo el renglón enlaza a la conversación.
- 25 por página, como `/panel/pedidos`. Solo salen conversaciones con al menos un mensaje.
- Vacía: «No hay mensajes sin contestar.» o «Todavía no hay mensajes.».

### 5.4 Conversación: `/panel/mensajes/[id]`
Página nueva `src/app/panel/mensajes/[id]/page.tsx`, con el mismo `requiereRol`.
- **Mensajes:**
  - Los de la tienda dicen «Saskesita · contestó Luz» y los de la clienta, su nombre.
  - Llevan la etiqueta «Sobre el pedido SK-01023», que enlaza a `/panel/pedidos/<id>`.
  - Las fotos se agrandan al tocarlas.
- **Al lado** (abajo en el celular):
  - nombre, correo y teléfono, con «Con cuenta» o «Invitada»;
  - sus pedidos, cada uno con su enlace: con cuenta, los 10 más recientes de su `cliente_id`; de invitada, su pedido;
  - «Ver ficha», solo para la administradora.
- **Caja para contestar:**
  - texto de 1 a 2,000 caracteres y hasta 3 fotos;
  - «Sobre el pedido», una lista con sus pedidos: por omisión el de `?pedido=`, y si no viene, ninguno;
  - «Enviar».
- **«Marcar como resuelta»** sale si está abierta. Una resuelta dice «Resuelta el 24/12 a las 10:15 por Luz» y se reabre sola cuando ella escribe.
- Se actualiza cada 10 s, igual que la de la clienta.
- **Al abrirla queda leída.** La marca una Server Action que corre cuando la página ya está a la vista, no el render del servidor. Así el `prefetch` de un enlace no la marca sin que nadie la abra.
- Sin editar, sin borrar y sin respuestas guardadas.

### 5.5 Desde el pedido y la ficha
- **Detalle del pedido** (`src/app/panel/pedidos/[id]/page.tsx`): junto a la sección «Cliente» (`:474-497`), el recuadro «Mensajes de este pedido».
  - Muestra los 5 mensajes más recientes marcados con ese pedido; si es de invitada, los de su conversación.
  - Lleva «Abrir la conversación» y «Escribirle a la clienta».
- **Ficha** (`src/app/panel/clientes/[id]/page.tsx`, junto a la sección de datos, `:50`): «Escribirle a la clienta».
- **«Escribirle a la clienta»** llama `abrir_conversacion_panel` y lleva a `/panel/mensajes/<id>?pedido=<pedido_id>`.
  - Si la conversación ya existe, la reutiliza; si no, la crea vacía.
  - El primer mensaje lo escribe la persona del personal (no hay plantillas).
- Con la tienda apagada estos botones no salen.

## 6. Modelo de datos y permisos (migración `0053_chat.sql`)

### 6.1 Tablas
```sql
create table if not exists public.conversaciones (
  id                     uuid primary key default gen_random_uuid(),
  cliente_id             uuid unique references public.clientes(id) on delete cascade,  -- con cuenta
  pedido_id              uuid unique references public.pedidos(id) on delete cascade,   -- invitada
  estado                 text not null default 'abierta' check (estado in ('abierta','resuelta')),
  resuelta_en            timestamptz,
  resuelta_por           uuid references public.usuarios_admin(id) on delete set null,
  creada_en              timestamptz not null default now(),
  ultimo_mensaje_en      timestamptz,             -- nulo = todavía sin mensajes
  ultimo_autor           text check (ultimo_autor in ('clienta','tienda')),
  esperando_desde        timestamptz,             -- «sin contestar» desde
  tienda_leyo_hasta      bigint not null default 0,
  tienda_sin_leer_desde  timestamptz,             -- «sin leer por la tienda» desde (menú)
  clienta_leyo_hasta     bigint not null default 0,
  clienta_sin_leer_desde timestamptz,
  check (num_nonnulls(cliente_id, pedido_id) = 1)
);
-- Índices parciales: (esperando_desde) y (tienda_sin_leer_desde) donde no son nulos; y (ultimo_mensaje_en desc).

create table if not exists public.mensajes (
  id              bigint generated always as identity primary key,
  conversacion_id uuid not null references public.conversaciones(id) on delete cascade,
  autor           text not null check (autor in ('clienta','tienda')),
  personal_id     uuid references public.usuarios_admin(id) on delete set null,  -- quién contestó
  acceso_id       uuid references public.pedido_accesos(id) on delete set null,  -- con qué enlace entró
  pedido_id       uuid references public.pedidos(id) on delete set null,         -- «Sobre el pedido…»
  texto           text not null check (char_length(texto) between 1 and 2000 and btrim(texto) <> ''),
  creado_en       timestamptz not null default now(),
  check (autor = 'tienda' or personal_id is null)
);
-- Índices: (conversacion_id, id) y (pedido_id, id) donde pedido_id no es nulo.

create table if not exists public.mensajes_fotos (
  id              uuid primary key default gen_random_uuid(),
  conversacion_id uuid not null references public.conversaciones(id) on delete cascade,
  mensaje_id      bigint references public.mensajes(id) on delete cascade,  -- nulo = subida, sin mandar
  ruta            text not null unique,
  sha256          text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  mime            text not null check (mime in ('image/jpeg','image/png','image/webp')),
  tamano_bytes    int not null check (tamano_bytes between 1 and 5242880),
  subida_por      text not null check (subida_por in ('clienta','tienda')),
  personal_id     uuid references public.usuarios_admin(id) on delete set null,
  subida_en       timestamptz not null default now(),
  check (ruta ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
         and split_part(ruta, '/', 1) = conversacion_id::text)
);
-- Índices: (conversacion_id), (mensaje_id) donde no es nulo y (subida_en) donde mensaje_id es nulo.
```
- **Mensajes que no cambian:** el disparador `mensajes_inmutables` (`before update`) lanza `MENSAJE_INMUTABLE` si cambia `texto`, `autor`, `conversacion_id` o `creado_en`. Solo el `on delete set null` toca `personal_id`, `acceso_id` y `pedido_id`.
- **Lo que no se guarda:** ni la IP ni el token. `acceso_id` apunta a la fila de `pedido_accesos` (`0036_pedido_confiable.sql:217-227`), que solo guarda la huella del token. Como es `set null`, la limpieza de accesos de 180 días (`0046_checkout_precios_saldo.sql:1026-1090`) sigue igual.
- **El texto se guarda normalizado** con `_chat_texto`:
  - `\r\n` pasa a `\n`;
  - se quitan los caracteres de control, salvo `\n` y `\t`;
  - se recortan las orillas.
  El límite de 2,000 se mide después.

### 6.2 Reglas de las rondas
| Pasa | Cambia en `conversaciones` |
|---|---|
| La clienta manda un mensaje | `esperando_desde = coalesce(esperando_desde, now())`; `estado = 'abierta'`, sin `resuelta_en` ni `resuelta_por`; si `tienda_sin_leer_desde` era nulo, pasa a `now()` y se encola el aviso a la tienda (sección 9); su lado de lo leído sube hasta `p_visto_hasta`; `ultimo_mensaje_en = now()`, `ultimo_autor = 'clienta'`. |
| La tienda manda un mensaje | `esperando_desde = null`; `estado` no cambia; si `clienta_sin_leer_desde` era nulo, pasa a `now()` y se encola el aviso a la clienta; el lado de la tienda sube hasta `p_visto_hasta`; `ultimo_mensaje_en = now()`, `ultimo_autor = 'tienda'`. |
| Un lado lee hasta X | `<lado>_leyo_hasta = greatest(<lado>_leyo_hasta, least(X, último id))`; `<lado>_sin_leer_desde` = `creado_en` del primer mensaje del otro lado con id mayor, o nulo si no hay. |
| Marcar como resuelta | `estado = 'resuelta'`, `resuelta_en = now()`, `resuelta_por` = quien la marcó, `esperando_desde = null`. No toca lo leído. |

- «Sin leer por la tienda» (menú) = `tienda_sin_leer_desde` no nulo.
- «Sin contestar» (bandeja y «Hoy») = `esperando_desde` no nulo. Una conversación así siempre está abierta.
- `p_visto_hasta` es el último id que la página tenía a la vista al mandar. Si en ese instante llegó otro mensaje, no queda leído sin haberse visto.
- `_chat_registrar_mensaje` bloquea la conversación (`for update`), así que dos mensajes simultáneos se registran uno tras otro.

### 6.3 Permisos
- RLS encendida en las tres tablas.
- Una sola política por tabla, de lectura (`for select to authenticated using (public.es_personal('{administradora,auxiliar}'))`). Es la misma regla de `pedidos` en la 0045 (`0045_acceso_y_seguridad.sql:107-108`).
- `revoke all on … from anon, authenticated, service_role; grant select on … to authenticated;`. Nadie escribe directo, ni siquiera el service role por PostgREST. Todo pasa por las funciones `SECURITY DEFINER`, cuyo dueño es `postgres`. Así la base impone que nadie edite ni borre.
- **Depósito `mensajes`:**
  - privado, de 5 MB y solo `image/jpeg`, `image/png` e `image/webp`, como `comprobantes` (`0014_funcionalidad_preventa.sql:55-61`) pero sin PDF. Se crea con `insert … on conflict (id) do nothing`;
  - política `mensajes_select_personal` en `storage.objects` (lectura para administradora y auxiliar), como `comprobantes_select_admin` (`0037_pedido_confiable_cierre.sql:44-47`);
  - sin políticas de insert, update ni delete: sube el servidor con URL firmada y borra el servidor con la API (sección 12).

## 7. Funciones y acciones

### 7.1 Funciones de la base para la clienta
Todas son `SECURITY DEFINER` con `set search_path = ''` y empiezan con `perform public._solo_servidor()` (`0036_pedido_confiable.sql:79`). Llevan `revoke all … from public, anon, authenticated` y `grant execute … to service_role`, como `autorizar_subida_comprobante` (`0036:4066-4067`). Los errores vuelven en `jsonb` (`{ok:false, error}`) y no con `raise`, para que el contador de `consumir_rate_limit` quede guardado, como en `autorizar_subida_comprobante` (`0036:4006-4067`).

**Parámetros comunes** `(p_numero text, p_token text, p_auth_uid uuid, …)`:
- `p_numero` nulo → conversación de la cuenta: la fila de `clientes` con `auth_user_id = p_auth_uid` (`0001_schema.sql:147-155`). Sin fila, `SIN_ACCESO`.
- `p_numero` con valor → `_acceso_pedido(p_numero, p_token, p_auth_uid)`. Sin acceso, `SIN_ACCESO`; si el pedido tiene `cliente_id`, `CHAT_EN_TU_CUENTA`.
- Con la tienda apagada, `CHAT_NO_DISPONIBLE`. Lo lee de `_config('pedido_confiable')->>'activo'`, como `_encolar_aviso` (`0036:1131-1132`).

| Firma | Regresa | Qué hace |
|---|---|---|
| `mensajes_clienta(p_numero text, p_token text, p_auth_uid uuid, p_desde_id bigint default null, p_antes_id bigint default null)` | `{ok, conversacion: {id, estado, sin_leer, fotos_usadas} \| null, mensajes: [{id, autor, firma, texto, creado_en, pedido_numero, fotos: [uuid]}], hay_anteriores}` | Hasta 50 mensajes: los posteriores a `p_desde_id` (actualización) o los anteriores a `p_antes_id` (historial). `firma` es «Saskesita» en los de la tienda. Nunca regresa `personal_id` ni nombres del personal. No crea la conversación. |
| `enviar_mensaje_clienta(p_numero text, p_token text, p_auth_uid uuid, p_pedido_numero text, p_texto text, p_fotos uuid[], p_visto_hasta bigint)` | `{ok, mensaje_id}` | Crea la conversación si falta y revisa el pedido marcado (de su cuenta; la invitada solo puede marcar el suyo), el texto, las fotos y el límite. Registra con `_chat_registrar_mensaje` y guarda `acceso_id` si entró por enlace. |
| `autorizar_foto_clienta(p_numero text, p_token text, p_auth_uid uuid, p_mime text, p_tamano int)` | `{ok, prefijo}` | Revisa el tipo, el tamaño, el tope de 50 y la cuota diaria, y crea la conversación si falta. `prefijo` = `<conversacion_id>/`. |
| `registrar_foto_clienta(p_numero text, p_token text, p_auth_uid uuid, p_ruta text, p_sha256 text)` | `{ok, foto_id}` | Revisa que la ruta sea de su conversación y que exista en `storage.objects` con su tipo y tamaño, como `registrar_comprobante` (`0036:4154-4155`). La guarda pendiente (`mensaje_id` nulo). |
| `marcar_leida_clienta(p_numero text, p_token text, p_auth_uid uuid, p_hasta_id bigint)` | `{ok}` | Su lado de lo leído (6.2). |
| `foto_clienta(p_numero text, p_token text, p_auth_uid uuid, p_foto_id uuid)` | `{ok, ruta}` | Solo si la foto es de su conversación: enviada por cualquiera de los dos, o pendiente subida por ella. |

**Internas** (sin `grant`):
- `_chat_texto(text) returns text`: normaliza el texto (6.1).
- `_mensajes_inmutables() returns trigger`: la del disparador `mensajes_inmutables` (6.1).
- `_chat_conversacion_clienta(p_numero text, p_token text, p_auth_uid uuid, p_crear boolean) returns jsonb`: resuelve el acceso, crea la conversación si hace falta y regresa `{conversacion_id, pedido_id, acceso_id}` o el error.
- `_chat_registrar_mensaje(p_conversacion_id uuid, p_autor text, p_personal_id uuid, p_acceso_id uuid, p_pedido_id uuid, p_texto text, p_fotos uuid[], p_visto_hasta bigint) returns jsonb`. Hace todo esto:
  - bloquea la conversación;
  - revisa el texto y el límite;
  - inserta el mensaje;
  - pega las fotos pendientes del mismo autor y de la misma conversación;
  - aplica 6.2 y encola los avisos.

### 7.2 Funciones de la base para el personal
Todas son `SECURITY DEFINER` y empiezan con `if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'`, como `corregir_envio_pedido` (`0052_corregir_envio.sql:69-70`). Llevan `revoke all … from public, anon, authenticated, service_role` y `grant execute … to authenticated` (`0052:172-173`). Son `DEFINER` porque la auxiliar no puede leer `clientes` (`0045_acceso_y_seguridad.sql:95-103`) y aquí necesita el nombre, el correo y el teléfono.

| Firma | Regresa | Qué hace |
|---|---|---|
| `bandeja_mensajes_panel(p_filtro text default 'todas', p_q text default null, p_pagina int default 1)` | `{total, filas: [{id, nombre, invitada, pedido_numero, extracto, ultimo_autor, ultimo_mensaje_en, esperando_desde, sin_leer, estado}]}` | 25 por página, con el orden de 5.3. |
| `conversacion_panel(p_id uuid, p_desde_id bigint default null, p_antes_id bigint default null)` | `{conversacion, clienta: {nombre, email, telefono, cliente_id}, pedidos: [{id, numero, estado, creado_en}], mensajes: [{id, autor, personal_nombre, texto, creado_en, pedido_id, pedido_numero, fotos}]}` | Lo que pinta 5.4. No marca leído. Si no existe, `CHAT_NO_EXISTE`. |
| `enviar_mensaje_panel(p_conversacion_id uuid, p_pedido_id uuid, p_texto text, p_fotos uuid[], p_visto_hasta bigint)` | `bigint` (id del mensaje) | El pedido marcado debe ser de esa clienta (o el de la invitada); si no, `CHAT_PEDIDO_AJENO`. |
| `abrir_conversacion_panel(p_cliente_id uuid, p_pedido_id uuid)` | `uuid` | Con un pedido de cuenta, la conversación de esa cuenta; con uno de invitada, la del pedido; con solo `p_cliente_id`, la de la cuenta. |
| `marcar_leida_panel(p_conversacion_id uuid, p_hasta_id bigint)` | `void` | El lado de la tienda de lo leído. |
| `resolver_conversacion_panel(p_conversacion_id uuid)` | `void` | 6.2. |
| `autorizar_foto_panel(p_conversacion_id uuid, p_mime text, p_tamano int)` | `text` (prefijo) | El tipo, el tamaño y el tope de 50. |
| `registrar_foto_panel(p_conversacion_id uuid, p_ruta text, p_sha256 text)` | `uuid` | Como la de la clienta. |
| `mensajes_de_pedido_panel(p_pedido_id uuid, p_limite int default 5)` | `jsonb` | El recuadro de 5.5. |

`enviar_mensaje_panel` y `abrir_conversacion_panel` responden `CHAT_NO_DISPONIBLE` con la tienda apagada. Las de lectura funcionan siempre.

**Del servidor:** `fotos_mensajes_por_borrar(p_tope int default 200) returns jsonb` (`_solo_servidor`, service role), descrita en la sección 12.

### 7.3 Funciones que la 0053 redefine
| Función | Última versión | Huella md5 de hoy (`pg_proc.prosrc`, base local en 0051) | Cambio |
|---|---|---|---|
| `mantenimiento_diario()` | `0046_checkout_precios_saldo.sql:1026-1090` | `8ba4aedf95b9f474779bd391948f4d3c` | Borra lo vencido del chat (sección 12). |
| `tareas_hoy()` | `0051_buscador_panel.sql:356-666` | `cbc2fd2f26a5c01cc76e0f0d350ef5ae` | Cola `mensajes_sin_contestar` (sección 11). |
| `_premisa_aviso(avisos)` | `0039_avisame.sql:227-243` | `ea733be4cbc4f80b3bd3be7b4f940edb` | Rama de los dos tipos nuevos (sección 9). |
| `_render_aviso(avisos)` | `0039_avisame.sql:245-288` | `5c549105940d30c1104bbb980ab24d0a` | Rama de los dos tipos nuevos (sección 9). |

La 0052 no las toca («No redefine ninguna función», `0052_corregir_envio.sql:20`). `version_esquema()` sigue en 36.

### 7.4 Server Actions y lecturas
- **`src/lib/datos/acciones-chat.ts`** (`"use server"`, service role, con la misma forma que `acciones-mi-pedido.ts`).
  - Cada acción empieza con `exigirMismoOrigen()` (`src/lib/seguridad/origen.ts:10`).
  - Arma el acceso con `acceso(numero)` (`acciones-mi-pedido.ts:59-62`: token de la cookie de ese pedido y uid de la sesión) o, con `numero` nulo, solo con la sesión; sin sesión, `SIN_ACCESO`.
  - Normaliza los errores como `llamar()` (`:65-82`).
  - Acciones:
    - `leerMensajesAction(e: { numero: string | null; desdeId?: number; antesId?: number })`
    - `enviarMensajeAction(e: { numero: string | null; pedido: string | null; texto: string; fotos: string[]; vistoHasta: number })`
    - `prepararFotoAction(e: { numero: string | null; mime: string; tamano: number })` → `{ ruta, token }`
    - `confirmarFotoAction(e: { numero: string | null; ruta: string })` → `{ fotoId }`
    - `marcarLeidaAction(e: { numero: string | null; hastaId: number })`
- **`src/lib/datos/acciones-chat-panel.ts`** (`"use server"`, con la sesión, `resolverRpc` y `esPersonal` de `src/lib/datos/resultado-panel.ts:63`, `:83`). Acciones:
  - `leerConversacionPanelAction`
  - `enviarMensajePanelAction`
  - `abrirConversacionAction` (redirige)
  - `marcarLeidaPanelAction`
  - `resolverConversacionAction`
  - `prepararFotoPanelAction` y `confirmarFotoPanelAction`. Estas dos revisan el rol con la sesión antes de usar el service role para Storage, como `prepararComprobanteReembolsoAction` (`src/lib/datos/acciones-compensaciones.ts:126-151`).
- **`src/lib/chat/leer.ts`** (lecturas para el primer render del servidor):
  - `leerChatClienta(numero | null)`: regresa la conversación o `{ enCuenta: true }`;
  - `leerBandeja(filtro, q, pagina)`;
  - `leerConversacionPanel(id)`;
  - `mensajesDePedidoPanel(pedidoId)`.
- **`src/lib/chat/reglas.ts`:**
  - `MAX_TEXTO = 2000`, `MAX_FOTOS_MENSAJE = 3`, `MAX_FOTOS_CONVERSACION = 50` e `INTERVALO_MS = 10_000`;
  - `normalizarTextoChat`, gemela de `_chat_texto`, para que el contador del navegador cuente igual que la base.
- `tests/unit/rpc-revocadas.test.ts` suma las seis funciones de la clienta: ningún archivo las llama con la sesión.

### 7.5 Rutas y componentes nuevos
| Archivo | Qué es |
|---|---|
| `src/app/(tienda)/cuenta/mensajes/page.tsx` | «Mi cuenta → Mensajes» (4.1). |
| `src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts` | Foto para la clienta con cuenta. Revisa la sesión ella misma, porque un `route.ts` no pasa por el layout. |
| `src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts` | Foto para la invitada. Está bajo la ruta del pedido, así que recibe la cookie del enlace. |
| `src/app/panel/mensajes/page.tsx` y `src/app/panel/mensajes/[id]/page.tsx` | Bandeja y conversación (5.3 y 5.4). |
| `src/app/panel/mensajes/foto/[id]/route.ts` | Foto para el personal. |
| `src/components/chat/Conversacion.tsx` | Cliente: lista, actualización cada 10 s, «leído» y caja. Sirve a la clienta y al panel. |
| `src/components/chat/Burbuja.tsx` | Un mensaje. Texto con `whitespace-pre-wrap break-words`, sin `dangerouslySetInnerHTML` y sin convertir direcciones en enlaces. |
| `src/components/chat/CajaMensaje.tsx` | Texto, contador, fotos y «Sobre el pedido». |
| `src/components/chat/VisorFoto.tsx` | Diálogo para ver una foto en grande. |
| `src/components/chat/SeccionMensajesPedido.tsx` | La sección `#mensajes` de «Mi pedido» y el aviso «Saskesita te contestó · Leer». |
| `src/lib/archivos/reducir-foto.ts` | `reducir()` sacada de `SubirComprobante.tsx:23-36`, con la opción `siempre` (sección 8). |
| `src/lib/avisos/plantillas/mensajes.ts` | Las plantillas de los dos correos nuevos. |

`ContextoMiPedido` (`LoQueSigue.tsx:36-43`) suma `chat: { href: string } | null`, y `VistaMiPedido.tsx:123-131` lo llena:
- `#mensajes` en el enlace;
- `/cuenta/mensajes?pedido=…` en la cuenta, o cuando el pedido es de una cuenta;
- `null` con la tienda apagada.

### 7.6 Códigos de error nuevos (`src/lib/errores/codigos.ts`)
| Código | Texto |
|---|---|
| `CHAT_ESPERA` | «Espera unos minutos antes de mandar otro mensaje.» |
| `CHAT_TEXTO_INVALIDO` | «Escribe un mensaje de 1 a 2,000 caracteres.» |
| `CHAT_FOTOS_MAXIMO` | «Puedes mandar hasta 3 fotos por mensaje.» |
| `CHAT_FOTOS_TOPE` | «Esta conversación ya tiene 50 fotos, el máximo. Puedes seguir escribiendo.» |
| `CHAT_FOTO_INVALIDA` | «Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla.» |
| `CHAT_EN_TU_CUENTA` | «Este pedido es de una cuenta: escríbenos desde Mi cuenta → Mensajes.» |
| `CHAT_PEDIDO_AJENO` | «Ese pedido no es de esta cuenta.» |
| `CHAT_NO_DISPONIBLE` | «Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.» |
| `CHAT_NO_EXISTE` | «Esa conversación ya no existe.» |
| `MENSAJE_INMUTABLE` | «Los mensajes no se pueden cambiar.» |

Se reutilizan `SIN_ACCESO`, `ROL_INSUFICIENTE` (`codigos.ts:10`), `DEMASIADOS_INTENTOS` y `CUOTA_DIARIA` (`:95-96`). `tests/unit/errores-codigos-sql.test.ts` exige que cada código de la 0053 tenga su texto.

## 8. Fotos
- **Elegirla:** `<input type="file" accept="image/jpeg,image/png,image/webp" multiple>`, sin `capture`. En el celular ofrece la cámara y el carrete. Si una foto llega en HEIC, se intenta abrir con `createImageBitmap`; si el navegador no puede, sale `CHAT_FOTO_INVALIDA`. Cómo se comporta en un iPhone real no está comprobado (sección 19).
- **Reducirla:** `reducir()` sale de `SubirComprobante.tsx:23-36` a `src/lib/archivos/reducir-foto.ts`, con lado máximo de 2000 px (`LADO_MAXIMO`, `:20`).
  - El comprobante la usa igual que hoy: se queda con el original si la versión reducida no es más chica.
  - El chat la usa con `siempre: true`: la vuelve a dibujar y la guarda en JPEG 0.85. Así se quitan los metadatos de la foto, incluida la ubicación GPS.
- **Subirla** (el camino del comprobante, `acciones-mi-pedido.ts:95-172`):
  1. `prepararFotoAction` pasa por `limitePorIp` y `autorizar_foto_clienta`, y crea la URL firmada de subida `createSignedUploadUrl(ruta, { upsert: false })` para `mensajes/<conversacion_id>/<uuid>.jpg`.
  2. El navegador sube con `uploadToSignedUrl` (`SubirComprobante.tsx:77-80`).
  3. `confirmarFotoAction` baja el archivo y revisa el tamaño, el tipo y la firma de los bytes (`firmaCoincide`, `src/lib/archivos/firma-archivo.ts:30-44`). Si no pasa, lo borra; si pasa, llama `registrar_foto_clienta` con su sha256.
  4. Al «Enviar», los `foto_id` van en `p_fotos`.
- **El personal** usa el mismo camino con `prepararFotoPanelAction` y `confirmarFotoPanelAction`.
- **Tipos:** `firma-archivo.ts` suma `esMimeFotoChat` (jpeg, png y webp; sin PDF). El tamaño máximo sigue en 5 MB (`TAMANO_MAXIMO`, `:23`).
- **Verla:** las rutas de 7.5 revisan el acceso, firman por 120 s y responden 302 con `Cache-Control: private, no-store`, como `src/app/panel/comprobantes/[id]/archivo/route.ts:13`, `:28-44`.
  - La de la clienta revisa con `foto_clienta` y firma con service role, porque ella no tiene política de lectura en el depósito.
  - La del panel firma con la sesión (política `mensajes_select_personal`).
  - La CSP ya deja cargar imágenes de Supabase (`src/proxy.ts:87`).
- **Topes:** 3 por mensaje y 50 por conversación, contando las pendientes y las de la tienda. Se cuentan con la conversación bloqueada. Además, la cuota diaria de las clientas (sección 10).

## 9. Avisos y regla de los 15 minutos
Dos tipos nuevos en `TIPOS_AVISO` (`src/lib/avisos/plantillas/index.ts:11-32`):

| Tipo | Para | `pedido_id` | Asunto | Cuerpo | Botón |
|---|---|---|---|---|---|
| `tienda_mensaje_nuevo` | tienda | el de la invitada; si es de cuenta, el pedido marcado en el mensaje, o nulo | «Tienes un mensaje nuevo de Ana (pedido SK-01023)»; sin pedido, «Tienes un mensaje nuevo de Ana» | «Ana te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.» | «Abrir en el panel» → `/panel/mensajes/<id>` (con `ruta`, `src/lib/avisos/plantillas/componer.ts:362-364`) |
| `te_contestamos` | clienta | de invitada, su pedido; de cuenta, nulo | «Saskesita te contestó» | «Tienes una respuesta de Saskesita sobre tu pedido SK-01023. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».» De cuenta: «… léelo en Mi cuenta → Mensajes.» | «Leer la respuesta». De invitada, un enlace privado nuevo `/p/<token>#mensajes`; de cuenta, `/cuenta/mensajes`. |

- **Cuándo se encolan:** en `_chat_registrar_mensaje`, solo cuando empieza una ronda (el `…_sin_leer_desde` del otro lado estaba vacío). Lo hace con `_encolar_aviso` (`0036_pedido_confiable.sql:1121-1150`):
  - `pedido_id`: el de la tabla de arriba;
  - `tipo` y `para`: los del aviso;
  - `datos`: `{conversacion_id, mensaje_id}`, sin datos personales, como pide la regla de `avisos` (`0036:247-266`);
  - `clave_idem`: `'chat:<para>:<mensaje_id>'`;
  - caduca en `now() + 7 días`;
  - `enviar_desde`: `now() + 15 minutos`.
- **Quién lo manda:** la tarea `avisos-saskesita` de pg_cron (cada 5 minutos, `supabase/snippets/0036_programar_avisos.sql:12`) llama a `disparar_avisos`. Esa función solo despierta al trabajador cuando hay avisos con `enviar_desde` vencido (`0049_preventas_avisame.sql:4175-4259`). El cron diario de Vercel también procesa la bandeja (`src/app/api/cron/liberar-reservas/route.ts:57`).
  - No hay tarea nueva: el conteo de pg_cron y sus pruebas no cambian.
  - El correo sale entre 15 y 20 minutos después del primer mensaje sin leer.
- **Si ya se leyó:** `tomar_avisos` revisa la premisa al tomar el aviso y, si ya no se cumple, lo descarta con `'premisa'` (`0036:8672`). La rama nueva de `_premisa_aviso` (`0039_avisame.sql:227-243`) pide que la conversación exista y que `tienda_leyo_hasta` (o `clienta_leyo_hasta`) siga menor que el `mensaje_id`. Así, si se abre la conversación antes de los 15 minutos, no sale el correo (decisión 7).
- **Un correo por ronda:** mientras el otro lado no lea, los mensajes que siguen no encolan nada. Al leer, la ronda se cierra, y el siguiente mensaje abre otra.
- **Lo que lleva el correo:** lo arma la rama nueva de `_render_aviso` (`0039:245-288`), y queda congelado al tomarlo (`0036:8680`).
  - Va como el de «Avísame»: `tienda.whatsapp` nulo (sin línea de WhatsApp en el pie, `componer.ts:370-376`) y `renglones` vacíos.
  - `datos` agrega `nombre`, `pedido_numero` y `ruta`. Nunca el texto ni las fotos.
- **Destinatarios de la tienda:** los mismos de los demás avisos a la tienda. Son «Correos de la tienda» (`avisos.correos_tienda`, `src/app/panel/configuracion/_componentes/formularios-fase3.tsx:107`) o, si está vacío, las administradoras activas (`0049_preventas_avisame.sql:1739-1747`). Pregunta abierta 4.
- **Destinataria clienta:** `clientes.email` (cuenta) o `pedidos.email` (invitada).
- **Enlace de la invitada:** `procesar.ts` ya crea un `/p/<token>` nuevo para cada aviso a la clienta con pedido (`src/lib/avisos/procesar.ts:86-97`).
  - `Contenido` (`componer.ts:146-158`) suma `ancla?: string` y `botonEnlace?: string`, para que el botón diga «Leer la respuesta» y lleve `#mensajes`.
  - El navegador conserva el `#mensajes` al seguir el 303 de `/p/<token>`, porque el `Location` no trae fragmento. Si el navegador de algún correo lo pierde, lo cubre el aviso de arriba de «Mi pedido» (4.2).
- **Con la tienda apagada,** `_encolar_aviso` los deja descartados con `'inactivo'`, como a todos.

## 10. Límites
| Qué | Dónde | Límite | Respuesta |
|---|---|---|---|
| Mensajes de la clienta | base: `consumir_rate_limit('chat:' \|\| conversacion_id, 20, 600)` (`0020_rate_limit.sql:43-76`) | 20 cada 10 min por conversación | `CHAT_ESPERA` |
| Envíos desde una conexión | acción: `limitePorIp("chat", 40, 600)` (`src/lib/seguridad/rate-limit.ts:85-100`), falla cerrado | 40 cada 10 min por IP | `CHAT_ESPERA` |
| Fotos desde una conexión | acción: `limitePorIp("chat_foto", 30, 600)` | 30 cada 10 min por IP | `DEMASIADOS_INTENTOS` |
| Fotos por mensaje | base | 3 | `CHAT_FOTOS_MAXIMO` |
| Fotos por conversación | base, con la conversación bloqueada | 50, contando las de la tienda | `CHAT_FOTOS_TOPE` |
| Fotos de todas las clientas al día | base: `consumir_rate_limit('chat_fotos:global', 200, 86400)` y 150 MB desde las 00:00 del Centro | 200 fotos y 150 MB | `CUOTA_DIARIA` |
| Personal | — | sin límite de frecuencia; los mismos topes de fotos | — |

- **Mismo freno de siempre:** es el que usan «Avísame» (`src/lib/datos/acciones-avisame.ts:47-53`), el boletín (`src/lib/datos/acciones-boletin.ts:45-47`) y «Mi pedido» (`acciones-mi-pedido.ts:103`, `:134`).
- **Ventana fija:** si los mensajes caen en el borde de dos ventanas, en el peor caso pasan 40 en poco más de un minuto. Es lo mismo que pasa con los demás frenos.
- **La lectura** cada 10 s no lleva límite por IP, igual que abrir «Mi pedido». El token se revisa en cada llamada, y la lectura se detiene con la pestaña oculta.
- **Limpieza:** `rate_limits` se limpia a 1 día (`0046_checkout_precios_saldo.sql:1026-1090`), y la ventana más larga sigue siendo de 1 día.
- **Cuotas fijas** en la 0053, no en `plazos`: `_plazo` no tiene valores por omisión (`0036:108-125`) y meterlas ahí obligaría a tocar la configuración. Como referencia, la cuota de los comprobantes es de 400 subidas y 300 MB al día (`0036:625-626`).

## 11. «Hoy»
**`tareas_hoy()`** se redefine desde su última versión (`0051_buscador_panel.sql:356-666`). Queda igual salvo dos cosas:
- `permisos` (`:392-416`) suma la fila `(24, 'mensajes_sin_contestar', '{administradora,auxiliar}')`.
- `filas` suma:
  ```sql
  select 'mensajes_sin_contestar', c.id, null, c.esperando_desde, null, null,
         case when c.esperando_desde < now() - interval '48 hours' then 'rojo'
              when c.esperando_desde < now() - interval '24 hours' then 'ambar' end,
         extract(epoch from c.esperando_desde)
    from public.conversaciones c
   where c.esperando_desde is not null
  ```
  Tiene el mismo semáforo que los comprobantes (`:418`; pregunta abierta 8) y no lleva nombre ni teléfono.

**`src/lib/hoy/tareas.ts`:**
- `ClaveCola` (`:11-35`) suma `"mensajes_sin_contestar"`.
- `DefCola.caso` (`:64-74`) acepta `"conversacion"`.
- `COLAS` (`:85`) suma `{ seccion: "mensajes", parte: (n) => \`${n} sin contestar\`, href: "/panel/mensajes?filtro=sin_contestar", caso: "conversacion" }`.
- `textoCaso` (`:294-311`) arma «el más viejo lleva 5 h» con `cuantoLleva()`, gemela de `antiguedad()` (`:275-282`), y enlaza a `/panel/mensajes/<id>`.
- `TARJETAS` (`:233-256`) suma `{ clave: "mensajes", titulo: "Mensajes sin contestar", accion: "Ver", colas: ["mensajes_sin_contestar"] }` en segundo lugar, después de «Comprobantes por revisar».

**Cómo se ve:** «Mensajes sin contestar: 3 · el más viejo lleva 5 h», con «Ver» → `/panel/mensajes?filtro=sin_contestar`. Con 0 no sale (`armarTarjetas`, `:313`).

**Guarda y huella:** la 0053 se niega a correr si `tareas_hoy` no es la de la 0051 (sección 16), y la previa compara su md5.

**Pruebas que cambian:**
- `tests/unit/hoy-tareas.test.ts`;
- `tests/integracion/tareas-hoy.test.ts` y `tareas-hoy-colas.test.ts` (colas por rol);
- `tests/integracion/tareas-hoy-rendimiento.test.ts` (con conversaciones sembradas);
- `tests/hoy-colas.admin.spec.ts`.

## 12. Conservación y borrado
**La regla:** una conversación se borra entera, con sus mensajes y sus fotos, 12 meses después de su último mensaje (`ultimo_mensaje_en`). Si la clienta borra su cuenta, su conversación se va con ella (`on delete cascade` de `clientes`).

**Se borra en dos pasos:**
1. **Las filas, en la base.** `mantenimiento_diario()` corre con pg_cron a las `30 10 * * *` (`0036:9343-9348`). Se redefine desde `0046_checkout_precios_saldo.sql:1026-1090` y suma tres borrados:
   - `delete from public.conversaciones where ultimo_mensaje_en < now() - interval '12 months'`, que se lleva en cascada los mensajes y las fotos;
   - las conversaciones sin mensajes de más de 7 días (`ultimo_mensaje_en is null and creada_en < now() - interval '7 days'`): las que dejó una foto sin mensaje o un «Escribirle a la clienta» que no se mandó;
   - las fotos pendientes de más de 24 h (`mensaje_id is null and subida_en < now() - interval '24 hours'`).
   Sus conteos se suman al `jsonb` que regresa: `chat_conversaciones`, `chat_vacias` y `chat_fotos_pendientes`.
2. **Los archivos, en el servidor.** El cron diario de Vercel `/api/cron/liberar-reservas` corre a las 07:00 UTC, protegido con `CRON_SECRET` (`route.ts:40-67`, `vercel.json`).
   - Suma el paso `borrarFotosMensajes()`, gemelo de `limpiarHuerfanos()` (`route.ts:22-38`). Llama a `fotos_mensajes_por_borrar(200)` y borra esas rutas con `supabase.storage.from("mensajes").remove(rutas)`.
   - Un fallo va a Sentry (`capturarError`) y no tumba lo demás.
   - **`fotos_mensajes_por_borrar(p_tope int default 200) returns jsonb`** regresa `{rutas, alerta}`: los objetos del depósito `mensajes` sin fila en `mensajes_fotos` y con más de 24 h. Si son más que el tope, no regresa ninguno y manda una alerta, como `subidas_huerfanas` (`0036:4448-4476`): un borrado masivo se revisa antes.
   - No depende de `LIMPIEZA_HUERFANOS`. Esa bandera cuida los comprobantes, que se conservan años; aquí borrar es la regla aprobada.

**Por qué así:**
- Borrar con SQL no sirve. `storage.objects` tiene el disparador `protect_objects_delete` → `storage.protect_delete()`, que rechaza el borrado directo («Direct deletion from storage tables is not allowed. Use the Storage API instead.»; lo comprobé en la base local). Aunque se brincara con `storage.allow_delete_query`, como hace la reversa de la 0048 (`supabase/reversa/reversa-0048.sql:2725-2731`), solo se borraría el registro y el archivo seguiría en el almacenamiento.
- Llamar a la API de Storage desde la base (pg_net) pediría la llave de service role en Vault y otra tarea de pg_cron.
- El cron de Vercel ya existe, ya tiene la llave y ya alerta.
- El tiempo entre los dos pasos no expone nada: las filas se borran a las 10:30 UTC y los archivos a las 07:00 UTC del día siguiente, y sin fila ninguna función firma esa foto.

**Respaldos:** mientras existan, los mensajes y las fotos entran al respaldo diario (sección 14). Las copias se borran solas a los 90 días. Lo dice el Aviso (sección 17).

## 13. Cambios de WhatsApp (lista exacta)
**La regla:** con la tienda encendida, en «Mi pedido» y «Mi cuenta», los botones y textos que mandan a WhatsApp después de comprar se cambian por «Escribir un mensaje». En el enlace, el botón baja a `#mensajes`; en la cuenta, lleva a `/cuenta/mensajes?pedido=SK-01023`. Con `ctx.chat` nulo (tienda apagada), todo queda como hoy.

### 13.1 Lo que encuentra `git grep -nE "whatsapp|wa\.me" -- saskesita/src` (sin `src/types/supabase.ts`)
| Archivo:línea | Qué es | Con el chat |
|---|---|---|
| `src/app/(tienda)/contacto/page.tsx:19, 23, 40, 45, 47` | WhatsApp en Contacto | Se queda |
| `src/app/(tienda)/legal/devoluciones/page.tsx:87, 88, 150, 155` | WhatsApp en la política de devoluciones | Se queda (el abogado revisa su texto, sección 17) |
| `src/app/(tienda)/pedido/[numero]/page.tsx:20` | `SinAcceso` cuando no hay acceso | Se queda: sin acceso no hay chat |
| `src/app/(tienda)/pedido/recuperar/page.tsx:57` | Recuperar el enlace | Se queda (decisión 6) |
| `src/app/(tienda)/producto/[slug]/page.tsx:118` | Ficha de producto | Se queda |
| `src/app/checkout/_componentes/formulario-checkout.tsx:244` | Límite de pedidos abiertos, antes de comprar | Se queda |
| `src/app/panel/_componentes/tarjeta-hoy.tsx:47, 49` | Botón del personal en «Esperando pago que vence hoy» | Se queda (herramienta del personal) |
| `src/app/panel/configuracion/_componentes/formularios-config.tsx:320, 321` y `lectura-config.ts:24, 69` | El número de WhatsApp de la tienda | Se queda |
| `src/app/panel/pedidos/[id]/_componentes/cancelar-pedido.tsx:141, 380` y `preventa-pedido.tsx:83, 343` | Medio de la constancia («Por WhatsApp») | Se queda (pregunta abierta 1) |
| `src/app/panel/reembolsos/_componentes/registrar-devolucion.tsx:28, 112, 115`, `tarjeta-compensacion.tsx:3, 46, 88` y `tarjeta-devolucion.tsx:3, 18, 47` | Origen del aviso y botón del personal | Se queda |
| `src/app/panel/validacion-pagos/_componentes/datos-clienta.tsx:2, 8` | Botón del personal | Se queda |
| `src/components/pedido/CancelarCompra.tsx:77, 174, 183` | «escríbenos por WhatsApp» para cancelar cuando no se puede en línea | Se queda por ahora (pregunta abierta 1) |
| `src/components/pedido/FormularioRecuperar.tsx:30, 35, 46` | Recuperar el enlace | Se queda |
| `src/components/pedido/LoQueSigue.tsx:38` | `ContextoMiPedido.whatsapp` | Se queda (lo usan `CancelarCompra` y la tienda apagada) y se suma `chat` |
| `src/components/pedido/LoQueSigue.tsx:191` | Enlace «Escribir por WhatsApp» de «Venció tu apartado» (`:204`) | **Cambia** a «Escribir un mensaje» |
| `src/components/pedido/LoQueSigue.tsx:246` | Enlace «Escribir por WhatsApp» de la preventa vencida (`:294`) | **Cambia** |
| `src/components/pedido/LoQueSigue.tsx:304` | Enlace «Escribir por WhatsApp» del bloque de pago (`:514`) | **Cambia** |
| `src/components/pedido/LoQueSigue.tsx:416` | «Avísale a la tienda por WhatsApp que ya lo subiste» (`:440`) | **Cambia** a «Avísale a la tienda con un mensaje», que abre la caja con «Ya subí mi comprobante.» |
| `src/components/pedido/LoQueSigue.tsx:604` | `whatsapp` que recibe `CancelarCompra` | Se queda |
| `src/components/pedido/SinAcceso.tsx:5, 6` | Sin acceso | Se queda |
| `src/components/pedido/VistaMiPedido.tsx:127` | Arma `ctx.whatsapp` | Se queda y suma `ctx.chat` |
| `src/components/tienda/CompartirProducto.tsx:77` | Compartir un producto | Se queda (no es contacto) |
| `src/components/tienda/Footer.tsx:62, 63, 156, 198, 200` | Pie de página | Se queda |
| `src/components/tienda/TicketCompra.tsx:164` | Contacto en el ticket impreso | Se queda (constancia de compra) |
| `src/lib/avisos/plantillas/componer.ts:100, 370` | WhatsApp del pie de los correos | Se queda; los dos correos nuevos lo llevan nulo |
| `src/lib/comprobantes/revision.ts:130`, `src/lib/contacto.ts:5, 12, 22`, `src/lib/datos/acciones-cancelacion.ts:42`, `acciones-config.ts:146, 166, 169, 173, 176, 182`, `acciones-devoluciones.ts:101`, `config-publica.ts:66`, `pedido-detalle-admin.ts:250`, `reembolsos-admin.ts:394` y `src/lib/hoy/tareas.ts:2, 267, 284, 286, 310` | Funciones de apoyo, configuración y panel | Se quedan |

### 13.2 Textos con «WhatsApp» en mayúscula que ese `grep` no encuentra
| Archivo:línea | Texto de hoy | Con el chat |
|---|---|---|
| `LoQueSigue.tsx:47` | «No pudimos aceptar tu pago. Escríbenos por WhatsApp y lo resolvemos contigo.» | **Cambia** a «Escríbenos un mensaje y lo resolvemos contigo.» |
| `LoQueSigue.tsx:201` | «Si se te pasó, escríbenos por WhatsApp antes del…» | **Cambia** a «escríbenos un mensaje antes del…» |
| `LoQueSigue.tsx:331` | «Te escribimos por WhatsApp para acordar la entrega.» (contra entrega) | Se queda: la entrega en Acapulco se acuerda por WhatsApp (T&C 5.3) |
| `LoQueSigue.tsx:406`, `:413` y `:415` | «escríbenos por WhatsApp» cuando ya no puede subir comprobante (T&C 4.5) | **Cambia** a «escríbenos un mensaje», con el visto bueno del abogado (sección 17) |
| `LoQueSigue.tsx:474` | «Pídenos los datos bancarios por WhatsApp para completar tu pago.» | **Cambia** a «Pídenos los datos bancarios con un mensaje para completar tu pago.» |
| `CancelarCompra.tsx:186`, `:204` y `:207` | «escríbenos por WhatsApp» / «por WhatsApp o correo» (T&C 8.2) | Se queda (pregunta abierta 1) |
| `src/app/(tienda)/pedido/[numero]/_componentes/boton-pagar-mp.tsx:29` | Mercado Pago no disponible | Se queda (Mercado Pago es fase 2) |
| `src/app/(tienda)/cuenta/_componentes/form-datos.tsx:91` | «Teléfono (WhatsApp)» | Se queda: es su teléfono |

`tests/unit/whatsapp-mi-pedido.test.ts` (nueva) fija esta lista:
- con `ctx.chat`, «Mi pedido» no pinta enlaces `wa.me`, salvo `CancelarCompra`;
- con `ctx.chat` nulo, todos los de hoy siguen.

## 14. Respaldo
- `scripts/respaldar-archivos.mjs:35`: `DEPOSITOS` suma `"mensajes"` y quedan cinco.
  - Si el depósito no existe en el origen, el respaldo falla con «el depósito «mensajes» no existe en el origen» (`:216-218`).
  - Por eso el código se fusiona **después** de aplicar la 0053 en producción (sección 16).
- `.github/workflows/respaldo-diario.yml:114`: «Archivos de los cinco depósitos (cifrados; solo sube lo nuevo)».
- `tests/unit/respaldo-workflow.test.ts:127-128`, `:167` y `:372`, y `docs/runbooks/respaldo.md:48`, `:63`: «cuatro» pasa a «cinco» y la lista nueva.
- `tests/integracion/respaldar-archivos.test.ts` (el arnés) siembra también un archivo en `mensajes` y revisa que vuelva igual.
- **Prueba semanal** (`.github/workflows/probar-restauracion.yml:102-109`): restaura los archivos con el mismo script.
  - Para cada depósito exige que exista en el destino y, si no, pide restaurar primero la base, que trae `storage.buckets` (`respaldar-archivos.mjs:395-401`).
  - Con la 0053 en la base, `mensajes` viene incluido.
- **Las tres tablas** van en el volcado de siempre. La política del depósito sale sola en `scripts/respaldo/consulta-extras.sql`, que lee `storage` de forma dinámica.
- Lo que se borra a los 12 meses sigue hasta 90 días en las copias.

## 15. Pruebas
Todo corre en la pila local; los correos se leen en Mailpit (`tests/helpers/mailpit.ts`) y nunca salen de verdad.

### 15.1 Por tipo
- **Unitarias** (`tests/unit/`):
  - `chat-reglas.test.ts`: normalización, los 2,000 caracteres y que el contador del navegador cuente igual que la base.
  - `chat-burbuja.test.ts`: una dirección web sale como texto, sin `<a>`; ningún archivo de `src/components/chat` usa `dangerouslySetInnerHTML`; la clienta ve «Saskesita» y nunca el nombre del personal.
  - `reducir-foto.test.ts`: con `siempre`, siempre JPEG de 2000 px o menos; el comprobante, como hoy.
  - `menu-panel.test.ts`: «Mensajes» en «Más» para administradora y auxiliar; el almacén no lo tiene.
  - `hoy-tareas.test.ts`: la tarjeta nueva y «el más viejo lleva 5 h».
  - `plantillas-avisos.test.ts`: los dos tipos nuevos sin texto ni fotos y con sus asuntos.
  - `whatsapp-mi-pedido.test.ts`: la lista de 13.
  - `respaldo-workflow.test.ts`: cinco depósitos.
  - `errores-codigos-sql.test.ts` y `rpc-revocadas.test.ts`: corren solas sobre lo nuevo.
- **Contrato** (`tests/contract/`):
  - `acciones-chat.test.ts`: `exigirMismoOrigen`; `limitePorIp` falla cerrado; argumentos de cada RPC; token de la cookie con `numero`; sin sesión y sin `numero`, `SIN_ACCESO`.
  - `acciones-chat-panel.test.ts`: el rol se revisa antes del service role.
  - `chat-foto-ruta.test.ts`: 302 firmado por 120 s con `no-store`; 404 sin acceso; la de la cuenta sin sesión.
  - `cron-jobs.test.ts`: `liberar-reservas` llama a `fotos_mensajes_por_borrar` y a `remove` del depósito `mensajes`; con la alerta no borra; un fallo avisa y no tumba lo demás.
  - `avisos-procesar.test.ts`: `te_contestamos` de invitada da `/p/<token>#mensajes`; el de cuenta, `/cuenta/mensajes`.
- **RLS** (`tests/rls/chat.test.ts`):
  - anon y una clienta con sesión no leen ni escriben ninguna de las tres tablas, ni ejecutan las funciones de la clienta (solo service role);
  - el almacén recibe `ROL_INSUFICIENTE` y 0 filas; la administradora y la auxiliar leen;
  - el service role tampoco escribe directo por PostgREST;
  - en el depósito `mensajes` la clienta no lista, no lee y no sube; el personal firma; nadie borra salvo el service role por la API.
- **Integración** (`tests/integracion/`):
  - `chat.test.ts`:
    - acceso por token y por sesión; `CHAT_EN_TU_CUENTA`; marcar un pedido ajeno;
    - texto vacío o de 2,001; tienda apagada → `CHAT_NO_DISPONIBLE`;
    - rondas, leído y `p_visto_hasta`; resuelta y reabierta; un mensaje no se puede cambiar;
    - `ultimo_mensaje_en` y orden de la bandeja; búsqueda por nombre, correo y número.
  - `chat-limites.test.ts`: el mensaje 21 en 10 minutos da `CHAT_ESPERA` y el contador queda guardado; 3 y 50 fotos; cuota diaria.
  - `chat-avisos.test.ts`:
    - un aviso por ronda, con `enviar_desde` de 15 minutos;
    - si se lee antes, se descarta con `'premisa'`;
    - si no, se envía a Mailpit sin el texto;
    - el de la tienda va a «Correos de la tienda» o a las administradoras.
  - `chat-conservacion.test.ts`: con fechas viejas, `mantenimiento_diario` borra a los 12 meses, las vacías a los 7 días y las pendientes a las 24 h; `fotos_mensajes_por_borrar` respeta las 24 h y el tope.
  - `chat-fotos.test.ts`: bytes que no son lo que dicen; ruta de otra conversación; sha256.
  - Además: `tareas-hoy*.test.ts` (sección 11), `runbook-0053.test.ts`, `reversa-0053.test.ts` y `guarda-0053.test.ts` (sección 16).
- **Axe:** cada pantalla nueva pasa axe dentro de su spec E2E: «Mi cuenta → Mensajes», la sección de «Mi pedido», la bandeja, la conversación y el visor de fotos.

### 15.2 Recorridos E2E (Playwright, con la tienda encendida en la base local)
1. **`tests/chat-clienta.encendido.spec.ts`** (con cuenta):
   - Ana abre su pedido SK-01023 y pulsa «Escríbenos sobre este pedido».
   - Escribe y adjunta una foto.
   - La dueña ve «Mensajes (1)» y el mensaje marcado «Sobre el pedido SK-01023», con la foto.
   - La dueña contesta. Ana lo ve firmado «Saskesita» en menos de 15 s, sin recargar.
   - En otra prueba Ana no lo lee: la prueba adelanta el `enviar_desde` del aviso en la base local, y le llega a Mailpit «Saskesita te contestó» sin el texto, y solo uno aunque la tienda mande tres.
2. **`tests/chat-invitada.encendido.spec.ts`** (sin cuenta):
   - Entra por `/p/<token>`, escribe en «Mensajes con la tienda» y la tienda contesta.
   - Su enlace vence: recupera uno nuevo en `/pedido/recuperar` y ve la misma conversación.
   - Con el correo «Saskesita te contestó», el botón la lleva a `#mensajes`.
3. **`tests/chat-panel.encendido.spec.ts`:**
   - La dueña escribe primero desde el pedido («Escribirle a la clienta») y desde la ficha.
   - La auxiliar contesta y el panel dice «contestó» con su nombre.
   - El almacén no ve «Mensajes» y `/panel/mensajes` lo manda a `/panel`.
   - Filtros, orden y búsqueda de la bandeja; «Marcar como resuelta» y reabrir.
   - La tarjeta de «Hoy» y su «Ver».
   - Abrir antes de 15 min evita el correo a la tienda.
4. **`tests/chat-movil.encendido-movil.spec.ts`** (iPhone 13, WebKit, como `tests/subida-celular.encendido-movil.spec.ts:1-11`):
   - Una foto de 4032×3024 de más de 5 MB se sube reducida a 2000 px y sin datos GPS.
   - Un archivo HEIC que el navegador no abre da `CHAT_FOTO_INVALIDA`.
   - La caja y el visor se usan con el dedo.
5. **`tests/chat-whatsapp.encendido.spec.ts`:**
   - En «Mi pedido» y «Mi cuenta» los botones de 13 llevan al chat.
   - Producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp.
   - Con la tienda apagada, todo como hoy.

### 15.3 Matriz R15 y simulación
- **Matriz:** `.superpowers/scripts/matriz/cierre-chat-0053.py` (re-ejecutable, con `--escribir`, como `cierre-buscador-0051.py`) suma lo siguiente a `.superpowers/reorganizacion/inventario-flujos-2026-12-16.json`:
  - en el área de faltantes, el flujo **FX-17 «Chat entre clientas y la tienda»**. Si al construir ya está ocupado, el script toma el siguiente número libre y lo imprime. Sus pasos: escribir con cuenta, desde un pedido, como invitada, fotos, enlace vencido, bandeja, contestar, resolver, la tienda primero, correos de 15 minutos, límites, «Hoy», conservación, respaldo y WhatsApp;
  - el flujo siguiente, **«0053 a producción»**;
  - pasos en `PANT-CUENTA`, `PANT-CHECKOUT-PEDIDO` y `PANT-PANEL`.
  Al final, `verificar-referencias.py` debe quedar en 0.
- **Simulación:** la simulación de 10,000 operaciones (después del chat) incluye mensajes de clientas y del personal, fotos, lecturas y resoluciones. Suma estas invariantes a `tests/helpers/invariantes.ts`:
  - una clienta nunca ve la conversación de otra;
  - cada ronda sin leer de más de 15 minutos tiene exactamente un aviso;
  - `tienda_sin_leer_desde` cuadra con los mensajes;
  - no hay fotos sin fila después del borrado.

## 16. Producción
**Orden:**
1. Se fusiona el PR de funciones (0051/0052) y se aplican en producción con su cadena.
2. `feat/chat` se rebasa sobre `main` y abre su propio PR en borrador.
3. Ensayo local completo (abajo).
4. El usuario corre `aplicar-0053.sh`: respaldo previo, previas, aplicar y verificar.
5. Se fusiona el PR del chat (código y respaldo con cinco depósitos) y Vercel despliega.
6. Las clientas no lo ven sino hasta la Etapa B, con el Aviso nuevo publicado.

**Los dos órdenes:** primero el SQL.
- Código nuevo sin la 0053: el layout del panel consultaría `conversaciones`, que no existe, y el respaldo diario fallaría por el depósito.
- La 0053 sin código nuevo: nada cambia para nadie. Las tablas quedan vacías y nadie llama a las funciones nuevas. `tareas_hoy` regresa una cola de más, que el código de hoy ignora porque `armarTarjetas` solo pinta las de `TARJETAS`. `mantenimiento_diario` regresa ceros de más.

**Migración `supabase/migrations/0053_chat.sql`:**
- **Cabecera** como la de la 0052 (`0052_corregir_envio.sql:1-23`): qué cambia, que `version_esquema()` sigue en 36, que es re-ejecutable, y dónde están la reversa y la guía.
- **Al empezar:** `begin; set local lock_timeout = '5s'; set local statement_timeout = '60s';`.
- **Guarda:**
  - `GUARDA_0053` si falta `es_personal`, `_encolar_aviso`, `_acceso_pedido`, `consumir_rate_limit`, `normalizar_busqueda` o `_solo_servidor`;
  - «Falta la 0052 (corregir_envio_pedido): aplícala antes» si `to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)')` es nulo, como la 0052 pide la 0051 (`0052:40-42`);
  - `GUARDA_0053` si alguna de las cuatro funciones que se redefinen no es la esperada: `tareas_hoy` debe contener `_enviados_sin_entregar()` (solo la de la 0051 en adelante), `mantenimiento_diario` debe contener `rate_limits` (la de la 0046) y `_premisa_aviso` y `_render_aviso` deben contener `avisame_disponible` (las de la 0039).
  Como la 0051 (`0051_buscador_panel.sql:57-88`), la guarda revisa contenido y no huellas, para que la 0053 se pueda correr dos veces.
- **Secciones:**
  - §1 tablas, índices, disparador y RLS;
  - §2 depósito y su política;
  - §3 internas;
  - §4 de la clienta;
  - §5 del personal;
  - §6 `fotos_mensajes_por_borrar`;
  - §7 `_premisa_aviso` y `_render_aviso`;
  - §8 `mantenimiento_diario`;
  - §9 `tareas_hoy`;
  - permisos, `notify pgrst, 'reload schema'` y `commit`.

**Runbook §0053** en `docs/runbooks/antes-de-encender.md`, después de §0052 y antes de «Etapa B · lo que falta para encender», con las partes de §0052: Qué hace, Previas, Aplicar, Verificación, Reversa, Ensayo en local y Textos nuevos para el abogado.
- **Qué hace:** tablas, depósito, funciones (16 nuevas que se llaman desde fuera, 4 internas contando la del disparador, y 4 redefinidas), los dos órdenes y que no hay datos que migrar.
- **Previas (solo lectura):**
  - **a) La cadena.** `version_esquema()` = 36 y la 0052 está.
  - **b) Huellas de las cuatro.** El md5 de `prosrc` de cada una es igual al de 7.3.
  - **c) Nada del chat existe todavía.** Sin las tres tablas y sin el depósito `mensajes`.
  - **d) La tarea de avisos.** `select jobname, schedule, active from cron.job where jobname = 'avisos-saskesita'` → `avisos-saskesita | */5 * * * * | t`. Si no está, la 0053 se puede aplicar igual, pero hay que programarla (`supabase/snippets/0036_programar_avisos.sql`) antes de la Etapa B; sin ella, los correos de 15 minutos esperan al cron diario de Vercel.
  - **e) Nada se encendió.** La consulta de §0051, que da `36|f`.
- **Verificación (solo lectura):**
  - **1. Tablas y depósito.** Existen las tres tablas con RLS; el depósito `mensajes` es privado, de 5242880 y con sus tres tipos; existe la política `mensajes_select_personal`.
  - **2. Las funciones nuevas.** Las 16 y las 4 internas existen (`to_regprocedure`).
  - **3. Permisos de las funciones.** Con `has_function_privilege`: las de la clienta y `fotos_mensajes_por_borrar`, solo service role; las del personal, solo `authenticated`; las internas, nadie.
  - **4. Huella por función.** Las md5 de las 4 redefinidas y de las 20 nuevas son las del runbook, que se fijan al construir con la base local.
  - **5. Nada se encendió.** `36|f`.
- **Reversa** `supabase/reversa/reversa-0053.sql`:
  - devuelve las cuatro funciones a su cuerpo anterior y comprueba que sus md5 vuelven a los de 7.3;
  - descarta los avisos pendientes de los dos tipos (`ultimo_error = 'reversa_0053'`);
  - borra las funciones nuevas;
  - las tablas, la política y el depósito se quedan si tienen algo, con un aviso `NOTICE`, como el depósito `devoluciones` en la reversa de la 0048 (`reversa-0048.sql:2725-2731`); si están vacíos, se borran.
  La sección cierra con **i) Lo nuevo ya no está** y **ii) Las huellas volvieron**.
- **Pruebas del runbook:**
  - `tests/integracion/runbook-0053.test.ts`: corre las previas y la verificación del runbook contra la base local y compara marcas y huellas, como `runbook-0051.test.ts`.
  - `reversa-0053.test.ts`: ida, vuelta y otra vez ida.
  - `guarda-0053.test.ts`: sin la 0052 y con otra `tareas_hoy`.
  - `tests/helpers/reversas.ts` pone la 0053 primero en la cadena de reversas.
- **Script `.superpowers/scripts/aplicar-0053.sh`** (fuera de git; lo corre el usuario). Igual que `aplicar-0051.sh`:
  - `ID="0053"`, `ANTERIOR="0052"`, `SIGUIENTE=""`, `RAMA_CADENA="feat/chat"` y `PUBLICADA_CADENA="chat-publicada"`;
  - marcas `0053-respaldo`, `0053-previas`, `0053-aplicada` y `0053-verificada`, con `lib-cadena.sh`;
  - `cadena/lecturas.mjs` suma las entradas de la 0053 en `MANIFIESTO` y `HUELLA`, y `cadena/fijar.mjs` en `RAMA_DE`;
  - la carpeta `prod/0053/`.
- **Ensayo:** `.superpowers/scripts/pruebas/probar-aplicar-0053.sh` corre el script completo sobre una copia local (`pruebas/base-como-produccion.sql`): aplica, verifica, revierte y vuelve a aplicar. Va antes de que el usuario toque producción.
- **Sin secretos ni variables nuevas:** el borrado usa `CRON_SECRET` y la llave de service role que ya están en Vercel.
- **«Etapa B · lo que falta para encender»** suma cuatro renglones:
  - el Aviso publicado con «mensajes con la tienda» y el aviso simplificado `mensajes` revisado;
  - la pregunta abierta 1 resuelta;
  - `avisos-saskesita` activa;
  - un recorrido de humo del chat en producción con una cuenta de prueba de la dueña.
- Claude nunca se conecta a producción.

## 17. Para el abogado
Las referencias son del documento legal `docs/legal/2026-12-16-textos-legales-para-abogado.md` (rama `docs/plano-reorganizacion`, aa5d8a0). Todo esto se publica antes de encender.

**Aviso de privacidad, texto propuesto:**
- **«2. Qué datos usamos»**, después de «Para el boletín» (`:686`), un renglón nuevo:
  > - **Para los mensajes con la tienda:** lo que nos escribes y las fotos que nos mandas en «Mi cuenta → Mensajes» o en «Mi pedido», la fecha y hora de cada mensaje, el pedido del que hablas y si ya leímos tus mensajes o tú los nuestros. Los lee el personal de la tienda que atiende pedidos. No nos mandes por ahí contraseñas ni datos de tarjetas.
- **«3. Para qué»**, el renglón de `:705` pasa a decir:
  > - Atender tus dudas, aclaraciones y reclamaciones por los mensajes de «Mi cuenta» o «Mi pedido», por correo o por WhatsApp, y avisarte por correo cuando te contestemos (ese correo no trae el mensaje).
- **«4. Encargados»**, Supabase (`:729`):
  > base de datos, cuentas y archivos privados (comprobantes y fotos de los mensajes).
- **«5. Cuánto tiempo»**, después de «Registro de los correos que te mandamos» (`:748`):
  > - **Mensajes con la tienda y sus fotos:** se borran solos 12 meses después del último mensaje de la conversación. Si borras tu cuenta, se borran con ella. [SOLO SI SE ACTIVAN LAS COPIAS DE SEGURIDAD CON DATOS: Las copias de seguridad los guardan hasta 90 días más.]
- **Aviso simplificado junto a la caja:** `src/components/legal/AvisoSimplificado.tsx:9-16` suma `mensajes`:
  > Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y se borran 12 meses después del último mensaje, como explica nuestro

**Términos y políticas que nombran WhatsApp como canal después de comprar** (preguntas: ¿se dice «por mensaje en «Mi pedido» o «Mi cuenta», por WhatsApp o por correo»? ¿un mensaje del chat a tiempo cuenta como «nos escribiste a tiempo»?):
- **T&C:** 4.1 (`:108`), 4.5 (`:116`), 5.3 (`:139`, se queda: la entrega se coordina por WhatsApp), 5.4 (`:141`), 6.14 (`:195`), 6.15 (`:197`), 8.2 (`:215`), 8.4 (`:222`, `:224`), 9.4 (`:245`), 10.1 (`:249`), 10.3 (`:253`), 12.2 (`:283`), 12.3 (`:285`), 12.4 (`:287`), 13.2 (`:295`), 14.2 (`:305`), 14.4 (`:309`) y 15.1 (`:317`).
- **Propuesta para 14.4:**
  > Un mensaje por WhatsApp o por los mensajes de la tienda web no arranca ningún plazo: los plazos siempre cuentan desde nuestro correo (cláusula 14.2).
- **Política de cancelaciones y devoluciones:** 1.2 (`:350`), 1.4 (`:354`), 3.3 (`:384`), 4.2 (`:390`), 6.1 (`:406`), 6.3 (`:410`) y el contacto (`:434`).
- **Ficha de preventa:** 3.2 (`:472`) y 3.6 (`:503`).
- **Checkout:** 4.1 (`:528`, `:530`).
- **En el código**, estos textos viven en:
  - `src/lib/legales/ayuda-fase3.ts:34, 42, 50, 54, 58, 66`;
  - `src/lib/legales/politica-fase3.ts:61, 63, 76, 79, 87, 89, 102`;
  - `src/lib/legales/textos-checkout.ts:58`;
  - `src/app/(tienda)/ayuda/page.tsx:61, 165`;
  - `src/app/(tienda)/legal/devoluciones/page.tsx:87-88, 150-159`.
  Este diseño no los cambia: cambian cuando el abogado dé su versión.
- **Correos de después de la compra que nombran WhatsApp:** `src/lib/avisos/plantillas/componer.ts:314, 376`, `plantillas/dinero.ts:102, 216, 273, 360`, `plantillas/pago.ts:56, 104, 218, 227, 233, 289, 292, 301, 330, 360`, `plantillas/seguridad.ts:33` y `src/lib/correo/plantillas.ts:105`. Se quedan como están (pregunta abierta 10).

**Otras preguntas:**
- ¿Bastan 12 meses si una conversación sirve de prueba en una reclamación?
- ¿Las fotos del chat necesitan una casilla de consentimiento, como se pregunta para los comprobantes (pregunta 35 del documento legal)?

## 18. Fuera del alcance
- Reseñas.
- Chat para visitantes que no han comprado (siguen por WhatsApp).
- Realtime, avisos al instante y notificaciones push del navegador o del celular.
- Respuestas guardadas o plantillas.
- Editar o borrar mensajes (nadie, tampoco el personal).
- Mensajes de voz, videos o PDF.
- Unir la conversación de invitada a la cuenta.
- Asignar conversaciones a una persona del personal.
- Mostrarle a la clienta «visto» o «escribiendo…».
- `chat` como medio de constancia en cancelaciones y devoluciones (pregunta abierta 1).
- Cambiar los correos de después de la compra que nombran WhatsApp.

## 19. Riesgos y preguntas abiertas
1. **Constancias de cancelación y devolución por chat.**
   - **Qué pasa:** las funciones de dinero solo aceptan `correo` o `whatsapp` como medio:
     - `cancelar_pedido_panel` (`0049_preventas_avisame.sql:3014`, revisión en `:3177`);
     - `cancelar_solo_preventa_panel` (`0049:3913`, `:3939`);
     - `cancelar_por_clienta_panel` (`0049:4074`, `:4089`);
     - `enviar_existencia_mixto` (`0049:4136`, `:4149`);
     - `registrar_devolucion_panel` (`0048_postventa_dinero.sql:1578`, `:1595`).
     Por eso `CancelarCompra` se queda con WhatsApp y correo, una excepción a la decisión 6.
   - **Propuesta:** una 0054 que sume el medio `chat` (con el `mensaje_id` como constancia) antes de la Etapa B. ¿Se hace?
2. **Mensajes solo con fotos.** La decisión 4 pide texto de al menos 1 carácter, así que una foto sola necesita una palabra. ¿Se permite mandar solo fotos?
3. **La conversación de una cuenta no tiene fin.** Una clienta que escribe seguido nunca llega a 12 meses sin mensajes: su historial crece y el tope de 50 fotos se le acaba para siempre.
   - **Propuesta:** borrar mensajes y fotos de más de 12 meses también en conversaciones activas, y contar el tope sobre las fotos vivas.
   - Hoy el diseño sigue la decisión al pie de la letra.
4. **Correo de la tienda.** Va a «Correos de la tienda» (`avisos.correos_tienda`), como los demás avisos a la tienda. Si la decisión 8 quería el correo de contacto público (`contacto.email`, el de `/contacto`), es cambiar una línea del render.
5. **«Mensajes» en el celular** queda en «Más», porque la barra está llena. ¿Se cambia por otro botón?
6. **La auxiliar ve el nombre, el correo y el teléfono de la clienta** en la conversación, aunque la RLS no le deja leer `clientes`. Sin esos datos no puede atender. ¿Está bien?
7. **Cuentas sin pedidos** pueden escribir, porque tienen cuenta. ¿O solo si ya compraron?
8. **Semáforo de «Hoy»:** ámbar a las 24 h y rojo a las 48 h, como los comprobantes. Para un chat quizá conviene menos.
9. **Invitada en la bandeja:** sale «Ana · invitada», con el nombre de quien recibe el pedido, o solo «Invitada» si no hay nombre.
10. **Los correos de después de la compra** siguen nombrando WhatsApp (sección 17).
11. **Un comprobante mandado por el chat** no cuenta como pago. La caja lo advierte; si pasa, la tienda le pide subirlo en «Subir comprobante», o lo adjunta ella con lo que ya existe, para que se guarde como comprobante.
12. **Ventana fija:** caben hasta 40 mensajes en el borde de dos ventanas (sección 10).
13. **Espacio:** el plan gratis tiene 1 GB de almacenamiento. Las fotos reducidas pesan del orden de 0.5 MB y la cuota tope de las clientas es de 150 MB al día. Con abuso sostenido, el almacenamiento se llenaría en una semana; la cuota diaria frena, pero no evita, ese riesgo.
14. **Carga de la actualización:** cada página abierta hace 6 llamadas por minuto mientras se ve. Con pocas clientas a la vez no pesa; la simulación lo mide.
15. **Si el cron de Vercel falla** (por ejemplo, sin `CRON_SECRET`), las filas se borran y los archivos se quedan. Nadie puede verlos, porque ninguna función los firma, y el fallo llega a Sentry.
16. **Después de restaurar una base vieja,** las fotos subidas después de esa copia quedan sin fila y se borran a las 24 h. Eran de mensajes que la restauración ya perdió.
