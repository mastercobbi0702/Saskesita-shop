# Diseño: chat entre clientas y la tienda

**Fecha:** 2026-12-24, enmendado el 2026-12-28 y el 2026-12-29 · **Rama:** `feat/chat`, sobre `main` 693728a (trae el PR #126, con la 0051 y la 0052, y los #127 y #128); su cabeza al empezar la construcción es `e3e6852` («docs(chat): planes de las siete partes, escritos y revisados») o un commit de `docs(chat)` encima
**Estado de partida:** producción en la migración 0052, tienda apagada y sin clientas. La 0051 (buscador) y la 0052 (corregir datos de entrega) ya están aplicadas y verificadas. Este diseño agrega la **0053** (el chat) y la **0054** (el mensaje como constancia, sección 17).
**Aprobado por el usuario:** las 14 decisiones de la sección 2 el 2026-12-24 y las 5 de la sección 2b el 2026-12-28.
**Confirmado por el usuario el 2026-12-28 («sí a todo»):** las excepciones de la decisión 15 (2b), «Saskesita te escribió» cuando la tienda escribe primero (sección 9), nunca registrar una CLABE ni la elección de una compensación por mensaje (17.3, sección 19), y dos arreglos aparte, después de este PR y antes de encender (sección 19). El contrato del plan (`docs/superpowers/plans/2026-12-28-chat-00-contrato.md`, secciones 7 a 9) precisa este diseño en 41 decisiones de construcción y 5 problemas resueltos; donde lo precisa, manda el contrato.

Las rutas de código son relativas a `saskesita/`. Las de `docs/`, `scripts/` y `.github/` son de la raíz del repositorio; `.superpowers/` está fuera de git. Las líneas citadas se revisaron en `feat/chat` sobre `main` 3b8d062 y no cambiaron al rebasar sobre 693728a: los dos archivos que tocan #127 y #128 no los cita nadie. El documento legal (`docs/legal/2026-12-16-textos-legales-para-abogado.md`) no está en esta rama: sus líneas son de `docs/plano-reorganizacion` (aa5d8a0). Los ejemplos («Ana», «Luz», «SK-01023») son inventados.

---

## 1. Contexto y objetivo

Hoy, después de comprar, la clienta solo habla con la tienda por WhatsApp o por correo. «Mi pedido» la manda a WhatsApp en varios lugares (`src/components/pedido/LoQueSigue.tsx:47`, `:191`, `:246`, `:304`, `:416`; `src/components/pedido/CancelarCompra.tsx:183`), y la dueña tiene que averiguar a mano quién le escribe y de qué pedido habla.

El chat lleva esa conversación a la tienda web. La clienta escribe desde «Mi cuenta» o desde «Mi pedido», con fotos. La dueña o la auxiliar contestan desde el panel, con los datos y los pedidos de la clienta a un lado.

Objetivos:
- Que cada mensaje llegue con su clienta y, si aplica, con su número de pedido.
- Que nada se pierda: correo si un mensaje lleva 15 minutos sin leer, contador en el menú y tarjeta en «Hoy».
- Que un mensaje sirva de constancia cuando la clienta pide cancelar o devolver (sección 17).
- Que la seguridad la imponga la base, como en el resto de «Mi pedido».
- Sin servicios nuevos, sin secretos nuevos y sin tareas programadas nuevas.

## 2. Decisiones del usuario (2026-12-24)

Se quedan como se aprobaron. Las marcadas «(cambia con la N)» las ajusta una decisión de la sección 2b; el resto del documento ya sigue la versión nueva.

1. **Quién escribe.** Las clientas con cuenta y quien compró sin cuenta (invitada). Las visitantes que no han comprado no tienen chat: siguen por WhatsApp. No hay reseñas.
2. **Con cuenta.** Página nueva «Mi cuenta → Mensajes», con **una** conversación por clienta. Si escribe desde un pedido («Escríbenos sobre este pedido»), el mensaje queda marcado con ese número.
3. **Sin cuenta.** En «Mi pedido» (`/p/<token>`), una sección «Mensajes con la tienda», con una conversación por pedido y el mismo acceso seguro que la subida de comprobante. Si pierde el enlace, lo recupera como hoy. Si después crea una cuenta con el mismo correo, esos pedidos no pasan a la cuenta ni su conversación: la sigue viendo con su enlace.
4. **Contenido.** Texto de 1 a 2,000 caracteres y hasta 3 fotos por mensaje (cámara o carrete, incluido iPhone), reducidas como los comprobantes (2000 px), en un depósito **privado** nuevo. Se reutilizan la subida y la revisión de bytes de los comprobantes. El personal también manda fotos. Máximo 50 fotos por conversación. **(cambia con la 16 y la 17)**
5. **Firma.** La clienta ve las respuestas del personal firmadas «Saskesita»; en el panel se ve quién contestó.
6. **WhatsApp antes de comprar, chat después.** En «Mi pedido» y «Mi cuenta» el botón de WhatsApp se cambia por el chat. WhatsApp se queda en producto, contacto, ayuda y la página para recuperar el enlace. La lista exacta, con archivo y línea, sale de `git grep -nE "whatsapp|wa\.me" -- saskesita/src` (sección 13). **(cambia con la 15 y la 18)**
7. **Panel.** Administradora y auxiliar (almacén no).
   - Menú «Mensajes (N)»: N = conversaciones con mensajes de la clienta sin leer por el personal.
   - Bandeja: primero las sin contestar (la que más espera primero) y luego las demás por último mensaje. Cada renglón lleva nombre o «invitada», número de pedido, principio del último mensaje y cuánto lleva esperando. Filtros Sin contestar · Todas · Resueltas. Búsqueda por nombre, correo o número.
   - Conversación: mensajes con fotos (se agrandan al tocarlas). Al lado, los datos de la clienta (nombre, correo, teléfono), sus pedidos y el enlace a su ficha (`/panel/clientes/[id]`). Caja para contestar (texto y fotos). «Marcar como resuelta», que se reabre sola si ella escribe.
   - Al abrir la conversación queda leída: baja N y ya no sale el correo a la tienda.
   - La tienda puede escribir primero («Escribirle a la clienta», desde el pedido o la ficha).
   - En el detalle del pedido, un recuadro «Mensajes de este pedido».
   - En «Hoy», la tarjeta «Mensajes sin contestar: N · el más viejo lleva X h», con «Ver», que abre la bandeja filtrada.
   - Nadie edita ni borra mensajes. Sin respuestas guardadas.
8. **Avisos por correo** con la bandeja de avisos que ya existe. Regla de los 15 minutos: un mensaje sin leer por más de 15 minutos manda **un** correo, y no sale otro de esa conversación hasta que la persona la lea. A la tienda: «Tienes un mensaje nuevo de Ana (pedido SK-01023)», con enlace al panel, a su correo de contacto de la configuración. A la clienta: «Saskesita te contestó», con enlace a «Mi cuenta» o a «Mi pedido». Los correos **no** llevan el texto ni las fotos. **(cambia con la 19)**
9. **Límites.** La clienta, máximo 20 mensajes cada 10 minutos («Espera unos minutos antes de mandar otro mensaje.»). Se reutiliza el freno de «Avísame», el boletín y «Mi pedido».
10. **Seguridad.** Todo lo impone la base (RLS y funciones). Fotos con enlaces firmados que caducan. Mensajes como texto simple, sin HTML, con los enlaces **no** clicables.
11. **Privacidad.** Finalidad nueva en el Aviso de privacidad, con texto propuesto para el abogado. Las clientas no usan el chat hasta encender (Etapa B). Conservación propuesta: mensajes y fotos se borran solos 12 meses después del último mensaje; lo hace `mantenimiento_diario` (su última versión). Mientras existan, entran al respaldo diario. **(cambia con la 17)**
12. **Enfoque.** Chat propio, con tablas en la misma base. La página abierta se actualiza cada ~10 s (sin Realtime, sin widgets de terceros).
13. **Pruebas.** Unitarias, de contrato, RLS, integración, E2E por rol y en el celular (incluida una foto del carrete del tamaño de las de iPhone), axe en cada pantalla nueva, flujo nuevo «Chat» en la matriz R15. La futura simulación de 10,000 operaciones incluye mensajes. Los correos van a Mailpit, nunca reales.
14. **Producción.** PR aparte, después de fusionar el de funciones (0051/0052). Migración 0053 con guarda, previas de solo lectura, huellas md5 y reversa probada; runbook §0053; script `aplicar-0053.sh` que corre el usuario; ensayo local. Sin secretos ni variables nuevas en Vercel. El respaldo diario suma el depósito nuevo. **(cambia con la 15)**

## 2b. Decisiones del 2026-12-28

15. **Cancelar o devolver por chat.** Lo que aprobó el usuario: «Hoy, cuando la dueña registra que una clienta pidió cancelar o devolver, el sistema solo acepta «correo» o «WhatsApp» como medio. Se agrega «chat» como medio en el mismo PR del chat, en una migración aparte (la 0054), para que el cambio en las funciones de dinero quede aislado. Así WhatsApp sale por completo de «Mi pedido», incluido CancelarCompra.»
    - **Cómo lo aplica este diseño** (sección 17): el mensaje sirve para cuatro cosas que pide la clienta (cancelar su compra, cancelar solo su preventa, que le manden lo de existencia y una devolución). La dueña lo registra eligiendo ese mensaje y la base toma de él la fecha.
    - **Excepciones, confirmadas por el usuario el 2026-12-28.** Con la tienda encendida, en la página de «Mi pedido» siguen nombrando WhatsApp estas cosas. Ninguna es un botón para escribir sobre el pedido:
      - el aviso de contra entrega, «Te escribimos por WhatsApp para acordar la entrega.» (`LoQueSigue.tsx:330-331`): la T&C 5.3 dice que la entrega se coordina por WhatsApp;
      - el pie de la tienda, con su enlace `wa.me` (`src/components/tienda/Footer.tsx:198-203`). Lo pone el layout de `(tienda)` en todas sus páginas (`src/app/(tienda)/layout.tsx:21`), también en `/pedido/*` y `/cuenta/*`. Es el contacto de todo el sitio, como en producto y contacto (decisión 6);
      - el ticket imprimible (`VistaMiPedido.tsx:235-237`), que dice «· WhatsApp {número}» (`src/components/tienda/TicketCompra.tsx:164`). Es la constancia impresa de la compra;
      - el error de Mercado Pago (`boton-pagar-mp.tsx:29`), que solo sale con pagos de Mercado Pago (fase 2).
16. **Mensaje con solo una foto.** Se puede mandar solo la foto, sin texto (por ejemplo, la de la pieza dañada). Un mensaje sin fotos sigue necesitando texto.
17. **Borrado.** Cada mensaje y sus fotos se borran 12 meses después de mandado, aunque la conversación siga activa. El tope de 50 fotos por conversación cuenta las fotos vivas.
18. **Correos de después de la compra.** Los que todavía dicen «escríbenos por WhatsApp» llevan al chat. Esos textos van al abogado con lo demás (13.3 y sección 18).
19. **Aviso a la tienda.** El correo «Tienes un mensaje nuevo» llega a «Correos de la tienda» (`avisos.correos_tienda`); si está vacío, a las administradoras activas. No va al correo público de contacto.

**Aceptados sin cambio** (los traía el diseño): «Mensajes» va dentro de «Más» en la barra del celular del panel; el semáforo de «Hoy» es ámbar a las 24 h y rojo a las 48 h; la invitada sale como «Ana · invitada»; las cuentas sin pedidos pueden escribir; la auxiliar ve nombre, correo y teléfono en la conversación; la cuota global es de 200 fotos y 150 MB al día.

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
| Widget de terceros (Crisp, Tawk.to, Intercom…) | Los mensajes y las fotos se irían a otra empresa (encargado nuevo en el Aviso), con su script en la CSP (`script-src`, `src/proxy.ts:85`; la CSP completa está en `:83-97`). No sabe de pedidos ni del acceso por enlace, y cuesta. |
| WhatsApp Business API | Costo por conversación, aprobación de Meta y número propio. Tampoco sabe de pedidos. WhatsApp sigue para antes de comprar. |
| Contestar el correo del aviso | Leer correos entrantes pide un buzón con webhook y es fácil de suplantar. Además el correo tendría que llevar el texto, y la decisión 8 lo prohíbe. |
| Borrar las fotos con SQL | `storage.protect_delete()` lo impide y, aunque se forzara, el archivo seguiría en el almacenamiento (sección 12). |
| Tarea nueva de pg_cron para la regla de 15 min | No hace falta: el aviso se encola con `enviar_desde` = ahora + 15 min y lo toma la tarea `avisos-saskesita` de cada 5 min (sección 9). |

## 4. Lo que ve la clienta

### 4.1 Con cuenta: «Mi cuenta → Mensajes»
- `ITEMS` de la navegación de la cuenta (`src/app/(tienda)/cuenta/_componentes/nav-lateral.tsx:8-13`) suma «Mensajes» → `/cuenta/mensajes`, solo con la tienda encendida. Hoy `NavLateral` no recibe props e `ITEMS` es una constante: el layout de la cuenta (`src/app/(tienda)/cuenta/layout.tsx:63`) le pasa `conMensajes`.
- Página nueva `src/app/(tienda)/cuenta/mensajes/page.tsx`. La protege el layout de la cuenta: sin sesión, manda a `/login` (`src/app/(tienda)/cuenta/layout.tsx:19-20`). Pinta:
  - el título «Mensajes con Saskesita» y la línea «Contestamos {horario}», con el horario de atención de la configuración;
  - la conversación (4.3). Sin mensajes: «Todavía no hay mensajes. ¿En qué te ayudamos?»;
  - la caja para escribir.
- **Desde un pedido.** En `/cuenta/pedidos/[numero]` (`src/app/(tienda)/cuenta/pedidos/[numero]/page.tsx:23-27`) aparece el botón «Escríbenos sobre este pedido», que lleva a `/cuenta/mensajes?pedido=SK-01023`. Lo pinta `VistaMiPedido` con `contexto="cuenta"` (`page.tsx:37`), en lugar de la sección de 4.2, y solo con la tienda encendida.
  - La caja muestra «Sobre el pedido SK-01023 · Quitar».
  - El mensaje queda marcado con ese pedido. En la conversación lleva la etiqueta «Sobre el pedido SK-01023», que enlaza al pedido.
  - La página revisa el número con `leerMiPedido(numero, { soloSesion: true })`, como `/cuenta/pedidos/[numero]`. Si no es de su cuenta, no pinta la etiqueta; si alguien la forzara, la base respondería `CHAT_PEDIDO_AJENO`.
- Puede escribir aunque no tenga pedidos, porque tiene cuenta (aceptado el 2026-12-28).
- No puede marcar aquí sus pedidos de invitada (hechos sin sesión, aunque sea con el mismo correo): no son de su cuenta. La base no los une («No se juntan en la base», `0051_buscador_panel.sql:19`). La conversación de esos pedidos sigue en su enlace.

### 4.2 Sin cuenta: «Mensajes con la tienda» en «Mi pedido»
- Llega a `/pedido/[numero]` por `/p/<token>` (`src/app/p/[token]/route.ts:33-38`). `VistaMiPedido` suma la sección `id="mensajes"` «Mensajes con la tienda» justo después de «Lo que sigue» (`src/components/pedido/VistaMiPedido.tsx:123-131`).
- **Solo en el enlace.** La sección y el aviso de arriba salen solo con `contexto="enlace"` (`VistaMiPedido.tsx:42`), el de `/pedido/[numero]` (`src/app/(tienda)/pedido/[numero]/page.tsx:21`). `VistaMiPedido` también pinta `/cuenta/pedidos/[numero]`, con `contexto="cuenta"`: ahí sale en su lugar el botón «Escríbenos sobre este pedido» (4.1).
- **Acceso:** el mismo de la subida de comprobante. La cookie `sk_token` vive solo en la ruta del pedido (`src/lib/acceso/cookie.ts:37-56`). Las Server Actions se mandan desde esa página y la reciben, y la base revisa el token con `_acceso_pedido`.
- El chat no depende del estado del pedido: `_acceso_pedido` solo pide que no esté eliminado (`0036_pedido_confiable.sql:1067-1117`). Una invitada con un pedido cancelado o vencido puede escribir; varios correos la mandan ahí (13.3).
- Si la tienda le contestó y no lo ha leído, arriba de la página aparece «Saskesita te contestó · Leer», que baja a `#mensajes`. Si la tienda escribió primero y ella nunca ha escrito, el texto lo decide el usuario (sección 9, «Cuando la tienda escribe primero»).
- **Enlace vencido:** `/p/<token>` la manda a `/pedido/recuperar?motivo=vencido` (`route.ts:42`) y recupera su enlace como hoy. Con el enlace nuevo ve la misma conversación, porque va con el pedido y no con el enlace.
- **Pedido de una cuenta abierto con su enlace:** la sección dice «Este pedido es de una cuenta. Escríbenos desde Mi cuenta → Mensajes», con el enlace a `/cuenta/mensajes?pedido=SK-01023` (la base responde `CHAT_EN_TU_CUENTA`). Así una cuenta tiene una sola conversación (decisión 2).
- Si después crea una cuenta con el mismo correo, nada cambia: su pedido sigue siendo de invitada (`pedidos.cliente_id` vacío) y su conversación sigue en el enlace.

### 4.3 Lo común a las dos
- **Burbujas:**
  - Las suyas van a la derecha («Tú»). Las de la tienda, a la izquierda, firmadas «Saskesita», nunca con el nombre de quien contestó.
  - Llevan fecha y hora del Centro.
  - El texto es simple, con sus saltos de línea (`whitespace-pre-wrap`). Una dirección web se ve como texto, sin enlace (decisión 10).
  - Un mensaje con solo fotos no pinta párrafo (uno vacío dejaría un renglón en blanco): pinta las miniaturas y dice «1 foto» o «2 fotos» a los lectores de pantalla (`sr-only`).
- **Fotos:**
  - Van como miniaturas bajo el texto. Al tocarlas se abre `VisorFoto`, un diálogo accesible que se cierra con Esc o con «Cerrar».
  - Cada `<img>` apunta a una ruta propia que firma por 120 s (sección 8). El HTML nunca lleva una URL firmada.
- **Caja:**
  - Área de texto con la etiqueta «Tu mensaje» y el contador «0/2,000». Cuenta como la base: después de normalizar y por caracteres, no por unidades UTF-16 (`largoChat`, 7.4). Sin `maxLength`: con emojis cortaría antes que la base.
  - «Agregar fotos» (hasta 3, con vista previa y «Quitar») y «Enviar».
  - «Enviar» se habilita con texto de 1 a 2,000 caracteres o con al menos una foto lista (decisión 16). Se deshabilita mientras sube una foto, si una falló, si el texto pasa de 2,000 o mientras envía.
  - Bajo las fotos: «¿Es tu comprobante de pago? Súbelo en «Subir comprobante» de tu pedido. Solo si el sitio ya no te deja, mándanos aquí una captura y lo revisamos.».
  - Debajo: «No mandes aquí tu CLABE: tu cuenta para un reembolso va en «Mi pedido», con un código a tu correo.» (17.3).
  - Bajo la caja, el aviso simplificado nuevo (`AvisoSimplificado contexto="mensajes"`, sección 18).
  - Si el enlace trae `?escribir=comprobante` o `?escribir=cancelar`, la caja empieza con «Ya subí mi comprobante.» o «Quiero cancelar mi pedido SK-01023.» (`BORRADORES`, 7.4). La página nunca toma texto de la URL. Esos enlaces los arma `hrefConBorrador` (7.4): `/pedido/SK-01023?escribir=cancelar#mensajes` en el enlace y `/cuenta/mensajes?pedido=SK-01023&escribir=cancelar` en la cuenta.
- **Actualización:**
  - Cada 10 s con la pestaña a la vista; al volver a ella, de inmediato.
  - Los mensajes nuevos se anuncian a los lectores de pantalla (`role="log"`, `aria-live="polite"`).
- **Leído:** con la pestaña visible y la conversación en pantalla, la página marca como leído hasta el último mensaje que mostró.
- **Historial:** se cargan los últimos 50 mensajes; «Ver mensajes anteriores» trae 50 más. Cada mensaje se borra 12 meses después de mandado (decisión 17); la conversación sigue con los que quedan.
- **Errores:** salen bajo la caja, con el texto de `src/lib/errores/codigos.ts` (7.6). Si el envío falla, el texto y las fotos se quedan.

### 4.4 Con la tienda apagada
Mientras `pedido_confiable.activo` sea falso (hoy en producción), las clientas no tienen chat:
- «Mi pedido» y «Mi cuenta» quedan como hoy, con WhatsApp (`ctx.activo`, `VistaMiPedido.tsx:126`), salvo los textos que pierden el canal (13.2).
- «Mensajes» no sale en el menú de la cuenta.
- `/cuenta/mensajes` dice «Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.», con el enlace.
- Las funciones de la clienta responden `CHAT_NO_DISPONIBLE` (7.1); las del panel, como dice 7.2.

## 5. El panel

### 5.1 Quién lo ve
| Rol | Menú «Mensajes» | Bandeja y conversación | Nombre, correo y teléfono de la clienta | Enlace a la ficha | Tarjeta en «Hoy» |
|---|---|---|---|---|---|
| administradora | sí | sí | sí | sí | sí |
| auxiliar | sí | sí | sí, los da la función de la conversación (aceptado el 2026-12-28) | no: la ficha es solo de la administradora (`src/app/panel/clientes/[id]/page.tsx:33`) | sí |
| almacén | no | no: `requiereRol` la manda a `/panel` y las funciones responden `ROL_INSUFICIENTE` | no | no | no |

Permiso nuevo en `src/lib/auth/permisos.ts`: la unión `Seccion` (`:10-27`) suma `"mensajes"`, y `PERMISOS_POR_SECCION` (`:33-54`) suma `mensajes: ["administradora", "auxiliar"]`. La base repite la regla en cada función con `es_personal('{administradora,auxiliar}')`.

### 5.2 Menú y contador
- `ENLACES_PANEL` (`src/lib/panel/menu.ts:36-71`) suma «Mensajes» → `/panel/mensajes`, en el grupo «Ventas», después de «Comprobantes» y con `contador: "sinLeer"`.
- El tipo de `contador` (`:31`) acepta `"sinLeer"`. `LEYENDA` (`:86`) suma `sinLeer: "sin leer"`. `menuPara` (`:94-113`) recibe `sinLeer`.
- El layout del panel cuenta N para administradora y auxiliar como hoy cuenta «por transferir» (`src/app/panel/layout.tsx:29-36`, `:52-56`): `conversaciones` con `tienda_sin_leer_desde` no vacío, con la sesión y `head: true`. La RLS deja leer a esos dos roles.
- El menú sale aunque la tienda esté apagada; la bandeja queda vacía.
- **Celular:** la barra tiene hasta 5 botones (`src/app/panel/_componentes/barra-inferior.tsx:9`) y ya está llena (`menu.ts:80-84`). «Mensajes» va en «Más», con su contador (aceptado el 2026-12-28). Se actualizan `tests/unit/menu-panel.test.ts:16` (la lista de «Ventas» de la administradora) y `:38-42` (el «Más» de la auxiliar suma el grupo «Ventas» con «Mensajes»).

### 5.3 Bandeja: `/panel/mensajes`
Página nueva `src/app/panel/mensajes/page.tsx`, con `requiereRol(["administradora","auxiliar"])` (`src/lib/auth/roles.ts:64`).
- **Filtros:** pestañas con enlace: **Sin contestar** (`?filtro=sin_contestar`), **Todas** (por omisión) y **Resueltas** (`?filtro=resueltas`).
- **Orden:** primero las sin contestar, de la que más espera a la que menos (`esperando_desde` ascendente). Después, las demás por último mensaje, de la más reciente a la más vieja. «Resueltas» va por último mensaje.
- **Búsqueda** `?q=` («Buscar por nombre, correo o número de pedido»):
  - Normaliza en línea, como el buscador de la 0051: `lower`, `extensions.unaccent` y todo lo que no es letra o dígito a espacio (`0051_buscador_panel.sql:24-27`, `:119`). No llama a `normalizar_busqueda` por fila: con su `set search_path` no se puede poner en línea y cuesta unos 0.2 ms por llamada.
  - Usa la regla de número del buscador (`^(SK-?|#)?[0-9]+$`).
  - Un número encuentra la conversación de esa invitada o la de la cuenta dueña de ese pedido.
- **Renglón:**
  - Con cuenta, el nombre de la clienta. De invitada, el nombre de quien recibe el pedido con la marca «invitada» («Ana · invitada»), o solo «Invitada» si no hay nombre (aceptado el 2026-12-28).
  - El número de pedido: el de la invitada, o el del último mensaje marcado.
  - El principio del último mensaje: 80 caracteres, como texto. Si el último mensaje es solo de fotos, «Foto» o «3 fotos» en gris, con un ícono de imagen `aria-hidden`.
  - «espera hace 3 h» si está sin contestar; si no, la hora del último mensaje.
  - Va en negritas si tiene mensajes sin leer, y todo el renglón enlaza a la conversación.
- 25 por página, como `/panel/pedidos`. Solo salen conversaciones con al menos un mensaje.
- Vacía: «No hay mensajes sin contestar.» o «Todavía no hay mensajes.». En «Resueltas», «No hay conversaciones resueltas.»; con búsqueda, «Ninguna conversación coincide con tu búsqueda.». Si la lectura falla, «No se pudieron leer los mensajes. Recarga la página.». Son textos del panel, que solo ve el personal (los decidió P4).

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
  - texto de hasta 2,000 caracteres (puede ir vacío si lleva fotos) y hasta 3 fotos;
  - «Sobre el pedido», una lista con sus pedidos: por omisión el de `?pedido=`, y si no viene, ninguno;
  - «Enviar».
  - **Con la tienda apagada** la caja no sale. En su lugar dice «La tienda está apagada: por ahora no se pueden mandar mensajes.». Solo pasa si se apagó después de haber estado encendida. Lo lee de `obtenerConfigCheckout()` (`src/lib/datos/config-publica.ts:166`), como los botones de 5.5. Así el personal no ve `CHAT_NO_DISPONIBLE`, cuyo texto es para la clienta (7.6). «Marcar como resuelta» sí sale (7.2).
- **«Marcar como resuelta»** sale si está abierta. Una resuelta dice «Resuelta el 24/12 a las 10:15 por Luz» y se reabre sola cuando ella escribe.
- Se actualiza cada 10 s, igual que la de la clienta.
- **Al abrirla queda leída.** La marca una Server Action que corre cuando la página ya está a la vista, no el render del servidor. Así el `prefetch` de un enlace no la marca sin que nadie la abra.
- Sin editar, sin borrar y sin respuestas guardadas.

### 5.5 Desde el pedido y la ficha
- **Detalle del pedido** (`src/app/panel/pedidos/[id]/page.tsx`): junto a la sección «Cliente» (`:486-510`), el recuadro «Mensajes de este pedido».
  - Muestra los 5 mensajes más recientes marcados con ese pedido; si es de invitada, los de su conversación. Uno con solo fotos dice «Foto» o «2 fotos»; las fotos se ven al abrir la conversación.
  - Lleva «Abrir la conversación» y «Escribirle a la clienta».
  - Sin mensajes dice «Todavía no hay mensajes sobre este pedido.»; si la lectura falla, «No se pudieron leer los mensajes de este pedido.». Son textos del panel, que solo ve el personal (los decidió P4).
- **Ficha** (`src/app/panel/clientes/[id]/page.tsx`, junto a la sección de datos, `:50`): «Escribirle a la clienta».
- **«Escribirle a la clienta»** llama `abrir_conversacion_panel` y lleva a `/panel/mensajes/<id>?pedido=<pedido_id>`.
  - Si la conversación ya existe, la reutiliza; si no, la crea vacía (con `_chat_crear_conversacion`, 7.1).
  - El primer mensaje lo escribe la persona del personal (no hay plantillas). Le encola a la clienta el correo `te_contestamos` (sección 9); si ella nunca ha escrito en esa conversación, ver «Cuando la tienda escribe primero».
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
  texto           text not null                                                  -- '' = solo fotos (decisión 16)
                  check (char_length(texto) <= 2000
                         and texto !~ '[\x01-\x08\x0B-\x1F\x7F-\x9F]'
                         and texto !~ '^[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]|[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]$'),
  creado_en       timestamptz not null default now(),
  check (autor = 'tienda' or personal_id is null)
);
-- Índices: (conversacion_id, id); (pedido_id, id) donde pedido_id no es nulo; (creado_en), para el borrado
-- diario; (acceso_id) donde no es nulo, para el set null de la purga de accesos.

create table if not exists public.mensajes_fotos (
  id              uuid primary key default gen_random_uuid(),
  conversacion_id uuid not null references public.conversaciones(id) on delete cascade,
  mensaje_id      bigint references public.mensajes(id) on delete cascade,  -- nulo = pendiente, sin mandar
  ruta            text not null unique,
  sha256          text check (sha256 ~ '^[0-9a-f]{64}$'),                   -- nulo = autorizada, sin confirmar
  mime            text not null check (mime in ('image/jpeg','image/png','image/webp')),
  tamano_bytes    int not null check (tamano_bytes between 1 and 5242880),  -- autorizada: 5242880; confirmada: el real
  subida_por      text not null check (subida_por in ('clienta','tienda')),
  personal_id     uuid references public.usuarios_admin(id) on delete set null,
  subida_en       timestamptz not null default now(),                        -- cuando se autorizó
  check (ruta ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
         and split_part(ruta, '/', 1) = conversacion_id::text),
  check (mensaje_id is null or sha256 is not null)                           -- solo se manda una confirmada
);
-- Índices: (conversacion_id), (mensaje_id) donde no es nulo y (subida_en), para la cuota del día y la limpieza.
```
- **La foto nace al autorizarla.** `autorizar_foto_*` (7.1, 7.2) inserta la fila antes de la subida, con la ruta que escoge la base, `sha256` nulo y `tamano_bytes` = 5242880, el máximo del depósito. `registrar_foto_*` la confirma: pone el sha256 y el tamaño real. Así la cuota diaria y el tope de 50 cuentan también lo que se autorizó y nunca se confirmó (sección 10). Sin confirmar no se manda (el último CHECK) ni se ve.
- **El CHECK de `texto`.** `''` es un mensaje con solo fotos. Cualquier otro texto llega normalizado: sin caracteres de control y sin espacios en las orillas. Así no entra a la tabla ningún texto «en blanco» (espacios, saltos de línea o NBSP).
  - `btrim()` sin segundo argumento no basta: solo quita espacios.
  - La clase de las orillas es fija y va con los escapes de la regex de Postgres (`\u00A0`, `\u3000`…), sin caracteres invisibles en el archivo. No usa `[[:space:]]`: esa clase depende del locale y un CHECK así podría fallar al restaurar en otra base.
  - El CHECK no llama a `_chat_texto`: así la reversa puede borrar esa función aunque la tabla se quede con datos.
  - Lo probé en la base local, en solo lectura. Pasan `''`, `'hola'`, `E'hola\nmundo'`, `E'a\tb'` y una familia de emoji con ZWJ. Fallan `' hola'`, `E'hola\n'`, `E'a\rb'`, un NBSP o un U+3000 en una orilla y `E'a\u0085b'`.
  - «Vacío solo si lleva fotos» depende de otra tabla y no cabe en un CHECK: lo impone `_chat_registrar_mensaje` (7.1).
- **Mensajes que no cambian.** El disparador `mensajes_inmutables` (`before update`) lanza `MENSAJE_INMUTABLE` si cambia `id`, `texto`, `autor`, `conversacion_id` o `creado_en`.
  - Compara columna por columna, nunca `new is distinct from old`. El `on delete set null` de `personal_id`, `acceso_id` y `pedido_id` es un `UPDATE` sobre `mensajes` y sí dispara los `before update`. Si el disparador lo rechazara, fallaría la purga diaria de `pedido_accesos` (`0046_checkout_precios_saldo.sql:1040-1043`) y, como `mantenimiento_diario` es una sola transacción, ese día no se purgaría nada. Va a pasar en producción: el acceso de un mensaje mandado con enlace se purga a unos 210 días (30 de vigencia más 180), antes de los 12 meses.
  - Incluye `id`: `update … set id = default` lo cambiaría y rompería `*_leyo_hasta`.
  - Un `before update` no corre con `DELETE` ni con las cascadas de borrado: el borrado de los 12 meses pasa sin problema. No hay `before delete`: solo borran el mantenimiento y las cascadas.
- **Lo que no se guarda:** ni la IP ni el token. `acceso_id` apunta a la fila de `pedido_accesos` (`0036_pedido_confiable.sql:217-227`), que solo guarda la huella del token. Como es `set null`, la purga de accesos sigue igual, y el índice `(acceso_id)` evita leer toda la tabla `mensajes` por cada acceso purgado.
- **El texto se guarda normalizado** con `_chat_texto` (7.1):
  - `\r\n` pasa a `\n`;
  - se quitan los caracteres de control U+0000–U+001F y U+007F–U+009F, salvo `\t` y `\n` (también el `\r` suelto);
  - se recortan las orillas con la clase fija del CHECK;
  - puede quedar `''`, y entonces el mensaje necesita al menos una foto;
  - los 2,000 se miden después, en puntos de código (`char_length`).

### 6.2 Reglas de las rondas
| Pasa | Cambia en `conversaciones` |
|---|---|
| La clienta manda un mensaje (con texto, con fotos o con los dos) | `esperando_desde = coalesce(esperando_desde, now())`; `estado = 'abierta'`, sin `resuelta_en` ni `resuelta_por`; si `tienda_sin_leer_desde` era nulo, pasa a `now()` y se encola el aviso a la tienda (sección 9); su lado de lo leído sube hasta `p_visto_hasta` (si le queda algo de la tienda sin leer, el primero lleva su aviso, sección 9); `ultimo_mensaje_en = now()`, `ultimo_autor = 'clienta'`. |
| La tienda manda un mensaje | `esperando_desde = null`; `estado` no cambia; si `clienta_sin_leer_desde` era nulo, pasa a `now()` y se encola el aviso a la clienta; el lado de la tienda sube hasta `p_visto_hasta` (si le queda algo de la clienta sin leer, el primero lleva su aviso, sección 9); `ultimo_mensaje_en = now()`, `ultimo_autor = 'tienda'`. |
| Un lado lee hasta X | `<lado>_leyo_hasta = greatest(<lado>_leyo_hasta, least(X, último id))`; `<lado>_sin_leer_desde = _chat_sin_leer_desde(id, <autor del otro lado>, <lado>_leyo_hasta)`: el `creado_en` del primer mensaje del otro lado con id mayor, o nulo si no hay. Si la marca subió y no es nulo (una lectura a medias), se encola el aviso de ese primer mensaje (sección 9). |
| Marcar como resuelta | `estado = 'resuelta'`, `resuelta_en = now()`, `resuelta_por` = quien la marcó, `esperando_desde = null`. No toca lo leído. |
| El mantenimiento borra los mensajes de más de 12 meses (sección 12) | `ultimo_mensaje_en` y `ultimo_autor` toman el último mensaje que queda. `esperando_desde`, si no era nulo, pasa al `creado_en` del mensaje de la clienta más viejo que queda desde esa marca. Los dos `*_sin_leer_desde` se recalculan con `_chat_sin_leer_desde`; pueden quedar nulos, y la ronda se cierra sola. `*_leyo_hasta` no cambia. No se encola ni se descarta ningún aviso. |

- «Sin leer por la tienda» (menú) = `tienda_sin_leer_desde` no nulo.
- «Sin contestar» (bandeja y «Hoy») = `esperando_desde` no nulo. Una conversación así siempre está abierta, y `esperando_desde` es el `creado_en` de un mensaje de la clienta que existe (invariante C5, 15.3).
- Un mensaje con solo fotos cuenta como cualquier otro: abre ronda, marca «sin contestar», mueve `ultimo_*` y encola el aviso.
- `p_visto_hasta` es el último id que la página tenía a la vista al mandar. Si en ese instante llegó otro mensaje, no queda leído sin haberse visto.
- `*_leyo_hasta` puede guardar el id de un mensaje ya borrado: los id no se reutilizan (`generated always as identity`) y la marca solo se compara con `id >`, así que dice lo mismo de los que quedan.
- **Candados.** Toda función que cambia estas marcas bloquea primero la conversación (`select … for update`) en una sentencia aparte, y después hace lo demás. Es el patrón de `corregir_envio_pedido` (`0052_corregir_envio.sql:73-78`). Así dos mensajes simultáneos se registran uno tras otro, y el mantenimiento no se cruza con un envío (sección 12).

### 6.3 Permisos
- RLS encendida en las tres tablas.
- Una sola política por tabla, de lectura (`for select to authenticated using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])))`). Es la misma regla de `pedidos` en la 0045 (`0045_acceso_y_seguridad.sql:107-108`), con el `select` que la evalúa una vez por consulta y no por fila.
- `revoke all on … from anon, authenticated, service_role; grant select on … to authenticated;`. Nadie escribe directo, ni siquiera el service role por PostgREST. Todo pasa por las funciones `SECURITY DEFINER`, cuyo dueño es `postgres`. Así la base impone que nadie edite ni borre; solo el mantenimiento borra, a los 12 meses (sección 12).
- Cada política va con `drop policy if exists` antes de `create policy`, para que la 0053 se pueda correr dos veces.
- **Depósito `mensajes`:**
  - privado, de 5 MB y solo `image/jpeg`, `image/png` e `image/webp`, como `comprobantes` (`0014_funcionalidad_preventa.sql:55-61`) pero sin PDF. Se crea con `insert … on conflict (id) do update set public = false, file_size_limit = …, allowed_mime_types = …`, como `devoluciones` (`0048_postventa_dinero.sql:285-297`). Si algo dejó un `mensajes` público, la 0053 lo cierra;
  - política `mensajes_select_personal` en `storage.objects` (lectura para administradora y auxiliar), como `comprobantes_select_admin` (`0037_pedido_confiable_cierre.sql:44-47`);
  - sin políticas de insert, update ni delete: sube el servidor con URL firmada y borra el servidor con la API (sección 12).

## 7. Funciones y acciones

Todas las funciones de la 0053 y de la 0054 llevan el cuerpo entre `$$`, nunca `begin atomic`: la huella por función del runbook compara `md5(prosrc)`, que con `begin atomic` queda vacío (`0051_buscador_panel.sql:28-29`).

### 7.1 Funciones de la base para la clienta
Todas son `SECURITY DEFINER` con `set search_path = ''` y empiezan con `perform public._solo_servidor()` (`0036_pedido_confiable.sql:79`). Llevan `revoke all … from public, anon, authenticated` y `grant execute … to service_role`, como `autorizar_subida_comprobante` (`0036:4066-4067`). Los errores vuelven en `jsonb` (`{ok:false, error}`) y no con `raise`, para que el contador de `consumir_rate_limit` quede guardado, como en `autorizar_subida_comprobante` (`0036:4006-4067`).

**Parámetros comunes** `(p_numero text, p_token text, p_auth_uid uuid, …)`:
- `p_numero` nulo → conversación de la cuenta: la fila de `clientes` con `auth_user_id = p_auth_uid` (`0001_schema.sql:147-155`). Sin fila, `SIN_ACCESO`.
- `p_numero` con valor → `_acceso_pedido(p_numero, p_token, p_auth_uid)`. Sin acceso, `SIN_ACCESO`; si el pedido tiene `cliente_id`, `CHAT_EN_TU_CUENTA`.
- Con la tienda apagada, `CHAT_NO_DISPONIBLE`. Lo lee de `_config('pedido_confiable')->>'activo'`, como `_encolar_aviso` (`0036:1131-1132`).
- Ninguna revisa el estado del pedido (4.2).

| Firma | Regresa | Qué hace |
|---|---|---|
| `mensajes_clienta(p_numero text, p_token text, p_auth_uid uuid, p_desde_id bigint default null, p_antes_id bigint default null)` | `{ok, conversacion: {id, estado, sin_leer, fotos_usadas, clienta_escribio} \| null, mensajes: [{id, autor, firma, texto, creado_en, pedido_numero, fotos: [uuid]}], hay_anteriores}` | Hasta 50 mensajes: los posteriores a `p_desde_id` (actualización) o los anteriores a `p_antes_id` (historial). `firma` es «Saskesita» en los de la tienda. `texto` puede ser `''` (solo fotos). `fotos_usadas` = `_chat_fotos_vivas(id)`. Nunca regresa `personal_id` ni nombres del personal. No crea la conversación. |
| `enviar_mensaje_clienta(p_numero text, p_token text, p_auth_uid uuid, p_pedido_numero text, p_texto text, p_fotos uuid[], p_visto_hasta bigint)` | `{ok, mensaje_id}` | Resuelve el acceso con `_chat_conversacion_clienta(…, p_crear => coalesce(cardinality(p_fotos), 0) = 0)`: crea la conversación solo si el mensaje no trae fotos (con fotos ya la creó `autorizar_foto_clienta`; si no existe, `CHAT_FOTO_VENCIDA` y no crea una vacía). Revisa el pedido marcado (de su cuenta; la invitada solo puede marcar el suyo). Registra con `_chat_registrar_mensaje`, que revisa el texto, las fotos y el límite, y guarda `acceso_id` si entró por enlace. |
| `autorizar_foto_clienta(p_numero text, p_token text, p_auth_uid uuid, p_mime text, p_tamano int)` | `{ok, ruta}` | Crea la conversación si falta. Revisa el tipo, el tamaño declarado, el tope de 50 fotos vivas (con la conversación bloqueada) y la cuota diaria (sección 10). Deja la foto autorizada (6.1) y regresa su `ruta`, `<conversacion_id>/<uuid>.<ext>`: la escoge la base, no el servidor. De dos autorizaciones con 49 vivas, la segunda se rechaza aquí. |
| `registrar_foto_clienta(p_numero text, p_token text, p_auth_uid uuid, p_ruta text, p_sha256 text)` | `{ok, foto_id}` | Confirma la foto. Busca la autorizada con esa ruta: de su conversación, subida por ella, sin confirmar y de menos de 24 h; si no hay, `CHAT_FOTO_VENCIDA`. Revisa que exista en `storage.objects` con su tipo y tamaño, como `registrar_comprobante` (`0036:4154-4155`). Pone el sha256 y el tamaño real. Queda pendiente (`mensaje_id` nulo). El tope no se vuelve a revisar: la foto ya contaba desde que se autorizó. |
| `marcar_leida_clienta(p_numero text, p_token text, p_auth_uid uuid, p_hasta_id bigint)` | `{ok}` | Su lado de lo leído (6.2): bloquea primero y usa `_chat_sin_leer_desde`. |
| `foto_clienta(p_numero text, p_token text, p_auth_uid uuid, p_foto_id uuid)` | `{ok, ruta}` | Solo si la foto es de su conversación: enviada por cualquiera de los dos, o pendiente y confirmada, subida por ella. |

**Internas** (sin `grant`: `revoke all … from public, anon, authenticated, service_role`):
- `_chat_texto(text) returns text`: normaliza el texto (6.1). Es pura: `immutable`, sin `SECURITY DEFINER`, como `normalizar_busqueda` (`0038_descubrimiento_modelo.sql:38-50`), pero con cuerpo `$$`. Su gemela en el navegador es `normalizarTextoChat` (7.4), y `chat-texto-gemela.test.ts` compara las dos.
  ```sql
  create or replace function public._chat_texto(p_texto text) returns text
    language sql immutable parallel safe set search_path = ''
  as $$
    select regexp_replace(
             regexp_replace(replace(coalesce(p_texto, ''), E'\r\n', E'\n'),
                            '[\x01-\x08\x0B-\x1F\x7F-\x9F]', '', 'g'),
             '^[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]+$',
             '', 'g');
  $$;
  ```
  Es idempotente: aplicarla dos veces da lo mismo que una. La U+200D (ZWJ) se queda, porque arma las familias de emoji; la U+0085 y los demás C1 se quitan.
- `_mensajes_inmutables() returns trigger`: la del disparador `mensajes_inmutables` (6.1).
- `_chat_conversacion_clienta(p_numero text, p_token text, p_auth_uid uuid, p_crear boolean) returns jsonb`: resuelve el acceso, crea la conversación si hace falta (con `_chat_crear_conversacion`) y regresa `{ok, conversacion_id, cliente_id, pedido_id, acceso_id}` o el error (la forma del contrato, 5.3 n.º 4).
- `_chat_crear_conversacion(p_cliente_id uuid, p_pedido_id uuid) returns uuid`: la única que crea conversaciones; recibe uno de los dos. Hace `insert … on conflict (cliente_id) do nothing returning id` (u `on conflict (pedido_id)`) y, si no regresa fila, `select id` en otra sentencia. Es el patrón de `_encolar_aviso` (`0036_pedido_confiable.sql:1141-1145`).
  - Por qué: `cliente_id` y `pedido_id` son `unique` (6.1). Si dos crean a la vez (la clienta con dos pestañas, o su primer mensaje mientras la dueña pulsa «Escribirle a la clienta»), un `insert` simple daría el error 23505 y la clienta perdería su envío con un error genérico.
  - Con `on conflict`, el segundo `insert` espera al primero y no hace nada. En READ COMMITTED, su `select` ya ve la fila confirmada: los dos usan la misma conversación.
  - La usan `_chat_conversacion_clienta` (y con ella `enviar_mensaje_clienta` y `autorizar_foto_clienta`) y `abrir_conversacion_panel`.
- `_chat_registrar_mensaje(p_conversacion_id uuid, p_autor text, p_personal_id uuid, p_acceso_id uuid, p_pedido_id uuid, p_texto text, p_fotos uuid[], p_visto_hasta bigint) returns jsonb`. En este orden:
  1. bloquea la conversación (`for update`); si no existe, `CHAT_NO_EXISTE`;
  2. normaliza el texto con `_chat_texto`; más de 2,000 da `CHAT_TEXTO_LARGO`;
  3. más de 3 fotos da `CHAT_FOTOS_MAXIMO`;
  4. sin texto y sin fotos da `CHAT_MENSAJE_VACIO`;
  5. cada foto debe estar pendiente y confirmada (`sha256` no nulo), ser de esta conversación y de este lado (`subida_por = p_autor`) y tener menos de 24 h, el mismo límite de la limpieza. Se bloquean (`for update`). Todo o nada: si una no sirve, o viene repetida o nula, da `CHAT_FOTO_VENCIDA` y no inserta nada. Ignorar las malas haría creer a la clienta que mandó 3 fotos cuando llegó 1;
  6. de la clienta, `consumir_rate_limit('chat:' || p_conversacion_id, 20, 600)`; si no pasa, `CHAT_ESPERA` y el contador queda guardado;
  7. inserta el mensaje y pega las fotos; si no se pegaron todas, lanza `CHAT_FOTO_VENCIDA` (no pasa: están bloqueadas);
  8. aplica 6.2 y encola los avisos.

  Los errores van literales (`'error', 'CHAT_…'`): `tests/unit/errores-codigos-sql.test.ts:37` los lee así. No hay disparador diferido que revise «vacío solo con fotos»: solo esta función inserta en `mensajes` y la tabla está cerrada (6.3). Un `constraint trigger` diferido no correría en las pruebas que terminan en ROLLBACK (`tests/helpers/pedido-confiable.ts:37`), correría con el rol de PostgREST y fallaría después de que la función respondió `{ok:true}`. La defensa extra es la invariante C1 (15.3).
- `_chat_fotos_vivas(p_conversacion_id uuid) returns int`: las fotos de los mensajes que todavía existen (el mantenimiento las borra a los 12 meses, sección 12) más las pendientes de menos de 24 h, autorizadas o confirmadas, de los dos lados. No mira la edad del mensaje: el día que pasa entre los 12 meses y la corrida del mantenimiento, esas fotos todavía cuentan (caso 9 de `chat-conservacion.test.ts`, 15.1). La usan `autorizar_foto_*`, `mensajes_clienta` y `conversacion_panel`. El índice `(conversacion_id)` la cubre.
  ```sql
  select count(*)::int from public.mensajes_fotos f
   where f.conversacion_id = p_conversacion_id
     and (f.mensaje_id is not null or f.subida_en >= now() - interval '24 hours');
  ```
- `_chat_sin_leer_desde(p_conversacion_id uuid, p_autor text, p_leido_hasta bigint) returns timestamptz`: la regla de «Un lado lee hasta X» (6.2) en un solo lugar. La usan `_chat_registrar_mensaje`, `marcar_leida_*`, el mantenimiento y la invariante C4.
  ```sql
  select m.creado_en from public.mensajes m
   where m.conversacion_id = p_conversacion_id and m.autor = p_autor and m.id > p_leido_hasta
   order by m.id limit 1;
  ```

### 7.2 Funciones de la base para el personal
Todas son `SECURITY DEFINER` y empiezan con `if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'`, como `registrar_clienta_escribio` (`0047_pagos_comprobantes.sql:247-249`). Llevan `revoke all … from public, anon, authenticated, service_role` y `grant execute … to authenticated`, como `corregir_envio_pedido` (`0052_corregir_envio.sql:176-177`). Son `DEFINER` porque la auxiliar no puede leer `clientes` (`0045_acceso_y_seguridad.sql:95-103`) y aquí necesita el nombre, el correo y el teléfono.

| Firma | Regresa | Qué hace |
|---|---|---|
| `bandeja_mensajes_panel(p_filtro text default 'todas', p_q text default null, p_pagina int default 1)` | `{total, filas: [{id, nombre, invitada, pedido_numero, extracto, fotos, ultimo_autor, ultimo_mensaje_en, esperando_desde, sin_leer, estado}]}` | 25 por página, con el orden y la búsqueda de 5.3. `fotos` son las del último mensaje; `extracto` puede ser `''`. |
| `conversacion_panel(p_id uuid, p_desde_id bigint default null, p_antes_id bigint default null)` | `{conversacion: {…, fotos_usadas}, clienta: {nombre, email, telefono, cliente_id, invitada}, pedidos: [{id, numero, estado, creado_en}], mensajes: [{id, autor, personal_nombre, texto, creado_en, pedido_id, pedido_numero, fotos}], hay_anteriores}` | Lo que pinta 5.4. `texto` puede ser `''`. No marca leído. Si no existe, `CHAT_NO_EXISTE`. |
| `enviar_mensaje_panel(p_conversacion_id uuid, p_pedido_id uuid, p_texto text, p_fotos uuid[], p_visto_hasta bigint)` | `bigint` (id del mensaje) | El pedido marcado debe ser de esa clienta (o el de la invitada); si no, `CHAT_PEDIDO_AJENO`. Llama a `_chat_registrar_mensaje(…, 'tienda', <personal>, null, p_pedido_id, p_texto, p_fotos, p_visto_hasta)`; si regresa error, lo lanza con `raise`: `CHAT_MENSAJE_VACIO`, `CHAT_TEXTO_LARGO`, `CHAT_FOTOS_MAXIMO`, `CHAT_FOTO_VENCIDA` o `CHAT_NO_EXISTE`. |
| `abrir_conversacion_panel(p_cliente_id uuid, p_pedido_id uuid)` | `uuid` | Con un pedido de cuenta, la conversación de esa cuenta; con uno de invitada, la del pedido; con solo `p_cliente_id`, la de la cuenta. Si no existe, la crea con `_chat_crear_conversacion` (7.1). |
| `marcar_leida_panel(p_conversacion_id uuid, p_hasta_id bigint)` | `void` | El lado de la tienda de lo leído: bloquea primero y usa `_chat_sin_leer_desde`. |
| `resolver_conversacion_panel(p_conversacion_id uuid)` | `void` | 6.2. |
| `autorizar_foto_panel(p_conversacion_id uuid, p_mime text, p_tamano int)` | `text` (ruta) | El tipo, el tamaño y el tope de 50 fotos vivas, con la conversación bloqueada. Deja la foto autorizada (6.1) y regresa su ruta. Sin cuota diaria. |
| `registrar_foto_panel(p_conversacion_id uuid, p_ruta text, p_sha256 text)` | `uuid` | Como la de la clienta: confirma la foto autorizada. |
| `mensajes_de_pedido_panel(p_pedido_id uuid, p_limite int default 5)` | `jsonb` | El recuadro de 5.5. Cada mensaje suma `fotos` (int). |

**Con la tienda apagada:**
- `enviar_mensaje_panel`, `abrir_conversacion_panel`, `autorizar_foto_panel` y `registrar_foto_panel` responden `CHAT_NO_DISPONIBLE`. No se crea ni se manda nada, tampoco una foto que ya no se podría mandar.
- `marcar_leida_panel`, `resolver_conversacion_panel` y las lecturas (`bandeja_mensajes_panel`, `conversacion_panel` y `mensajes_de_pedido_panel`) funcionan siempre. Sirven para cerrar lo que quedó si la tienda se apaga después de haber estado encendida (el mismo caso del riesgo 12, sección 20).
- La 0054 suma `mensajes_para_constancia_panel` (17.5), que también es de lectura.

**Del servidor:** `fotos_mensajes_por_borrar(p_tope int default 1000) returns jsonb` (`_solo_servidor`, service role), descrita en la sección 12.

### 7.3 Funciones que la 0053 redefine
| Función | Última versión | Huella md5 de hoy (`pg_proc.prosrc`, base local en 0052) | Cambio |
|---|---|---|---|
| `mantenimiento_diario()` | `0046_checkout_precios_saldo.sql:1026-1090` | `8ba4aedf95b9f474779bd391948f4d3c` | Borra lo vencido del chat, al principio (sección 12). |
| `tareas_hoy()` | `0051_buscador_panel.sql:356-666` | `cbc2fd2f26a5c01cc76e0f0d350ef5ae` | Cola `mensajes_sin_contestar` (sección 11). |
| `_premisa_aviso(avisos)` | `0039_avisame.sql:227-243` | `ea733be4cbc4f80b3bd3be7b4f940edb` | Rama de los dos tipos nuevos (sección 9). |
| `_render_aviso(avisos)` | `0039_avisame.sql:245-288` | `5c549105940d30c1104bbb980ab24d0a` | Rama de los dos tipos nuevos y `con_cuenta` en la rama de pedido (sección 9). |

La 0052 no las toca («No redefine ninguna función», `0052_corregir_envio.sql:20`). Las cuatro son de `postgres`, `SECURITY DEFINER` y sin sobrecargas. `version_esquema()` sigue en 36.

### 7.4 Server Actions y lecturas
- **`src/lib/datos/acciones-chat.ts`** (`"use server"`, service role, con la misma forma que `acciones-mi-pedido.ts`).
  - Cada acción empieza con `exigirMismoOrigen()` (`src/lib/seguridad/origen.ts:10`).
  - Arma el acceso con `acceso(numero)` (`acciones-mi-pedido.ts:59-62`: token de la cookie de ese pedido y uid de la sesión) o, con `numero` nulo, solo con la sesión; sin sesión, `SIN_ACCESO`.
  - Normaliza los errores como `llamar()` (`:65-82`).
  - Acciones:
    - `leerMensajesAction(e: { numero: string | null; desdeId?: number; antesId?: number })`
    - `enviarMensajeAction(e: { numero: string | null; pedido: string | null; texto: string; fotos: string[]; vistoHasta: number })`. Manda `normalizarTextoChat(texto)`: Postgres no guarda `\u0000` y la RPC fallaría. No rechaza el texto vacío: eso lo decide la base. `fotos` acepta hasta 3 cadenas con forma de uuid.
    - `prepararFotoAction(e: { numero: string | null; mime: string; tamano: number })` → `{ ruta, token }`. La `ruta` es la que regresa `autorizar_foto_clienta` (sección 8).
    - `confirmarFotoAction(e: { numero: string | null; ruta: string })` → `{ fotoId }`
    - `marcarLeidaAction(e: { numero: string | null; hastaId: number })`
- **`src/lib/datos/acciones-chat-panel.ts`** (`"use server"`, con la sesión, `resolverRpc` y `esPersonal` de `src/lib/datos/resultado-panel.ts:63`, `:83`). Acciones:
  - `leerConversacionPanelAction`
  - `enviarMensajePanelAction` (manda el texto normalizado, igual que la de la clienta)
  - `abrirConversacionAction` (no redirige: regresa `{id}` y el botón navega; contrato D17)
  - `marcarLeidaPanelAction`
  - `resolverConversacionAction`
  - `prepararFotoPanelAction` y `confirmarFotoPanelAction`. Estas dos revisan el rol con la sesión antes de usar el service role para Storage, como `prepararComprobanteReembolsoAction` (`src/lib/datos/acciones-compensaciones.ts:126-151`).
  - `mensajesParaConstanciaAction(pedidoId)` (17.6).
- **`src/lib/chat/leer.ts`** (lecturas para el primer render del servidor):
  - `leerChatClienta(numero | null)`: regresa la conversación o `{ enCuenta: true }`;
  - `leerBandeja(filtro, q, pagina)`;
  - `leerConversacionPanel(id)`;
  - `mensajesDePedidoPanel(pedidoId)`;
  - `mensajesParaConstancia(pedidoId)` (17.6).
- **`src/lib/chat/reglas.ts`:**
  - `MAX_TEXTO = 2000`, `MAX_FOTOS_MENSAJE = 3`, `MAX_FOTOS_CONVERSACION = 50` e `INTERVALO_MS = 10_000`;
  - `normalizarTextoChat` y `largoChat`, gemelas de `_chat_texto` y de `char_length`:
    ```ts
    const CONTROLES = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g; // Cc salvo \t y \n
    const ORILLA = "[ \\t\\n\\u00A0\\u2000-\\u200B\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]";
    const ORILLAS = new RegExp(`^${ORILLA}+|${ORILLA}+$`, "g");
    export const normalizarTextoChat = (t: string) =>
      t.replace(/\r\n/g, "\n").replace(CONTROLES, "").replace(ORILLAS, "");
    /** Como char_length de Postgres: puntos de código. "\u{1F600}".length es 2; aquí, 1. */
    export const largoChat = (t: string) => Array.from(t).length;
    ```
  - `revisarMensaje(texto, fotos)`: regresa `"CHAT_TEXTO_LARGO" | "CHAT_FOTOS_MAXIMO" | "CHAT_MENSAJE_VACIO" | null`, en el mismo orden que la base;
  - `puedeEnviar({ texto, fotosListas, fotosPendientes, enviando })` (4.3);
  - `BORRADORES`: `comprobante` → «Ya subí mi comprobante.» y `cancelar` → «Quiero cancelar mi pedido {numero}.». Es la lista cerrada de `?escribir=` (4.3).
  - `hrefConBorrador(href, borrador)`: agrega `escribir=<borrador>` antes del `#`, con `?` o con `&` según ya tenga consulta.
    - `/pedido/SK-01023#mensajes` da `/pedido/SK-01023?escribir=cancelar#mensajes`.
    - `/cuenta/mensajes?pedido=SK-01023` da `/cuenta/mensajes?pedido=SK-01023&escribir=cancelar`.
    - Pegar `?escribir=` al final rompe los dos: en el primero la consulta queda dentro del ancla y la página no la recibe; en el segundo, `pedido` valdría `SK-01023?escribir=cancelar`.
    - Es una función pura y no va dentro de `ctx.chat`: `CancelarCompra` es de cliente y no puede recibir funciones por props.
  - `notaDeMensaje(id, texto)`: la nota que llenan «Elegir su mensaje» (17.4) y «¿Cuál mensaje?» (17.6): «Mensaje en la tienda web n.º 123: «…»», o «Mensaje en la tienda web n.º 123 (solo fotos)» si no trae texto.
    - Recorta todo, con el prefijo, a 500 puntos de código con `Array.from`. Un mensaje llega a 2,000 caracteres, y `registrar_clienta_escribio` y `cancelar_pedido_panel` piden una nota de 5 a 500 (`0047_pagos_comprobantes.sql:250`, `0049_preventas_avisame.sql:3180`). Si no, la primera da `MOTIVO_INVALIDO`, y la segunda no toma la constancia y da `CONSTANCIA_REQUERIDA` (`0049:3182-3184`, `:3204-3217`).
    - El `maxLength={500}` del área de texto (`acciones-esperando.tsx:122`) no recorta un valor que pone el código.
    - Un recorte por unidades UTF-16 (`slice`) puede partir un emoji y dejar medio par suelto, y Postgres rechaza ese JSON.
- **`tests/unit/rpc-revocadas.test.ts`** suma una prueba como la de `crear_pedido` (`:44-46`) y la del boletín (`:52-56`): cada una de las seis funciones de la clienta solo la llaman los archivos del chat que usan el service role (`acciones-chat.ts`, `src/lib/chat/leer.ts` y las dos rutas de foto de 7.5). No se suman a la lista de `:33-42`: esa exige que **nadie** las llame (`:41`) y fallaría.

### 7.5 Rutas y componentes nuevos
| Archivo | Qué es |
|---|---|
| `src/app/(tienda)/cuenta/mensajes/page.tsx` | «Mi cuenta → Mensajes» (4.1). |
| `src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts` | Foto para la clienta con cuenta. El proxy ya manda a `/login` a quien no tiene sesión (`src/lib/auth/guardia.ts:56-59`), pero un `route.ts` no pasa por el layout: la ruta lee la sesión ella misma y la base decide con `foto_clienta`. |
| `src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts` | Foto para la invitada. Está bajo la ruta del pedido, así que recibe la cookie del enlace. |
| `src/app/panel/mensajes/page.tsx` y `src/app/panel/mensajes/[id]/page.tsx` | Bandeja y conversación (5.3 y 5.4). |
| `src/app/panel/mensajes/foto/[id]/route.ts` | Foto para el personal. |
| `src/app/panel/_componentes/elegir-mensaje.tsx` | «¿Cuál mensaje?» en los formularios de constancias (17.6). |
| `src/components/chat/Conversacion.tsx` | Cliente: lista, actualización cada 10 s, «leído» y caja. Sirve a la clienta y al panel. |
| `src/components/chat/Burbuja.tsx` | Un mensaje. Texto con `whitespace-pre-wrap break-words`, sin `dangerouslySetInnerHTML` y sin convertir direcciones en enlaces. Con solo fotos, sin párrafo (4.3). |
| `src/components/chat/CajaMensaje.tsx` | Texto, contador, fotos, «Sobre el pedido» y el borrador de `?escribir=`. |
| `src/components/chat/VisorFoto.tsx` | Diálogo para ver una foto en grande. |
| `src/components/chat/SeccionMensajesPedido.tsx` | La sección `#mensajes` de «Mi pedido» y el aviso de arriba, «Saskesita te contestó · Leer» (4.2). |
| `src/lib/archivos/reducir-foto.ts` | `reducir()` sacada de `SubirComprobante.tsx:23-36`, con la opción `siempre` (sección 8). |
| `src/lib/avisos/plantillas/mensajes.ts` | Las plantillas de los dos correos nuevos. |

`ContextoMiPedido` (`LoQueSigue.tsx:36-43`) suma `chat: { href: string } | null`, y `VistaMiPedido.tsx:123-131` lo llena:
- `/pedido/SK-01023#mensajes` en el enlace, armado en línea con `/pedido/${encodeURIComponent(numero)}#mensajes` y no con `rutaPedido`: `src/lib/acceso/cookie.ts` importa `server-only`, y las pruebas unitarias que pintan `VistaMiPedido` dejarían de cargar (contrato 5.9);
- `/cuenta/mensajes?pedido=SK-01023` en la cuenta, o cuando el pedido es de una cuenta;
- `null` con la tienda apagada.

Con un borrador, el enlace se arma con `hrefConBorrador(ctx.chat.href, "cancelar")` o `"comprobante"` (7.4), nunca pegando `?escribir=` al final. `CancelarCompra` también recibe `chat` (17.7).

**Según el contexto.** La sección `#mensajes` y el aviso de arriba salen solo con `contexto="enlace"`. Con `contexto="cuenta"` sale el botón «Escríbenos sobre este pedido» (4.1).

### 7.6 Códigos de error nuevos (`src/lib/errores/codigos.ts`)
| Código | Texto |
|---|---|
| `CHAT_ESPERA` | «Espera unos minutos antes de mandar otro mensaje.» |
| `CHAT_MENSAJE_VACIO` | «Escribe un mensaje o agrega una foto.» |
| `CHAT_TEXTO_LARGO` | «Tu mensaje pasa de 2,000 caracteres. Acórtalo o mándalo en dos partes.» |
| `CHAT_FOTOS_MAXIMO` | «Puedes mandar hasta 3 fotos por mensaje.» |
| `CHAT_FOTOS_TOPE` | «Esta conversación ya tiene 50 fotos, el máximo. Puedes seguir escribiendo.» |
| `CHAT_FOTO_INVALIDA` | «Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla.» |
| `CHAT_FOTO_VENCIDA` | «No pudimos adjuntar tus fotos. Quítalas y vuelve a agregarlas.» |
| `CHAT_CUOTA_DIARIA` | «Por ahora no podemos recibir más fotos. Manda tu mensaje sin foto o inténtalo más tarde.» |
| `CHAT_EN_TU_CUENTA` | «Este pedido es de una cuenta: escríbenos desde Mi cuenta → Mensajes.» |
| `CHAT_PEDIDO_AJENO` | «Ese pedido no es de esta cuenta.» |
| `CHAT_NO_DISPONIBLE` | «Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.» |
| `CHAT_NO_EXISTE` | «Esa conversación ya no existe. Recarga la página.» |
| `MENSAJE_INMUTABLE` | «Los mensajes no se pueden cambiar.» |
| `CONSTANCIA_CHAT_INVALIDA` (0054) | «Elige un mensaje que la clienta haya escrito sobre este pedido, después de comprarlo.» |
| `REEMBOLSO_POR_MENSAJE` (0054) | «Con un mensaje de la tienda web no se registra su cuenta: elige «Ofrecerle elegir» y ella pone su CLABE en «Mi pedido», con un código a su correo.» |

- Dos códigos para el texto (vacío y largo) y no uno: cada caso se arregla distinto, y un solo texto confunde a quien se pasó del límite.
- `CHAT_FOTO_INVALIDA` es de la subida (bytes, tipo o HEIC). `CHAT_FOTO_VENCIDA` es del envío: la causa típica es una página abierta más de 24 h.
- `CHAT_NO_DISPONIBLE` le habla a la clienta. En el panel, con la tienda apagada, la caja no sale (5.4): solo lo vería quien tenía la conversación abierta justo cuando se apagó.
- `CHAT_NO_EXISTE` puede salir en uso normal desde la decisión 17 (una conversación que se quedó sin mensajes): por eso pide recargar.
- `CHAT_CUOTA_DIARIA` es propio del chat. `CUOTA_DIARIA` (`codigos.ts:96-97`) es de los comprobantes y su texto cambia (13.2).
- Se reutilizan `SIN_ACCESO`, `ROL_INSUFICIENTE` (`codigos.ts:10`) y `DEMASIADOS_INTENTOS` (`:95`). `tests/unit/errores-codigos-sql.test.ts` exige que cada código de la 0053 y la 0054 tenga su texto.

## 8. Fotos
- **Elegirla:** `<input type="file" accept="image/jpeg,image/png,image/webp" multiple>`, sin `capture`. En el celular ofrece la cámara y el carrete. Si una foto llega en HEIC, se intenta abrir con `createImageBitmap`; si el navegador no puede, sale `CHAT_FOTO_INVALIDA`. Cómo se comporta en un iPhone real no está comprobado (sección 20).
- **Reducirla:** `reducir()` sale de `SubirComprobante.tsx:23-36` a `src/lib/archivos/reducir-foto.ts`, con lado máximo de 2000 px (`LADO_MAXIMO`, `:20`).
  - El comprobante la usa igual que hoy: se queda con el original si la versión reducida no es más chica.
  - El chat la usa con `siempre: true`: la vuelve a dibujar y la guarda en JPEG 0.85. Así se quitan los metadatos de la foto, incluida la ubicación GPS.
- **Subirla** (el camino del comprobante, `acciones-mi-pedido.ts:95-172`):
  1. `prepararFotoAction` pasa por `limitePorIp` y `autorizar_foto_clienta`, que deja la foto autorizada y regresa su ruta (7.1). Con ella crea la URL firmada de subida `createSignedUploadUrl(ruta, { upsert: false })` para `mensajes/<conversacion_id>/<uuid>.jpg`. A diferencia del comprobante, que arma la ruta en el servidor (`acciones-mi-pedido.ts:116`), aquí la escoge la base.
  2. El navegador sube con `uploadToSignedUrl` (`SubirComprobante.tsx:77-80`).
  3. `confirmarFotoAction` baja el archivo y revisa el tamaño, el tipo y la firma de los bytes (`firmaCoincide`, `src/lib/archivos/firma-archivo.ts:30-44`). Si no pasa, lo borra; si pasa, llama `registrar_foto_clienta` con su sha256, que confirma la foto. Una foto autorizada que nunca se confirma, también la que no pasó, sigue contando (5 MB y una de las 50) hasta que la borra la limpieza de 24 h (sección 12).
  4. Al «Enviar», los `foto_id` van en `p_fotos`. Si solo manda fotos, el texto va vacío (decisión 16).
- **El personal** usa el mismo camino con `prepararFotoPanelAction` y `confirmarFotoPanelAction`.
- **Tipos:** `firma-archivo.ts` suma `esMimeFotoChat` (jpeg, png y webp; sin PDF). El tamaño máximo sigue en 5 MB (`TAMANO_MAXIMO`, `:23`).
- **Verla:** las rutas de 7.5 revisan el acceso, firman por 120 s y responden 302 con `Cache-Control: no-store`, como `src/app/panel/comprobantes/[id]/archivo/route.ts` (`VIGENCIA_S` en `:13`, `SIN_CACHE` en `:15`, la firma y el 302 en `:39-44`).
  - La de la clienta revisa con `foto_clienta` y firma con service role, porque ella no tiene política de lectura en el depósito.
  - La del panel firma con la sesión (política `mensajes_select_personal`).
  - La CSP ya deja cargar imágenes de Supabase (`img-src`, `src/proxy.ts:87`).
- **Topes:** 3 por mensaje y 50 vivas por conversación: las de los mensajes que todavía existen y las pendientes de menos de 24 h, autorizadas o confirmadas, de los dos lados (decisión 17, `_chat_fotos_vivas`). Se cuentan al autorizar, con la conversación bloqueada. Además, la cuota diaria de las clientas (sección 10).

## 9. Avisos y regla de los 15 minutos
Dos tipos nuevos en `TIPOS_AVISO` (`src/lib/avisos/plantillas/index.ts:11-31`; hoy son 55):

| Tipo | Para | `pedido_id` | Asunto | Cuerpo | Botón |
|---|---|---|---|---|---|
| `tienda_mensaje_nuevo` | tienda | el de la invitada; si es de cuenta, el pedido marcado en el mensaje, o nulo | «Tienes un mensaje nuevo de Ana (pedido SK-01023)»; sin pedido, «Tienes un mensaje nuevo de Ana» | «Ana te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.» | «Abrir en el panel» → `/panel/mensajes/<id>` (con `ruta`, `src/lib/avisos/plantillas/componer.ts:381`) |
| `te_contestamos` | clienta | de invitada, su pedido; de cuenta, nulo | «Saskesita te contestó» | «Tienes una respuesta de Saskesita sobre tu pedido SK-01023. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».» De cuenta: «… léelo en Mi cuenta → Mensajes.» | «Leer la respuesta». De invitada, con `botonChat`: un enlace privado nuevo `/p/<token>#mensajes`. De cuenta, con `ruta` `/cuenta/mensajes` y `boton`. |

- **Cuándo se encolan:** en `_chat_registrar_mensaje`, solo cuando empieza una ronda (el `…_sin_leer_desde` del otro lado estaba vacío), también con un mensaje de solo fotos, o cuando una lectura a medias deja mensajes sin leer (ver «Un correo por ronda»). Lo hace con `_encolar_aviso` (`0036_pedido_confiable.sql:1121-1150`):
  - `pedido_id`: el de la tabla de arriba;
  - `tipo` y `para`: los del aviso;
  - `datos`: `{conversacion_id, mensaje_id}`, sin datos personales, como pide la regla de `avisos` (el comentario de `0036:246`; la tabla va de `:247` a `:264`);
  - `clave_idem`: `'chat:<para>:<mensaje_id>'`;
  - caduca en `now() + 7 días`;
  - `enviar_desde`: `now() + 15 minutos`.
- **Quién lo manda:** la tarea `avisos-saskesita` de pg_cron (cada 5 minutos, `supabase/snippets/0036_programar_avisos.sql:12`) llama a `disparar_avisos`. Esa función solo despierta al trabajador cuando hay avisos con `enviar_desde` vencido (`0049_preventas_avisame.sql:4175-4259`). El cron diario de Vercel también procesa la bandeja (`src/app/api/cron/liberar-reservas/route.ts:57`).
  - No hay tarea nueva: el conteo de pg_cron y sus pruebas no cambian.
  - El correo sale entre 15 y 20 minutos después del primer mensaje sin leer.
- **Si ya se leyó:** `tomar_avisos` revisa la premisa al tomar el aviso y, si ya no se cumple, lo descarta con `'premisa'` y revoca su enlace (`0036:8672-8676`). Pasa también en los reintentos con el render ya congelado (`0036:8680`). La rama nueva de `_premisa_aviso` (`0039_avisame.sql:227-243`) pide que el mensaje y su conversación existan y que el otro lado no lo haya leído. Así, si se abre la conversación antes de los 15 minutos, no sale el correo (decisión 7):
  ```sql
    if p_aviso.tipo in ('tienda_mensaje_nuevo', 'te_contestamos') then
      return exists (
               select 1
                 from public.mensajes m
                 join public.conversaciones c on c.id = m.conversacion_id
                where m.id = nullif(p_aviso.datos->>'mensaje_id', '')::bigint
                  and c.id = nullif(p_aviso.datos->>'conversacion_id', '')::uuid
                  and m.id > case when p_aviso.tipo = 'tienda_mensaje_nuevo'
                                  then c.tienda_leyo_hasta else c.clienta_leyo_hasta end)
         and public._premisa_aviso_pedido(p_aviso);  -- pedido y enlace propio (0047:753-758); sin pedido, true (0047:817)
    end if;
  ```
  Por la regla de 12 meses no pasa que el mensaje ya no exista (el aviso caduca a los 7 días y `tomar_avisos` descarta los caducados antes, `0036:8635`). Sí pasa con una cascada: si se borra la fila de `clientes` entre el mensaje y el correo.
- **Un correo por ronda:** mientras el otro lado no lea, los mensajes que siguen no encolan nada. Al leer todo, la ronda se cierra, y el siguiente mensaje abre otra. Una lectura a medias (`marcar_leida_clienta`, `marcar_leida_panel` o el `p_visto_hasta` de quien manda, si su marca subió y le quedó algo del otro lado sin leer) encola el aviso del primer mensaje que quedó sin leer: el mismo tipo, los mismos `datos` y la misma clave `'chat:<para>:<mensaje_id>'` (si ya existe, no se repite), caduca en `now() + 7 días` y `enviar_desde` es `greatest(now(), creado_en de ese mensaje + 15 minutos)`. Si el aviso del primer mensaje de la ronda no había salido, pierde la premisa: sale un solo correo. Si ese mensaje es de la tienda y la clienta no ha escrito antes, sigue siendo «Saskesita te escribió». (Revisión de la rama, A1: antes, una lectura a medias dejaba la ronda abierta y sin correo.)
- **Cuando la tienda escribe primero** («Escribirle a la clienta», 5.5): ese mensaje abre una ronda y encola `te_contestamos`. Si la clienta nunca ha escrito en esa conversación, «Saskesita te contestó», «Tienes una respuesta…», «Leer la respuesta» y el aviso «Saskesita te contestó · Leer» de «Mi pedido» (4.2) dicen algo que no pasó. **El usuario eligió la opción 1 el 2026-12-28:**
  - si en esa conversación no hay un mensaje de la clienta anterior a ese, el asunto es «Saskesita te escribió», el cuerpo «Tienes un mensaje de Saskesita sobre tu pedido SK-01023. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».» (de cuenta: «… léelo en Mi cuenta → Mensajes.»), el botón «Leer el mensaje», y el aviso de «Mi pedido», «Saskesita te escribió · Leer». Para eso, la rama nueva de `_render_aviso` suma `tienda_primero` (no hay un mensaje de la clienta con id menor que `mensaje_id`) y `mensajes_clienta` suma `clienta_escribio` a `conversacion` (7.1).
  - Sin número de pedido (la conversación de una cuenta), el cuerpo omite «sobre tu pedido…»: «Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.», o «Tienes un mensaje de Saskesita. …» si la tienda escribió primero (contrato, D36). Va al abogado.
  - En los dos casos, `chat-avisos.test.ts` prueba el correo de una conversación que abrió la tienda (15.1).
- **Lo que lleva el correo:** lo arma la rama nueva de `_render_aviso` (`0039:245-288`), y queda congelado al tomarlo (`0036:8680`).
  - Va como el de «Avísame»: `tienda.whatsapp` nulo (sin línea de WhatsApp en el pie, `componer.ts:392`; «Avísame» lo pone nulo en `0039:267-268`) y `renglones` vacíos.
  - `datos` agrega `nombre`, `pedido_numero` y `ruta`; con pedido, `pedido` lleva su `numero`. Nunca el texto ni las fotos.
- **Destinatarios de la tienda (decisión 19):** «Correos de la tienda» (`avisos.correos_tienda`, `src/app/panel/configuracion/_componentes/formularios-fase3.tsx:107`) y, si está vacío, las administradoras activas. La rama nueva arma `para` con la misma regla de `_render_aviso_pedido` (`0049_preventas_avisame.sql:1739-1747`; la red de seguridad está en `:1742-1746`). La rama de «Avísame» no la tiene (`0039:263`) porque va a la clienta. No va al correo público de contacto.
  - La tarjeta «Correos de la tienda» dice hoy qué avisos reciben esos correos y no nombra este (`formularios-fase3.tsx:108`). Su descripción pasa a «Reciben los avisos de la tienda: pedido nuevo, comprobante, reembolso por transferir, mensajes sin leer y el resumen diario. El encendido exige al menos un correo y las dos pruebas enviadas.». Ninguna prueba fija ese texto.
- **Destinataria clienta:** `clientes.email` (cuenta) o `pedidos.email` (invitada).
- **El botón (decisiones 8 y 18).** `procesar.ts` crea un `/p/<token>` nuevo para cada aviso a la clienta con pedido (`src/lib/avisos/procesar.ts:89-100`), salvo `correo_corregido` y `envio_corregido` (`SIN_ENLACE`, `:28`). Hoy `Contenido` (`componer.ts:162-173`) tiene `ruta?` (`:168`) y `boton?` (`:170`), pero solo sirven sin enlace privado: con enlace, el botón dice siempre «Ver mi pedido» y lleva `ctx.enlace` sin ancla (`:382`).
  - `Contenido` suma `botonChat?: string`. Con él y con enlace, el botón dice ese texto y abre la conversación del pedido. Lo usan `te_contestamos` («Leer la respuesta») y los correos de 13.3 («Escribir un mensaje»).
  - `Render` suma `con_cuenta?: boolean`. La 0053 lo agrega en la rama de pedido de `_render_aviso` (`0039_avisame.sql:257-259`), con el mismo criterio del chat para saber si un pedido es de invitada (`pedidos.cliente_id` vacío):
    ```sql
    return public._render_aviso_pedido(p_aviso)
        || jsonb_build_object('con_cuenta', exists (
             select 1 from public.pedidos pe
              where pe.id = p_aviso.pedido_id and pe.cliente_id is not null));
    ```
  - En `componer` (`:380-385`), para la clienta:
    ```ts
    const chat = ctx.enlace && numero
      ? r.con_cuenta
        ? `${ctx.sitio}/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`
        : `${ctx.enlace}#mensajes`
      : null;
    // en destino, antes de «Ver mi pedido»:
    //   : c.botonChat && chat ? { texto: c.botonChat, href: chat }
    ```
  - `con_cuenta` es opcional: un render congelado antes de la 0053 no lo trae. Ese correo cae en `#mensajes`; si el pedido es de una cuenta, «Mi pedido» la manda a «Mi cuenta → Mensajes» (4.2), con un clic más.
  - Sin `ctx.enlace` nada cambia: los avisos a la tienda, `correo_corregido` y `envio_corregido`. Un `te_contestamos` de cuenta no tiene pedido: usa `ruta` `/cuenta/mensajes` con `boton` «Leer la respuesta».
  - El navegador conserva el `#mensajes` al seguir el 303 de `/p/<token>` (`src/app/p/[token]/route.ts:38`), porque el `Location` no trae fragmento. Si el navegador de algún correo lo pierde, la clienta cae arriba de «Mi pedido», donde está el aviso «Saskesita te contestó · Leer» (4.2).
- **Con la tienda apagada,** `_encolar_aviso` los deja descartados con `'inactivo'` (`0036:1131-1132`, `:1139-1140`), como a todos.

## 10. Límites
| Qué | Dónde | Límite | Respuesta |
|---|---|---|---|
| Mensajes de la clienta | base: `consumir_rate_limit('chat:' \|\| conversacion_id, 20, 600)` (última versión: `0029_rate_limit_autopurga.sql:12-43`) | 20 cada 10 min por conversación | `CHAT_ESPERA` |
| Envíos desde una conexión | acción: `limitePorIp("chat", 40, 600)` (`src/lib/seguridad/rate-limit.ts:85-100`), falla cerrado | 40 cada 10 min por IP | `CHAT_ESPERA` |
| Fotos desde una conexión | acción: `limitePorIp("chat_foto", 30, 600)` | 30 cada 10 min por IP | `DEMASIADOS_INTENTOS` |
| Confirmaciones de foto desde una conexión | acción: `limitePorIp("chat_confirmar", 30, 600)`, antes de bajar la foto del depósito (cada vuelta baja hasta 5 MB), con su propio contador | 30 cada 10 min por IP | `DEMASIADOS_INTENTOS` |
| Fotos por mensaje | base | 3 | `CHAT_FOTOS_MAXIMO` |
| Fotos por conversación | base, con la conversación bloqueada (`_chat_fotos_vivas`) | 50 vivas, contando las de la tienda | `CHAT_FOTOS_TOPE` |
| Fotos de todas las clientas al día | base, al autorizar: `consumir_rate_limit('chat_fotos:global', 200, 86400)` y la suma de `tamano_bytes` de sus fotos desde las 00:00 del Centro (una autorizada sin confirmar cuenta 5 MB) | 200 fotos y 150 MB (aceptado el 2026-12-28) | `CHAT_CUOTA_DIARIA` |
| Personal | — | sin límite de frecuencia; los mismos topes de fotos | — |

- **Mismo freno de siempre:** es el que usan «Avísame» (`src/lib/datos/acciones-avisame.ts:47-54`), el boletín (`src/lib/datos/acciones-boletin.ts:45-47`) y «Mi pedido» (`acciones-mi-pedido.ts:103`, `:134`).
- **El día de la cuota no es uno solo.** `consumir_rate_limit` usa una ventana fija alineada al epoch (`0029:22-26`): la de 86,400 s cambia a las 00:00 UTC, que son las 18:00 del Centro. Los 150 MB se cuentan desde las 00:00 del Centro. Es la misma mezcla de ventanas de la cuota de los comprobantes (`0036:4052`, `:8919`).
- **Los 150 MB se cobran al autorizar, no al registrar.** El tamaño que declara el navegador (`p_tamano`) no se puede creer, y un archivo subido con la URL firmada que nunca pasa por `confirmarFotoAction` no tendría fila. Por eso la foto autorizada ya es una fila (6.1) que cuenta 5 MB, el máximo del depósito, hasta que se confirma con su tamaño real.
  - Así, lo más que suben las clientas en un día son unos 150 MB, se manden o no. Y como `_chat_fotos_vivas` cuenta las autorizadas, una sola conversación no pasa de 50 autorizaciones vivas.
  - Si se cobrara al registrar, como los comprobantes (`0036_pedido_confiable.sql:4055-4060` solo suma lo registrado), el único tope real serían las 200 fotos: 200 × 5 MB, unos 1,000 MB al día. Bastaría una cuenta sin pedidos, porque `autorizar_foto_clienta` crea la conversación, y desde una sola IP se llega a 200 en unos 70 minutos.
  - El depósito se queda en 5 MB. Una foto de ruido de 4032×3024, como la de `tests/subida-celular.encendido-movil.spec.ts:147`, reducida a 2000 px con JPEG 0.85 pesa unos 2.3 MB (lo medí con el codificador de macOS): con un depósito de 2 MB fallaría la prueba del celular (15.2).
- **Nadie llama `consumir_rate_limit` por PostgREST con la tienda encendida.** El encendido se la quita a anon y authenticated (`supabase/snippets/0036_activar.sql:196`; la desactivación la devuelve, `supabase/reversa/0036_desactivar.sql:15`). Así nadie llena `chat_fotos:global` ni reinicia el contador de su conversación. La tienda web la llama solo con el service role (`tests/unit/rpc-revocadas.test.ts:48-50`, `:58-65`). La 0053 no toca sus permisos.
- **Ventana fija:** si los mensajes caen en el borde de dos ventanas, en el peor caso pasan 40 en poco más de un minuto. Es lo mismo que pasa con los demás frenos.
- **La lectura** cada 10 s no lleva límite por IP, igual que abrir «Mi pedido». El token se revisa en cada llamada, y la lectura se detiene con la pestaña oculta.
- **Limpieza:** `rate_limits` se limpia a 1 día (`0046_checkout_precios_saldo.sql:1078`), y la ventana más larga sigue siendo de 1 día.
- **Cuotas fijas** en la 0053, no en `plazos`: `_plazo` no tiene valores por omisión (`0036:118-125`) y meterlas ahí obligaría a tocar la configuración. Como referencia, la cuota de los comprobantes es de 400 subidas y 300 MB al día (`0036:625-626`).

## 11. «Hoy»
**`tareas_hoy()`** se redefine desde su última versión (`0051_buscador_panel.sql:356-666`). Queda igual salvo dos cosas:
- `permisos` (`:391-416`, 23 filas) suma la fila `(2, 'mensajes_sin_contestar', '{administradora,auxiliar}')`, en el orden 2 y no en el 24: las de hoy del 2 al 23 pasan al 3 a 24 (contrato D8).
- `filas` suma:
  ```sql
  select 'mensajes_sin_contestar', c.id, null, c.esperando_desde, null, null,
         case when c.esperando_desde < now() - interval '48 hours' then 'rojo'
              when c.esperando_desde < now() - interval '24 hours' then 'ambar' end,
         extract(epoch from c.esperando_desde)
    from public.conversaciones c
   where c.esperando_desde is not null
  ```
  Tiene el mismo semáforo que los comprobantes (`:418`, el `case` en `:421-422`; aceptado el 2026-12-28) y no lleva nombre ni teléfono.

**`src/lib/hoy/tareas.ts`:**
- `ClaveCola` (`:11-35`) suma `"mensajes_sin_contestar"`.
- `DefCola` (`:64-73`): su `caso` (`:70`) acepta `"conversacion"`.
- `COLAS` (`:85`) suma `{ seccion: "mensajes", parte: (n) => \`${n} sin contestar\`, href: "/panel/mensajes?filtro=sin_contestar", caso: "conversacion" }`.
- `textoCaso` (`:294-311`) arma «el más viejo lleva 5 h» con `cuantoLleva()`, gemela de `antiguedad()` (`:275-282`), y enlaza a `/panel/mensajes/<id>`.
  - El permiso y el enlace salen del tipo de caso, con un `switch` sobre `def.caso`: pedido → sección `pedidos` y `/panel/pedidos/<id>`; producto → `productos` y `/panel/productos/<id>/editar`; conversación → `mensajes` y `/panel/mensajes/<id>`.
  - Hoy `puedeAbrir` (`:303`) elige solo entre `pedidos` y `productos`. Con `"conversacion"` caería en `productos`, que es solo de la administradora (`src/lib/auth/permisos.ts:39`), y la auxiliar se quedaría sin enlace. Y si solo se cambiara el ternario del enlace (`:306-308`), la administradora caería en `/panel/productos/<id>/editar`.
- `TARJETAS` (`:233-256`) suma `{ clave: "mensajes", titulo: "Mensajes sin contestar", accion: "Ver", colas: ["mensajes_sin_contestar"] }` en segundo lugar, después de «Comprobantes por revisar».

**Cómo se ve:** «Mensajes sin contestar: 3 · el más viejo lleva 5 h», con «Ver» → `/panel/mensajes?filtro=sin_contestar`. Con 0 no sale (`armarTarjetas`, `:313`).

**Guarda y huella:** la 0053 se niega a correr si `tareas_hoy` no es la de la 0051 (16.5), y la previa c compara su md5 (16.6).

**Pruebas que cambian:**
- `tests/unit/hoy-tareas.test.ts` (también: la auxiliar recibe `/panel/mensajes/<id>` en el caso más viejo);
- `tests/integracion/tareas-hoy.test.ts` y `tareas-hoy-colas.test.ts` (colas por rol);
- `tests/integracion/tareas-hoy-rendimiento.test.ts` (con conversaciones sembradas);
- `tests/hoy-colas.admin.spec.ts`.

## 12. Conservación y borrado
**La regla (decisión 17).** Cada mensaje se borra con sus fotos 12 meses después de mandado (`creado_en`), aunque la conversación siga. La conversación que se queda sin mensajes también se borra.
- La conversación de una cuenta se va con la fila de `clientes` (`on delete cascade`). Si la clienta pide cancelar su cuenta (Aviso `:749`: «Si pides cancelarla, la borramos»), la tienda borra esa fila.
- Borrar solo el usuario de Auth no basta: `clientes.auth_user_id` es `on delete set null` (`0001_schema.sql:149`) y la fila se queda. Hoy la tienda web no tiene un botón para borrar una cuenta.

**Se borra en dos pasos:**
1. **Las filas, en la base.** `mantenimiento_diario()` corre con pg_cron a las `30 10 * * *` (04:30 del Centro; `0036:9347-9348`). Se redefine desde `0046_checkout_precios_saldo.sql:1026-1090`. El bloque del chat va **al principio** (ver «Candados»):
   ```sql
   declare
     -- … las de la 0046 (0046:1033-1034), más:
     v_corte timestamptz := now() - interval '12 months';  -- 0053
     v_conv uuid[];
     v_chat_mensajes int; v_chat_fotos int; v_chat_pendientes int;
     v_chat_conversaciones int; v_chat_vacias int; v_chat_recalculadas int;
   begin
     -- 1) Fotos de los mensajes vencidos (primero, para contarlas) y los mensajes.
     delete from public.mensajes_fotos f
      using public.mensajes m
      where f.mensaje_id = m.id and m.creado_en < v_corte;
     get diagnostics v_chat_fotos = row_count;

     with borrados as (
       delete from public.mensajes m where m.creado_en < v_corte
       returning m.conversacion_id)
     select count(*), coalesce(array_agg(distinct b.conversacion_id), '{}')
       into v_chat_mensajes, v_conv
       from borrados b;

     -- 2) Candado en su propia sentencia: las que perdieron mensajes y las vacías viejas.
     perform 1 from public.conversaciones c
      where c.id = any (v_conv)
         or (c.ultimo_mensaje_en is null and c.creada_en < now() - interval '7 days')
      order by c.id
      for update;

     -- 3) Fotos autorizadas (confirmadas o no) y no mandadas en 24 h.
     delete from public.mensajes_fotos
      where mensaje_id is null and subida_en < now() - interval '24 hours';
     get diagnostics v_chat_pendientes = row_count;

     -- 4) Se quedaron sin mensajes. Una foto recién subida (< 24 h) la salva hoy.
     delete from public.conversaciones c
      where c.id = any (v_conv)
        and not exists (select 1 from public.mensajes m where m.conversacion_id = c.id)
        and not exists (select 1 from public.mensajes_fotos f where f.conversacion_id = c.id);
     get diagnostics v_chat_conversaciones = row_count;

     -- 5) Vacías de más de 7 días: las que dejó una foto sin mensaje o un «Escribirle a la clienta»
     --    que no se mandó (y las del paso 4 que salvó una foto en otra corrida).
     delete from public.conversaciones c
      where c.ultimo_mensaje_en is null and c.creada_en < now() - interval '7 days'
        and not exists (select 1 from public.mensajes m where m.conversacion_id = c.id)
        and not exists (select 1 from public.mensajes_fotos f where f.conversacion_id = c.id);
     get diagnostics v_chat_vacias = row_count;

     -- 6) Las que siguen: se recalculan las marcas que apuntaban a un mensaje borrado (6.2).
     update public.conversaciones c
        set (ultimo_mensaje_en, ultimo_autor) =
              (select m.creado_en, m.autor from public.mensajes m
                where m.conversacion_id = c.id order by m.id desc limit 1),
            esperando_desde = case when c.esperando_desde is not null then
              (select min(m.creado_en) from public.mensajes m
                where m.conversacion_id = c.id and m.autor = 'clienta'
                  and m.creado_en >= c.esperando_desde) end,
            tienda_sin_leer_desde  = public._chat_sin_leer_desde(c.id, 'clienta', c.tienda_leyo_hasta),
            clienta_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'tienda',  c.clienta_leyo_hasta)
      where c.id = any (v_conv);
     get diagnostics v_chat_recalculadas = row_count;

     -- … sigue igual todo el cuerpo de la 0046 (0046:1036-1079) …
   ```
   El `jsonb` que regresa suma `chat_mensajes`, `chat_fotos`, `chat_fotos_pendientes`, `chat_conversaciones`, `chat_vacias` y `chat_recalculadas`.
2. **Los archivos, en el servidor.** El cron diario de Vercel `/api/cron/liberar-reservas` corre a las 07:00 UTC, protegido con `CRON_SECRET` (`route.ts:40-67`, `vercel.json`).
   - Suma el paso `borrarFotosMensajes()`, gemelo de `limpiarHuerfanos()` (`route.ts:22-38`). Llama a `fotos_mensajes_por_borrar(1000)` y borra esas rutas con `supabase.storage.from("mensajes").remove(rutas)`, en tandas de 100 (hoy `limpiarHuerfanos` manda todo en una sola llamada, `:32`; la ruta tiene `maxDuration = 60`, `:17`).
   - Corre **antes** de `liberar_reservas_vencidas` (`:49`): si esa función falla, la ruta responde 500 y no corre lo que sigue (`:49-53`).
   - Atrapa sus propios errores: un fallo va a Sentry (`capturarError`) y no tumba lo demás.
   - **`fotos_mensajes_por_borrar(p_tope int default 1000) returns jsonb`** regresa `{rutas, alerta}`: los objetos del depósito `mensajes` sin fila en `mensajes_fotos` y con más de 24 h. Si son más que el tope, no regresa ninguno y manda una alerta, como `subidas_huerfanas` (`0036:4448-4476`): un borrado masivo se revisa antes.
   - El tope es de 1000 y no de 200: cada día vence lo que se mandó 12 meses antes, y un día así puede pasar de 200 fotos (las clientas tienen una cuota de 200 al día y el personal no tiene cuota). Con 200, un día así dispararía la alerta y frenaría el borrado de los días siguientes.
   - No depende de `LIMPIEZA_HUERFANOS`. Esa bandera cuida los comprobantes, que se conservan años; aquí borrar es la regla aprobada.

**Candados.**
- En READ COMMITTED, una sentencia que espera el candado de una fila vuelve a leer esa fila, pero no las demás tablas. Sin el candado previo, el borrado del paso 4 podría esperar a una clienta que está mandando un mensaje y, al seguir, no ver ese mensaje y borrar la conversación con todo y él.
- Con el candado en su propia sentencia, las siguientes toman otra foto de la base (`mantenimiento_diario` es VOLATILE) y ven lo que llegó mientras esperaban.
- El bloque va primero por el orden de los candados. `_chat_registrar_mensaje` bloquea la conversación y luego llama a `consumir_rate_limit`, que borra las ventanas viejas de su clave (`0029_rate_limit_autopurga.sql:38-39`). Si el mantenimiento borrara antes `rate_limits` (`0046:1078`) y después esperara una conversación, cada uno esperaría al otro y Postgres abortaría a uno. Si abortara el mantenimiento, ese día no se purgaría nada, tampoco la CLABE (`0046:1053-1057`).
- Si una clienta escribe justo a las 04:30 del Centro en una conversación que se está borrando, recibe `CHAT_NO_EXISTE` (sección 20).

**Por qué así:**
- Borrar con SQL no sirve. `storage.objects` tiene el disparador `protect_objects_delete` → `storage.protect_delete()`, que rechaza el borrado directo («Direct deletion from storage tables is not allowed. Use the Storage API instead.»; lo comprobé en la base local). Aunque se brincara con `storage.allow_delete_query`, como hace la reversa de la 0048 (`supabase/reversa/reversa-0048.sql:2725-2732`), solo se borraría el registro y el archivo seguiría en el almacenamiento.
- Llamar a la API de Storage desde la base (pg_net) pediría la llave de service role en Vault y otra tarea de pg_cron.
- El cron de Vercel ya existe, ya tiene la llave y ya alerta.
- El tiempo entre los dos pasos no expone nada: las filas se borran a las 10:30 UTC y los archivos a las 07:00 UTC del día siguiente, y sin fila ninguna función firma esa foto.

**Respaldos:** mientras existan, los mensajes y las fotos entran al respaldo diario (sección 14). Lo borrado sigue hasta 90 días en las copias. Lo dice el Aviso (sección 18).

## 13. Cambios de WhatsApp (lista exacta)
**La regla:** con la tienda encendida, en «Mi pedido» y «Mi cuenta», los botones y textos que mandan a WhatsApp después de comprar se cambian por «Escribir un mensaje». En el enlace, el botón baja a `#mensajes`; en la cuenta, lleva a `/cuenta/mensajes?pedido=SK-01023`. Con `ctx.chat` nulo (tienda apagada), «Mi pedido» queda como hoy, salvo los textos que pierden el canal y valen igual con la tienda encendida o apagada (`REGRESO_SIN_COSTO` y cuatro códigos de error, 13.2).
- Con el chat, lo que pinta `VistaMiPedido` no lleva ningún enlace `wa.me`, incluido `CancelarCompra` (decisión 15).
- Dentro de `VistaMiPedido`, en la fase 1, el único texto que sigue nombrando WhatsApp es el de contra entrega (`LoQueSigue.tsx:330-331`): la tienda le escribe para acordar la entrega en persona (T&C 5.3). No es un enlace ni un canal para que ella escriba. El error de Mercado Pago (`boton-pagar-mp.tsx:29`) solo sale en la fase 2.
- Fuera de `VistaMiPedido`, la página conserva el pie de la tienda, con su enlace `wa.me`, y el ticket imprimible, con «WhatsApp {número}». Son las excepciones de la decisión 15, que el usuario confirmó el 2026-12-28.
- Los correos de después de la compra van en 13.3 (decisión 18).

### 13.1 Lo que encuentra `git grep -nE "whatsapp|wa\.me" -- saskesita/src` (sin `src/types/supabase.ts`)
| Archivo:línea | Qué es | Con el chat |
|---|---|---|
| `src/app/(tienda)/contacto/page.tsx:19, 23, 40, 45, 47` | WhatsApp en Contacto | Se queda |
| `src/app/(tienda)/legal/devoluciones/page.tsx:87, 88, 150, 155` | WhatsApp en la política de devoluciones | Se queda (el abogado revisa su texto, sección 18) |
| `src/app/(tienda)/pedido/[numero]/page.tsx:20` | `SinAcceso` cuando no hay acceso | Se queda: sin acceso no hay chat |
| `src/app/(tienda)/pedido/recuperar/page.tsx:57` | Recuperar el enlace | Se queda (decisión 6) |
| `src/app/(tienda)/producto/[slug]/page.tsx:118` | Ficha de producto | Se queda |
| `src/app/checkout/_componentes/formulario-checkout.tsx:238` | Límite de pedidos abiertos, antes de comprar | Se queda |
| `src/app/panel/_componentes/tarjeta-hoy.tsx:47, 49` | Botón del personal en «Esperando pago que vence hoy» | Se queda (herramienta del personal) |
| `src/app/panel/configuracion/_componentes/formularios-config.tsx:320, 321` y `lectura-config.ts:24, 69` | El número de WhatsApp de la tienda | Se queda |
| `src/app/panel/pedidos/[id]/_componentes/cancelar-pedido.tsx:141, 380` y `preventa-pedido.tsx:83, 343` | Medio de la constancia («Por WhatsApp») | Se queda y se suma «Por mensaje en la tienda web» (17.6) |
| `src/app/panel/reembolsos/_componentes/registrar-devolucion.tsx:28, 112, 115`, `tarjeta-compensacion.tsx:3, 46, 88` y `tarjeta-devolucion.tsx:3, 18, 47` | Origen del aviso y botón del personal | Se quedan y se suma el mensaje. `tarjeta-compensacion.tsx:88` dice quién lo registró y por dónde (17.6) |
| `src/app/panel/validacion-pagos/_componentes/datos-clienta.tsx:2, 8` | Botón del personal | Se queda |
| `src/components/pedido/CancelarCompra.tsx:77, 174, 183` | «escríbenos por WhatsApp» para cancelar cuando no se puede en línea | **Cambia**: con `ctx.chat`, «escríbenos un mensaje» (17.7); con `ctx.chat` nulo, como hoy |
| `src/components/pedido/FormularioRecuperar.tsx:30, 35, 46` | Recuperar el enlace | Se queda |
| `src/components/pedido/LoQueSigue.tsx:38` | `ContextoMiPedido.whatsapp` | Se queda (lo usan «Lo que sigue» y `CancelarCompra` con la tienda apagada) y se suma `chat` |
| `src/components/pedido/LoQueSigue.tsx:191` | Enlace «Escribir por WhatsApp» de «Venció tu apartado» (`:204`) | **Cambia** a «Escribir un mensaje» |
| `src/components/pedido/LoQueSigue.tsx:246` | Enlace «Escribir por WhatsApp» de la preventa vencida (`:294`) | **Cambia** |
| `src/components/pedido/LoQueSigue.tsx:304` | Enlace «Escribir por WhatsApp» del bloque de pago (`:514`) | **Cambia** |
| `src/components/pedido/LoQueSigue.tsx:416` | «Avísale a la tienda por WhatsApp que ya lo subiste» (`:440`) | **Cambia** a «Avísale a la tienda con un mensaje», que abre la caja con «Ya subí mi comprobante.» (`hrefConBorrador(ctx.chat.href, "comprobante")`, 7.4) |
| `src/components/pedido/LoQueSigue.tsx:604` | `whatsapp` que recibe `CancelarCompra` | Se queda y se suma `chat={ctx.chat}` (17.7) |
| `src/components/pedido/SinAcceso.tsx:5, 6` | Sin acceso | Se queda |
| `src/components/pedido/VistaMiPedido.tsx:127` | Arma `ctx.whatsapp` | Se queda y suma `ctx.chat` |
| `src/components/tienda/CompartirProducto.tsx:77` | Compartir un producto | Se queda (no es contacto) |
| `src/components/tienda/Footer.tsx:62, 63, 156, 198, 200` | Pie de página. Sale en todas las páginas de `(tienda)` (`src/app/(tienda)/layout.tsx:21`), también en «Mi pedido» y «Mi cuenta» | Se queda: excepción de la decisión 15, confirmada por el usuario |
| `src/components/tienda/TicketCompra.tsx:164` | Contacto en el ticket impreso, que «Mi pedido» monta en `<body>` (`VistaMiPedido.tsx:235-237`) | Se queda (constancia de compra): excepción de la decisión 15, confirmada por el usuario |
| `src/lib/avisos/plantillas/componer.ts:100, 386` | WhatsApp del pie de los correos | Se queda (13.3); los dos correos nuevos lo llevan nulo |
| `src/lib/datos/acciones-cancelacion.ts:42`, `acciones-devoluciones.ts:101`, `pedido-detalle-admin.ts:250` y `reembolsos-admin.ts:394` | El medio de las constancias en el panel | Se quedan y suman el mensaje (17.6) |
| `src/lib/comprobantes/revision.ts:130`, `src/lib/contacto.ts:5, 12, 22`, `acciones-config.ts:146, 166, 169, 173, 176, 182`, `config-publica.ts:66` y `src/lib/hoy/tareas.ts:2, 267, 284, 286, 310` | Funciones de apoyo, configuración y panel | Se quedan |

### 13.2 Textos con «WhatsApp» en mayúscula que ese `grep` no encuentra
| Archivo:línea | Texto de hoy | Con el chat |
|---|---|---|
| `LoQueSigue.tsx:47` | «No pudimos aceptar tu pago. Escríbenos por WhatsApp y lo resolvemos contigo.» | **Cambia** a «Escríbenos un mensaje y lo resolvemos contigo.» El texto vive en `TEXTO_PASO`; sus dos versiones (con y sin chat) se deciden en `:539` |
| `LoQueSigue.tsx:201` | «Si se te pasó, escríbenos por WhatsApp antes del…» | **Cambia** a la frase de su correo, letra por letra (13.3, fila 6) |
| `LoQueSigue.tsx:330-331` | «Te escribimos por WhatsApp para acordar la entrega.» (contra entrega) | Se queda: la entrega en Acapulco se acuerda por WhatsApp (T&C 5.3) |
| `LoQueSigue.tsx:406`, `:413` y `:415` | «escríbenos por WhatsApp» cuando ya no puede subir comprobante (T&C 4.5) | **Cambia** a las frases de sus correos, letra por letra (13.3, filas 4 y 1). `:413` dice «Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje.»; hoy esa rama no se alcanza: se cambia igual, pero ninguna prueba la puede fijar. Van al abogado (sección 18) |
| `LoQueSigue.tsx:474` | «Pídenos los datos bancarios por WhatsApp para completar tu pago.» | **Cambia** a «Pídenos los datos bancarios con un mensaje para completar tu pago.» |
| `CancelarCompra.tsx:186`, `:204` y `:207` | «escríbenos por WhatsApp» / «por WhatsApp o correo» (T&C 8.2) | **Cambia** (17.7). El texto de `por_validar` va al abogado (T&C 8.2) |
| `src/lib/legales/textos-checkout.ts:58` (`REGRESO_SIN_COSTO`; sale en `CancelarCompra.tsx:150` y en el correo `devolucion_rechazada`) | «Te escribimos por WhatsApp para regresarte tus piezas sin costo para ti.» | **Cambia** a «Te escribimos para regresarte tus piezas sin costo para ti.» (13.3, fila 8) |
| `src/lib/errores/codigos.ts:15-16` (`LIMITE_COMPROBANTES`) | «Ya no puedes subir más comprobantes desde el sitio. Escríbenos por WhatsApp.» | **Cambia** a «Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo.» |
| `codigos.ts:96-97` (`CUOTA_DIARIA`) | «Por ahora no podemos recibir archivos; envíanos tu comprobante por WhatsApp.» | **Cambia** a «Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo.» El chat usa `CHAT_CUOTA_DIARIA` (7.6) |
| `codigos.ts:117-118` (`SOLO_PREVENTA_CANCELABLE`) | «…Para otras piezas, escríbenos por WhatsApp.» | **Cambia** a «…Para otras piezas, escríbenos.» |
| `codigos.ts:119` (`FUERA_DE_PLAZO`) | «El plazo para hacer esto ya terminó. Escríbenos por WhatsApp.» | **Cambia** a «El plazo para hacer esto ya terminó. Escríbenos y lo revisamos.» |
| `codigos.ts:73-74` (`INVENTARIO_INEXISTENTE`), `:164` (`TELEFONO_REQUERIDO`) y `:200-201` (`CAMBIO_A_SALDO`) | Nombran WhatsApp | Se quedan: salen en el panel o al comprar, no en «Mi pedido» |
| `src/app/(tienda)/pedido/[numero]/_componentes/boton-pagar-mp.tsx:29` | Mercado Pago no disponible | Se queda (Mercado Pago es fase 2) |
| `src/app/(tienda)/cuenta/_componentes/form-datos.tsx:91` | «Teléfono (WhatsApp)» | Se queda: es su teléfono |

Los cuatro códigos que cambian van sin canal porque el mismo texto sale con la tienda encendida y apagada: «Mi pedido» muestra al lado el canal que toca (el chat o, con la tienda apagada, WhatsApp).

`tests/unit/whatsapp-mi-pedido.test.ts` (nueva) fija esta lista sobre lo que pinta `VistaMiPedido`. No ve el pie (lo pone el layout) ni el ticket (`PortalImpresion` lo monta en `<body>` después de hidratar, así que no sale al pintar en el servidor):
- con `ctx.chat`, ningún enlace `wa.me`, incluido `CancelarCompra`; el único «WhatsApp» que queda es el de contra entrega (`LoQueSigue.tsx:331`);
- con `ctx.chat` nulo, todos los de hoy siguen.

### 13.3 Correos de después de la compra (decisión 18)
**La regla:**
- Si un correo invita a la clienta a escribir («escríbenos por WhatsApp»), ahora la invita a escribir un mensaje.
- Si dice cómo la tienda la va a buscar («te escribimos por WhatsApp»), se queda con WhatsApp solo cuando se acuerda una entrega en persona en Acapulco.
- Las dos alertas de seguridad se quedan con WhatsApp (abajo).
- Los datos de contacto del pie se quedan.
- Todo texto que cambia va al abogado (sección 18).

**Cuándo salen.** Todos van a la clienta y son de después de comprar. Con la tienda apagada no salen: `_encolar_aviso` los deja descartados con `'inactivo'` (`0036_pedido_confiable.sql:1131-1132`, `:1139-1140`). La única excepción es un aviso encolado con la tienda encendida y tomado después de apagarla (sección 20). Por eso los correos no necesitan dos versiones, a diferencia de «Mi pedido».

**Inventario.** En todas las filas el correo va a la clienta; la 16 va a su correo anterior y la 19 nunca sale. Los archivos son de `src/lib/avisos/plantillas/`, salvo los que dicen su ruta.

| # | Archivo:línea | Tipo de aviso (rama) | Hoy dice | Con el chat |
|---|---|---|---|---|
| 1 | `pago.ts:103-104` (`tercerRechazo`) | `recordatorio_pago` con `sin_subida` (`:123-128`); `comprobante_rechazado` sin poder subir (`:250`) | «…Escríbenos por WhatsApp antes del {fecha}; si nos escribes a tiempo…» | Cambia |
| 2 | `pago.ts:218` | `comprobante_rechazado`, `preventa_caida` (`:215-219`) | «…escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.» | Cambia |
| 3 | `pago.ts:227` | `comprobante_rechazado`, tardío sin ventana (`:224-228`) | «Si sí nos transferiste, escríbenos por WhatsApp con tu comprobante…» | Cambia |
| 4 | `pago.ts:233` | `comprobante_rechazado`, tardío sin poder subir (`:230-234`) | «Si ya nos habías transferido, escríbenos por WhatsApp antes del {fecha} con tu comprobante: …» | Cambia |
| 5 | `pago.ts:292` | `plazo_extendido`, plazo nuevo sin poder subir (`:279-294`) | «…mándanos tu comprobante por WhatsApp antes del {fecha}.» | Cambia |
| 6 | `pago.ts:330` | `cancelado_plazo`, contra entrega vencida (`:322-332`) | «Si se te pasó, escríbenos por WhatsApp antes del {fecha}…» | Cambia |
| 7 | `pago.ts:360` | `cancelado_plazo`, sin intentos (`:358-361`) | «¿Ya habías transferido? Escríbenos por WhatsApp con tu comprobante antes del {fecha}: …» | Cambia |
| 8 | `src/lib/legales/textos-checkout.ts:57-58` (`REGRESO_SIN_COSTO`) | `devolucion_rechazada`, incompleta o sin empaque (`dinero.ts:283`); también «Mi pedido» (`CancelarCompra.tsx:150`) | «Te escribimos por WhatsApp para regresarte tus piezas…» | Cambia, sin canal |
| 9 | `dinero.ts:273` | `devolucion_rechazada`, `no_procede` | «…te escribimos por WhatsApp para regresártelas…» | Cambia, sin canal |
| 10 | `componer.ts:327-330` (`BONIFICACION_33`) | `cancelado` (`estado.ts:139`), `reposicion_enviada` (`dinero.ts:327`), `reembolso_registrado` (`:367`), `credito_emitido` (`:416`) | «Pídela por correo o por WhatsApp…» (política 3.3) | Cambia con la versión del abogado |
| 11 | `dinero.ts:99-102` (`BONIFICACION_94`) | `compensacion_ofrecida` y `compensacion_recordatorio` (`:163`, `:168-169`) | Lo mismo (T&C 9.4) | Cambia con la versión del abogado |
| 12 | `pago.ts:56` | `pedido_recibido`, contra entrega | «…Te escribimos por WhatsApp para acordar la entrega.» | Se queda |
| 13 | `pago.ts:301` | `plazo_extendido`, contra entrega (`:296-303`) | Lo mismo | Se queda |
| 14 | `dinero.ts:360` | `reembolso_registrado`, en efectivo | «…Te escribimos por WhatsApp para acordar el punto y la hora.» | Se queda |
| 15 | `dinero.ts:216` | `devolucion_solicitada` | «…en el día y la hora que acordemos por WhatsApp.» (T&C 8.4) | Se queda (decide el abogado) |
| 16 | `seguridad.ts:33` | `correo_corregido`: al correo anterior, sin enlace | «Si tú no lo pediste, escríbenos por WhatsApp.» | Se queda |
| 17 | `seguridad.ts:57` | `envio_corregido` (0052), sin enlace | «…escríbenos por WhatsApp o desde Contacto.» | Se queda |
| 18 | `componer.ts:386-395` (el pie; WhatsApp en `:392`) | Todo aviso a la clienta. No lo llevan los de la tienda (`:388`), «Avísame» (`0039_avisame.sql:267-268`) ni `te_contestamos` (sección 9) | «WhatsApp: wa.me/…?text=Hola, te escribo por mi pedido SK-…» | Se queda |
| 19 | `src/lib/correo/plantillas.ts:105` | `correoConfirmacionPedido` (`:76-136`), fuera de la bandeja | «Luego envíanos tu comprobante por WhatsApp…» | Código muerto (0463a2b quitó su llamada): se borra |

**Lo que no entra en la lista:**
- En SQL no hay textos de correo con WhatsApp: `_render_aviso_pedido` solo pasa el número (`0049_preventas_avisame.sql:1850`).
- El único insert directo en `avisos`, `anunciar_enlaces_pedidos_abiertos` (`0048_postventa_dinero.sql:4580`), exige la tienda encendida (`:4592`) y no nombra WhatsApp.
- No nombran WhatsApp `correoPagoConfirmado`, `correoStockBajo`, `src/lib/correo/codigo-acceso.ts` ni `supabase/templates/*.html`.
- Los «escríbenos» y «avísanos» sin canal se quedan: `dinero.ts:201, 218, 368, 389`; `estado.ts:98, 115`; `preventa.ts:152`; `src/lib/mi-pedido/reglas.ts:111-116`; y `pago.ts:362`.

**El pie** (`componer.ts:387-395`, solo en correos a la clienta) se queda entero:
- «Pedido {numero}» (`:390`) y «Atendemos {horario}.» (`:391`) son datos.
- «WhatsApp: {wa.me}?text=…» (`:392`) es un dato de contacto, no una invitación. Lo pide el documento legal (ficha de preventa 3.6, `:503`). Es el mismo número que el teléfono legal (compuerta de `supabase/snippets/0036_activar.sql:115-133`). Es la salida cuando no hay chat. Sin un número real no sale (`src/lib/contacto.ts:16-23`).
- «Quién te vende» (`:393`, `quienTeVende` en `:367-376`) lo exige la A.5 de la LFPC.
- `c.pie` (`:394`) es la constancia de la compra.

**Cómo lleva cada correo al chat.** Cada correo tiene un solo botón. Cuando lo único que le queda a la clienta es escribirnos, el botón dice «Escribir un mensaje» (`botonChat`, sección 9): la invitada va a `${enlace}#mensajes`, el mismo `/p/<token>` de hoy con el ancla; la cuenta, a `/cuenta/mensajes?pedido=SK-…` (sin sesión, `src/lib/auth/guardia.ts:56-59` la manda a `/login?redirect=…` y conserva el `?pedido=`). En los demás correos sigue «Ver mi pedido». Llevan `botonChat`:
- `recordatorio_pago` con `sin_subida` (`pago.ts:123-128`);
- `comprobante_rechazado` cuando no pide otro comprobante: el ayudante `correo(pideOtro, …)` (`pago.ts:194-198`) lo pone cuando `pideOtro` es falso. Cubre `:216`, `:225`, `:231`, `:249` y `:250`;
- `plazo_extendido` con plazo nuevo y `sin_subida` (`:279-294`);
- `cancelado_plazo` de contra entrega con `tardio` (`:322-332`);
- `cancelado_plazo` de transferencia con `tardio`, `sin_intentos` y sin `recibido` (`:358-361`). Con `recibido`, lo primero es elegir una opción en «Mi pedido», así que se queda «Ver mi pedido».

Las filas 2 a 7 son de pedidos cancelados o vencidos: el chat no se cierra por el estado del pedido (4.2). Una prueba de integración lo fija (15.1).

**Textos nuevos.** «{fecha}» es `fechaHora(…)`. Los gemelos de «Mi pedido» (13.2) llevan la misma frase, letra por letra; si no, fallan las pruebas que comparan el correo con «Mi pedido». Dicen «captura» porque el chat solo acepta JPG, PNG o WebP: un PDF no entra.

| # | Propuesta exacta | Al abogado |
|---|---|---|
| 1 `tercerRechazo` (`pago.ts:104`; gemelo `LoQueSigue.tsx:415`) | Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del {fecha}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo. Sin fecha (`recordatorio_pago` le pasa «la fecha que ves en «Mi pedido»»), «antes del {fecha}» pasa a «antes de la fecha que ves en «Mi pedido»»: hoy sale «antes del la fecha…». Lo corrige P5·T3 con la regla de `antesDel` (`preventa.ts:17-18`). La misma regla corrige dos frases de `comprobante_rechazado` que sin fecha también dicen «antes del la fecha…» y no son filas de esta tabla: «Sube otro antes de la fecha que ves en «Mi pedido».» (`pago.ts:252`) y «Sube el comprobante del resto antes de la fecha que ves en «Mi pedido».» (`subeElResto`, `pago.ts:207`). Con fecha no cambian. | Sí. Cambia «Tercer rechazo» (§4.6, `:589`) y toca la T&C 4.5 (`:116`) |
| 2 `pago.ts:218` | Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero. | Sí, texto nuevo |
| 3 `pago.ts:227` | Si sí nos transferiste, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero. | Sí, texto nuevo |
| 4 `pago.ts:233` (gemelo `LoQueSigue.tsx:406`) | Si ya nos habías transferido, escríbenos un mensaje antes del {fecha} con una captura de tu comprobante: {lo que sigue} | Sí, texto nuevo |
| 5 `pago.ts:292` | Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes del {fecha}. Sin fecha (`vence` nulo), «antes del {fecha}» pasa a «antes de la fecha que ves en «Mi pedido»»: hoy sale «antes del la fecha…». Lo corrige P5·T3 con la misma regla de la fila 1, que también cubre «Sube otro» y «Sube el comprobante del resto» de `comprobante_rechazado`. | Sí (el código ya dice «va al abogado», `:290`) |
| 6 `pago.ts:330` (gemelo `LoQueSigue.tsx:201`) | Si se te pasó, escríbenos un mensaje antes del {fecha}: si las piezas siguen disponibles, coordinamos la entrega. | Sí. Cabe en la T&C 5.5 (`:143`), que dice «escríbenos» sin canal |
| 7 `pago.ts:360` | ¿Ya habías transferido? Escríbenos un mensaje con una captura de tu comprobante antes del {fecha}: {lo que sigue} | Sí. «Cancelado por plazo» (§4.6, `:590`) no tiene esta variante |
| 8 `REGRESO_SIN_COSTO` | Te escribimos para regresarte tus piezas sin costo para ti. | Sí, texto nuevo |
| 9 `dinero.ts:273` | Si ya nos mandaste tus piezas, te escribimos para regresártelas sin costo para ti. | Sí, texto nuevo |
| 10 y 11 `BONIFICACION_33` y `BONIFICACION_94` | Pídela con un mensaje desde «Mi pedido», por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días. | Sí. Esperan su versión: copian sin parafrasear la política 3.3 (`:384`) y la T&C 9.4 (`:245`) (R12) |

- **Filas 1 a 9: cambian en este PR**, con sus gemelos de 13.2, y también el comentario de `pago.ts:289` («lo manda por WhatsApp»). El abogado las revisa antes de encender.
- **Filas 8 y 9 van sin canal.** La tienda escribe por donde pueda: por el chat (puede escribir primero, 5.5), por WhatsApp o por correo. Con paquetería el teléfono es opcional (`0046_checkout_precios_saldo.sql:123`), así que «por WhatsApp» a veces no se podría cumplir. La 8 además sale en «Mi pedido».
- **Filas 10 y 11 no cambian en este PR.** Cambian juntas con `src/lib/legales/politica-fase3.ts:76` y con los T&C publicados cuando el abogado dé su versión, en un PR aparte y **antes de encender** (16.12). Así se cumple la decisión 18 sin parafrasear la política (R12). La propuesta suma el chat sin quitarle canales a un derecho del consumidor.
  - Esos correos no llevan `botonChat`: su botón sigue en «Ver mi pedido». Lo que sigue en ellos es otra cosa (elegir en «Mi pedido», ver su reembolso o su saldo), y la bonificación es un renglón más, que ya dirá «con un mensaje desde «Mi pedido»».
- **«Nos escribiste a tiempo».** Un mensaje del chat a tiempo cuenta (decisión 18). La marca sigue manual: la pone la persona con la hora del mensaje en «Me escribió a tiempo» (`src/app/panel/validacion-pagos/_componentes/acciones-esperando.tsx:61-79`; campo «Fecha y hora de su mensaje» en `:104`; botón en `:139`). Con la 0054, «Elegir su mensaje» la llena sin teclear (17.4). Automatizar la marca sería una regla de dinero nueva: queda fuera (sección 19).
- **Un comprobante mandado por el chat** lo adjunta la tienda con `adjuntar_comprobante_panel` (`0047_pagos_comprobantes.sql:1417`). La línea bajo las fotos lo explica (4.3).

**Los que se quedan con WhatsApp:**
- **Contra entrega** (`pago.ts:56`, `:301`): la T&C 5.3 (`:139`) dice que la entrega se coordina por WhatsApp, y §4.6 «Contra entrega» (`:591`) es literal (R12). Con la tienda encendida, el WhatsApp es obligatorio en contra entrega (`0046_checkout_precios_saldo.sql:193-201`). Su gemelo `LoQueSigue.tsx:331` también se queda. Es coordinación en tiempo real, en Acapulco.
- **Reembolso en efectivo** (`dinero.ts:360`): solo existe en compras contra entrega (`0036:2645-2647`, `0048:907-909`, `0049:3279-3281`). Las mismas razones.
- **Devolución en persona** (`dinero.ts:216`): copia la T&C 8.4 (`:222`) y la política 1.4 (`:354`). Cambia solo si el abogado la cambia.
- **Alertas de seguridad** (`seguridad.ts:33`, `:57`): no llevan enlace (`procesar.ts:28`). `correo_corregido` va al correo anterior, que ya no abre el pedido ni su chat. En `envio_corregido`, quien pidió el cambio pudo hacerlo desde ese mismo chat, con el enlace. Una alerta necesita un canal aparte y rápido.
- **El pie** (`componer.ts:392`): es un dato de contacto.

Las pruebas de estos correos están en 15.1 y 15.2.

## 14. Respaldo
**El respaldo diario (GitHub Actions):**
- `scripts/respaldar-archivos.mjs:35`: `DEPOSITOS` suma `"mensajes"` y quedan cinco.
- Cambian también los textos que dicen «4» o «cuatro»: `respaldar-archivos.mjs:11`; `.github/workflows/respaldo-diario.yml:3-4` y `:114`; `docs/runbooks/respaldo.md:19-20`, `:48` y `:63`; `tests/unit/respaldo-workflow.test.ts:127-128`, `:167` y `:372`.
- **Si un depósito de la lista no existe en el origen, el respaldo falla** («el depósito «mensajes» no existe en el origen», `respaldar-archivos.mjs:216-218`). Ese paso va antes de «Armar» y «Subir» (`respaldo-diario.yml:114-140`): ese día no se guarda nada, ni la base. Por eso el código se fusiona **después** de aplicar la 0053 (sección 16).
- **Entre la 0053 y el merge** (minutos, o días si la cadena se corta), el respaldo corre con el código de `main`: las Actions programadas usan la rama principal. Copia cuatro depósitos y funciona igual; `mensajes` ya existe, vacío, y no se lista.
- `tests/integracion/respaldar-archivos.test.ts` (el arnés) siembra también un archivo en `mensajes` y revisa que vuelva igual.
- **Restaurar.** `restaurar` solo revisa los depósitos que traen archivos en el inventario (`respaldar-archivos.mjs:395-401`). Un respaldo de antes del chat se restaura igual con el código nuevo. Uno con fotos del chat pide que el destino ya tenga el depósito, que trae el volcado de la base (`storage.buckets`). La prueba semanal (`.github/workflows/probar-restauracion.yml:102-109`) usa el mismo script.
- **Las tres tablas** van en el volcado de siempre. Las políticas de `storage` salen solas (`scripts/respaldo/consulta-extras.sql:20` y `:30`).
- **Lo borrado** a los 12 meses (decisión 17) sigue hasta 90 días en las copias (`respaldo-diario.yml:8` y `:161-166`, `limpiar --dias 90`). Lo dice el Aviso (sección 18).

**El respaldo de la cadena** (el que corre el usuario antes de aplicar):
- `chat.sh` respalda cinco depósitos: los cuatro de `mejoras-panel.sh:24` más `mensajes`.
- Usa la copia fijada de `scripts/respaldar-comprobantes.mjs` en `.superpowers/prod/chat/`. El script no cambia: ya lee `BUCKETS` (`:37-39`; sin él, solo `comprobantes` y `reembolsos`, `:22-24`).
- El primer día `mensajes` todavía no existe: el script avisa «Bucket 'mensajes' no existe todavía: se omite.» (`respaldar-comprobantes.mjs:89-95`), y `lib-prod.sh` guarda esa línea en su registro (`:509`) y la acepta (`:515-519`).
- Si la cadena sigue otro día, el respaldo se repite y ya lista `mensajes`, vacío.

**La copia fijada de restaurar.** `restaurar-respaldo.sh` usa la copia de `respaldar-archivos.mjs` en `.superpowers/prod/respaldo/`; hoy es igual a la de la rama. Sigue sirviendo después del merge, porque lee el inventario y no `DEPOSITOS`. Aun así, tras el merge se vuelve a fijar con `fijar-respaldo.py fijar` y se repite `probar-restaurar-respaldo.sh`, para que quede igual a la de `main`.

**La 0054 no cambia nada del respaldo.**

## 15. Pruebas
Todo corre en la pila local; los correos se leen en Mailpit (`tests/helpers/mailpit.ts`) y nunca salen de verdad.

### 15.1 Por tipo
- **Unitarias** (`tests/unit/`):
  - `chat-reglas.test.ts`: la normalización (CRLF, `\r` suelto, C0 y C1, `\u0000`, y NBSP, U+3000, ZWSP y BOM en las orillas; la ZWJ intacta); `largoChat` (U+1F600 cuenta 1; 2,000 emojis pasan); `revisarMensaje` y `puedeEnviar` (con solo fotos sí; vacío sin fotos no); `BORRADORES`; `hrefConBorrador` da `/pedido/SK-01023?escribir=cancelar#mensajes` y `/cuenta/mensajes?pedido=SK-01023&escribir=cancelar`; `notaDeMensaje` con un texto de 2,000 caracteres sale de 500 puntos de código con todo y prefijo, y con un emoji justo en el corte no lo parte.
  - `chat-burbuja.test.ts`: una dirección web sale como texto, sin `<a>`; ningún archivo de `src/components/chat` usa `dangerouslySetInnerHTML`; la clienta ve «Saskesita» y nunca el nombre del personal; un mensaje con solo fotos no pinta un párrafo vacío y dice «2 fotos» a los lectores de pantalla.
  - `reducir-foto.test.ts`: con `siempre`, siempre JPEG de 2000 px o menos; el comprobante, como hoy.
  - `menu-panel.test.ts`: «Mensajes» en «Más» para administradora y auxiliar; el almacén no lo tiene (cambian `:16` y `:38-42`).
  - `hoy-tareas.test.ts`: la tarjeta nueva y «el más viejo lleva 5 h»; el caso más viejo enlaza a `/panel/mensajes/<id>` para la administradora y para la auxiliar; los casos de pedido y de producto siguen como hoy.
  - `plantillas-avisos.test.ts`: los dos tipos nuevos sin texto ni fotos y con sus asuntos. `componer`: con `botonChat` y enlace, el botón es `${ENLACE}#mensajes`; con `con_cuenta`, `/cuenta/mensajes?pedido=SK-01023` y el HTML no trae `/p/`; para la tienda y sin enlace, nada cambia; en los demás correos a la clienta, el pie conserva su WhatsApp. Las frases nuevas en `:470` (contra entrega vencida), `:742` (`REGRESO_SIN_COSTO`), `:773` (`no_procede`) y `:1284-1294` (plazo nuevo sin poder subir; `:1298-1300` sigue igual). `LINEA_94` (`:506-509`), `LINEA_33` (`:577-580`) y `BONIFICACION` (`:791-794`) cambian solo con la versión del abogado.
  - `plantillas-pago.test.ts`: la frase nueva en `:107`, `:141`, `:188`, `:210`, `:223`, `:235`, `:244`, `:255`, `:291`, `:332`, `:406` y `:464`, y los títulos de `:399` y `:460`. `botonChat` es «Escribir un mensaje» en las cinco ramas de 13.3 y no aparece en las demás (por ejemplo, con `pideOtro` verdadero o en `pedido_recibido` de contra entrega).
  - `lo-que-sigue-pago.test.ts` (compara el correo con «Mi pedido»): la frase nueva en `:59-60`, `:322`, `:334` y `:417`; en `:94`, un `ctx` con `chat` (el de hoy se queda para la tienda apagada); en `:124-130` y `:697-712`, el título y el `href` del chat en vez de `wa.me`; en `:370-372`, `escribeMiPedido` busca «escríbenos un mensaje». `tercerRechazoMiPedido` (`:392-393`) no cambia. El archivo tiene más líneas que cambian que las listadas aquí: las cubre P3·T8.
  - `lo-que-sigue-acciones.test.ts`: `REGRESO_SIN_COSTO` nuevo (`:434`); `CancelarCompra` con `chat` no pinta `wa.me` (17.7); sin `chat`, `:120-152` y `:691` siguen igual.
  - `correo-plantillas-enlace.test.ts`: se borra el caso de `correoConfirmacionPedido` (`:22-28`), con su nombre en el import de `:7` y sus datos de `:8-19`. El de `correoPagoConfirmado` (`:29-33`) se queda.
  - `whatsapp-mi-pedido.test.ts` (nueva): la lista de 13.1 y 13.2, sobre lo que pinta `VistaMiPedido` (13.2).
  - `whatsapp-correos.test.ts` (nueva), como la anterior: lee `src/lib/avisos/plantillas/*.ts` y `REGRESO_SIN_COSTO`, quita las frases de una lista blanca (las filas 10 a 18 de 13.3) y falla si queda «WhatsApp» dentro de un texto.
  - `elegir-mensaje.test.ts` (nueva), `pedido-detalle.test.ts` y `panel-vistas.test.ts`: 17.8.
  - `respaldo-workflow.test.ts`: cinco depósitos.
  - `errores-codigos-sql.test.ts`: corre sola sobre las migraciones desde la 0036 y exige el texto de cada código nuevo.
  - `rpc-revocadas.test.ts`: la prueba nueva de 7.4.
- **Contrato** (`tests/contract/`):
  - `acciones-chat.test.ts`: `exigirMismoOrigen`; `limitePorIp` falla cerrado; argumentos de cada RPC; token de la cookie con `numero`; sin sesión y sin `numero`, `SIN_ACCESO`; manda el texto normalizado y no rechaza el vacío; `prepararFotoAction` firma la ruta que regresa la base, sin armarla.
  - `acciones-chat-panel.test.ts`: el rol se revisa antes del service role.
  - `chat-foto-ruta.test.ts`: 302 firmado por 120 s con `no-store`; 404 sin acceso; la de la cuenta sin sesión.
  - `cron-jobs.test.ts`: `liberar-reservas` llama a `fotos_mensajes_por_borrar` con `p_tope: 1000` antes de `liberar_reservas_vencidas`; con 250 rutas hace 3 llamadas a `remove` del depósito `mensajes`; con la alerta no borra; un fallo avisa y no tumba lo demás; si `liberar_reservas_vencidas` falla, el borrado ya corrió.
  - `avisos-procesar.test.ts`: `te_contestamos` de invitada da `/p/<token>#mensajes` y el de cuenta, `/cuenta/mensajes`; `recordatorio_pago` con `sin_subida` da `/p/<token>#mensajes` y, con `con_cuenta`, `/cuenta/mensajes?pedido=…`. `:131-150` y `:229-232` no cambian.
  - `acciones-detalle.test.ts` y `acciones-devoluciones.test.ts`: 17.8.
- **RLS** (`tests/rls/chat.test.ts`):
  - anon y una clienta con sesión no leen ni escriben ninguna de las tres tablas, ni ejecutan las funciones de la clienta (solo service role);
  - el almacén recibe `ROL_INSUFICIENTE` y 0 filas; la administradora y la auxiliar leen;
  - el service role tampoco escribe directo por PostgREST;
  - en el depósito `mensajes` la clienta no lista, no lee y no sube; el personal firma; nadie borra salvo el service role por la API.
  - Las internas las cubre sola `tests/rls/funciones-servidor.test.ts` (las que empiezan con `_`). `tests/rls/constancia-chat.test.ts`: 17.8.
- **Integración** (`tests/integracion/`):
  - `chat.test.ts`:
    - acceso por token y por sesión; `CHAT_EN_TU_CUENTA`; marcar un pedido ajeno;
    - con la tienda apagada, las seis de la clienta y las cuatro de 7.2 que escriben (`enviar_mensaje_panel`, `abrir_conversacion_panel`, `autorizar_foto_panel` y `registrar_foto_panel`) dan `CHAT_NO_DISPONIBLE`; `marcar_leida_panel`, `resolver_conversacion_panel` y las lecturas del panel funcionan;
    - dos conexiones crean a la vez la conversación de una cuenta, y otras dos la de un pedido de invitada: en cada caso las dos reciben la misma y ninguna da error. Se prueba con la interna (`_chat_conversacion_clienta`, que crea con `_chat_crear_conversacion`), para la cuenta y para la invitada: la tienda local sigue apagada (G6 del contrato);
    - solo fotos pasa, de la clienta y del panel, y guarda `texto = ''`; vacío sin fotos y solo espacios dan `CHAT_MENSAJE_VACIO`; 2,001 caracteres da `CHAT_TEXTO_LARGO` y 2,000 emojis pasan;
    - una foto de otra conversación, del otro lado, ya mandada, sin confirmar, de más de 24 h o repetida da `CHAT_FOTO_VENCIDA` y no inserta nada; confirmar una ruta que no se autorizó también da `CHAT_FOTO_VENCIDA`;
    - el CHECK rechaza `' hola'` y `E'a\rb'` insertados directo;
    - rondas (también con solo fotos), leído y `p_visto_hasta`; resuelta y reabierta; un mensaje no se puede cambiar;
    - `ultimo_mensaje_en` y orden de la bandeja; búsqueda por nombre, correo y número;
    - una invitada puede escribir en un pedido cancelado;
    - el render de un pedido de cuenta trae `con_cuenta: true` y el de invitada, `false`.
  - `chat-texto-gemela.test.ts` (nueva): la misma tabla de casos en TS y en `public._chat_texto` con `char_length`.
  - `chat-limites.test.ts`: el mensaje 21 en 10 minutos da `CHAT_ESPERA` y el contador queda guardado; 3 fotos por mensaje y 50 vivas (dos autorizaciones con 49 vivas: la segunda se rechaza al autorizar); `CHAT_CUOTA_DIARIA` con la foto 201 del día y, por los MB, con la autorización 31 después de 30 sin confirmar (5 MB cada una); una foto confirmada cuenta su tamaño real.
  - `chat-avisos.test.ts`: un aviso por ronda, con `enviar_desde` de 15 minutos; si se lee antes, se descarta con `'premisa'`, y también si se borró el mensaje o la conversación; si no, se envía a Mailpit sin el texto; el de la tienda va a «Correos de la tienda» o, si está vacío, a las administradoras activas; en una conversación que abrió la tienda, sin mensajes de la clienta, el correo a la clienta lleva el texto que decida el usuario (sección 9).
  - `chat-conservacion.test.ts`, como `mantenimiento-purgas.test.ts:43-45`: `enTransaccion`, `repeatable read` y una primera corrida para limpiar. Siembra con `insert` directo como postgres y fechas explícitas. Nunca corre el mantenimiento con `session_replication_role = replica`, que apaga las cascadas (si se usa, vuelve a `origin` antes, como `alertas-panel.test.ts:71-78`). Casos:
    1. un mensaje de 12 meses + 1 día con 2 fotos y otro de 12 meses − 1 día: solo se va el viejo (`chat_mensajes 1`, `chat_fotos 2`, `chat_recalculadas 1`);
    2. una conversación con todo viejo se borra;
    3. todo viejo pero con una foto pendiente de 1 h: sigue, con marcas nulas, y se va en otra corrida;
    4. vacías de 8 días (se va), de 6 días (se queda) y de 8 días con una foto pendiente de 1 h (se queda);
    5. pendientes de 25 h, confirmadas o solo autorizadas (se van), y de 23 h (se quedan), y una foto mandada de 25 h (se queda);
    6. mensajes de la clienta de 13 y 11 meses que la tienda nunca leyó: `tienda_sin_leer_desde` y `esperando_desde` pasan al de 11 meses, y `tienda_leyo_hasta` no cambia;
    7. lo mismo del lado de la clienta;
    8. si el único sin leer era el viejo, la marca queda nula y no se encola aviso;
    9. 50 vivas con 10 de un mensaje viejo: antes `CHAT_FOTOS_TOPE`, después `ok`;
    10. un acceso vencido hace 181 días: el mensaje queda con `acceso_id` nulo, sin `MENSAJE_INMUTABLE`;
    11. una segunda corrida da 0 en todo, y C1 a C6 (15.3) quedan vacías.
    Además, `fotos_mensajes_por_borrar` respeta las 24 h y el tope.
  - `mantenimiento-purgas.test.ts:141` y `:191` comparan el `jsonb` completo con `toEqual`: suman las seis llaves nuevas y, con su regla de una fila a cada lado del límite, siembran un mensaje a cada lado de los 12 meses, una foto pendiente a cada lado de las 24 h y una conversación vacía a cada lado de los 7 días.
  - `chat-fotos.test.ts`: bytes que no son lo que dicen; ruta de otra conversación; sha256.
  - Además: `tareas-hoy*.test.ts` (sección 11), las de la cadena (16.10) y las de la 0054 (17.8).
- **Axe:** cada pantalla nueva pasa axe dentro de su spec E2E: «Mi cuenta → Mensajes», la sección de «Mi pedido», la bandeja, la conversación, el visor de fotos y los formularios con «¿Cuál mensaje?».

### 15.2 Recorridos E2E (Playwright, con la tienda encendida en la base local)
1. **`tests/chat-clienta.encendido.spec.ts`** (con cuenta):
   - Ana abre su pedido SK-01023 y pulsa «Escríbenos sobre este pedido».
   - Escribe y adjunta una foto. En otro mensaje manda solo una foto: «Enviar» se habilita sin texto.
   - La dueña ve «Mensajes (1)» y el mensaje marcado «Sobre el pedido SK-01023», con la foto. El menú se comprueba por su nombre accesible, «Mensajes, N sin leer» (`src/app/panel/_componentes/nav-panel.tsx`), con N igual al conteo de la base hecho en el mismo intento.
   - La dueña contesta. Ana lo ve firmado «Saskesita» en menos de 15 s, sin recargar.
   - En otra prueba Ana no lo lee: la prueba adelanta el `enviar_desde` del aviso en la base local, y le llega a Mailpit «Saskesita te contestó» sin el texto, y solo uno aunque la tienda mande tres.
   - «Correos de la tienda» apunta a una dirección de la corrida, y `apagarTienda()` la regresa.
2. **`tests/chat-invitada.encendido.spec.ts`** (sin cuenta):
   - Entra por `/p/<token>`, escribe en «Mensajes con la tienda» y la tienda contesta.
   - Su enlace vence: recupera uno nuevo y ve la misma conversación. La E2E lo recupera con `tokenDe(pedidoId)` (`tests/helpers/pedido-confiable.ts:397`), que emite un acceso nuevo, en vez de pasar por la pantalla de `/pedido/recuperar`.
   - Con el correo «Saskesita te contestó», el botón la lleva a `#mensajes`.
3. **`tests/chat-panel.encendido.spec.ts`:**
   - La dueña escribe primero desde el pedido («Escribirle a la clienta») y desde la ficha.
   - La auxiliar contesta y el panel dice «contestó» con su nombre.
   - La tienda manda solo una foto y la bandeja dice «Foto».
   - El almacén no ve «Mensajes» y `/panel/mensajes` lo manda a `/panel`.
   - Filtros, orden y búsqueda de la bandeja; «Marcar como resuelta» y reabrir.
   - La tarjeta de «Hoy» y su «Ver».
   - Abrir antes de 15 min evita el correo a la tienda.
   - «Correos de la tienda» apunta a una dirección de la corrida, y `apagarTienda()` la regresa.
4. **`tests/chat-movil.encendido-movil.spec.ts`** (iPhone 13, WebKit, como `tests/subida-celular.encendido-movil.spec.ts:1-11`):
   - Una foto de 4032×3024 de más de 5 MB se sube reducida a 2000 px y sin datos GPS.
   - Solo una foto desde el carrete, sin texto.
   - Un archivo HEIC que el navegador no abre da `CHAT_FOTO_INVALIDA`.
   - La caja y el visor se usan con el dedo.
5. **`tests/chat-whatsapp.encendido.spec.ts`:**
   - En «Mi pedido» y «Mi cuenta», dentro de `main#contenido`, los botones de 13.1 y 13.2 llevan al chat, también en `CancelarCompra`, y no queda ningún enlace `wa.me`. El pie está fuera de `main` y el ticket va en `<body>`: conservan su WhatsApp (excepciones de la decisión 15).
   - El «escríbenos un mensaje» de `CancelarCompra` abre la caja con «Quiero cancelar mi pedido SK-…», en el enlace y en la cuenta (7.4).
   - Después del tercer rechazo, el correo en Mailpit dice «Escríbenos un mensaje» y su botón abre «Mi pedido» en `#mensajes`.
   - Producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp.
   - Con la tienda apagada, los botones y enlaces de WhatsApp siguen como hoy.
6. **`tests/constancia-chat.encendido.spec.ts`:** 17.8.

**E2E que cambian por los textos de 13.2 y 13.3:**
- `tests/postventa-correos.encendido.spec.ts:525` (correo en Mailpit) y `:535` («Mi pedido»): el `REGRESO_SIN_COSTO` nuevo.
- `tests/procesos-automaticos.encendido.spec.ts:226`: «Mi pedido» con la frase de la contra entrega vencida.
- `tests/compra-topes.dinero.spec.ts`: `:117` y `:144` (el tercer rechazo en «Mi pedido»); `:124-129` (el enlace «Escribir un mensaje» a `#mensajes`); `:94` y `:197` (los textos nuevos de `LIMITE_COMPROBANTES` y `CUOTA_DIARIA`).
- No cambian: `plantillas-avisos.test.ts:293` y `tests/corregir-envio.encendido.spec.ts:103` (`envio_corregido`); `plantillas-avisos.test.ts:449`, `tests/compra-enlaces.encendido.spec.ts:160` y `tests/compra-recorrido.dinero.spec.ts:330` (contra entrega); `tests/postventa-correos.encendido.spec.ts:484` (T&C 8.4); `tests/checkout-legal.encendido.spec.ts:205` y `tests/puntos-entrega.dinero.spec.ts:122` (antes de comprar); `tests/fixtures/render-aviso.ts` (`con_cuenta` es opcional).

### 15.3 Matriz R15, invariantes y simulación
- **Matriz:** `.superpowers/scripts/matriz/cierre-chat.py` (re-ejecutable, con `--escribir`, como `cierre-buscador-0051.py`) suma lo siguiente a `.superpowers/reorganizacion/inventario-flujos-2026-12-16.json`:
  - en el área de faltantes, el flujo **FX-17 «Chat entre clientas y la tienda»** (hoy los flujos van de FX-01 a FX-16). Si al construir ya está ocupado, el script toma el siguiente número libre y lo imprime. Sus pasos: escribir con cuenta, desde un pedido, como invitada, fotos, solo fotos, enlace vencido, bandeja, contestar, resolver, la tienda primero, correos de 15 minutos, correos de después de la compra, constancia por mensaje, límites, «Hoy», borrado a los 12 meses, respaldo y WhatsApp;
  - el flujo siguiente, **«0053 y 0054 a producción»**;
  - pasos en `PANT-CUENTA`, `PANT-CHECKOUT-PEDIDO` y `PANT-PANEL`.
  Al final, `verificar-referencias.py` debe quedar en 0.
- **Invariantes del chat:** archivo aparte, `supabase/snippets/invariantes_chat.sql`, que `tests/helpers/invariantes.ts` lee con `violacionesChat()`. No van en `supabase/snippets/invariantes_pedido_confiable.sql` (`tests/helpers/invariantes.ts:20`): su huella está fijada en `.superpowers/prod/0036/ORIGEN.txt` y en las `HUELLAS` de `aplicar-0036.sh:35`, que lo verifica y lo corre (`:506-508`), y fallaría en una base sin la 0053. Cada una lista lo que la rompe:
  - **C1:** un mensaje con `texto = ''` sin ninguna foto.
  - **C2:** más de 50 fotos vivas en una conversación.
  - **C3:** `ultimo_mensaje_en` o `ultimo_autor` distintos de los del último mensaje (con `left join lateral (… order by m.id desc limit 1)` y dos `is distinct from`).
  - **C4:** `*_sin_leer_desde is distinct from _chat_sin_leer_desde(…)`.
  - **C5:** `esperando_desde` no nulo y alguna de estas: la conversación no está abierta, el último mensaje no es de la clienta, o no existe un mensaje de la clienta con `creado_en = esperando_desde`.
  - **C6:** un mensaje con `creado_en < now() - interval '12 months 2 days'` (dos días de holgura, porque el cron corre una vez al día).
- **Simulación:** no va en este PR. En este PR, C1 a C6 entran en `invariantesDelDia` (`tests/helpers/simulacion-bd.ts`), así que `simulacion-mes.test.ts` las revisa cada día. La simulación de 10,000 operaciones de toda la tienda web, que el usuario pidió para después del chat, incluye mensajes de clientas y del personal, fotos, mensajes de solo fotos, lecturas y resoluciones. Siembra algunos mensajes de hace 13 meses antes de llamar a `mantenimiento_diario` (`tests/helpers/simulacion-bd.ts:161`). Además de C1 a C6, revisa:
  - una clienta nunca ve la conversación de otra;
  - cada ronda sin leer de más de 15 minutos tiene exactamente un aviso;
  - no hay fotos sin fila después del borrado.

## 16. Producción

### 16.1 Punto de partida (2026-12-28)
- Producción está en la 0052, con la tienda apagada y sin clientas. La 0051 se aplicó el 26-12 y la 0052 el 28-12 (marcas `0051-verificada` y `0052-verificada` en `.superpowers/estado/`).
- El #126 ya está fusionado y publicado (marca `mejoras-panel-publicada`). `feat/chat` sale de ese merge.
- **Un solo PR con dos migraciones:** la **0053** (el chat) y la **0054** (el mensaje como constancia, sección 17). Las dos se aplican antes del merge, en orden, con una sola cadena.

### 16.2 Orden
1. **Claude corre los ensayos locales** (16.9). El usuario no los corre.
2. **Claude revisa la cabeza del PR.** Corre `node .superpowers/scripts/cadena/fijar.mjs revisar` y, si sale bien, escribe `<N>|feat/chat|<sha>` en `.superpowers/estado/cadena-revisada.txt`. Así el SQL de esa cabeza es el mismo de las copias fijadas.
3. **El usuario corre `bash .superpowers/scripts/chat.sh`.** En una sola corrida:
   - candados;
   - revisa el PR antes de tocar la base;
   - respaldo de la cadena;
   - 0053: respaldo, previas, aplicar y verificar;
   - 0054: lo mismo;
   - FUSIONAR (`gh pr ready` y `gh pr merge --merge --match-head-commit`);
   - espera a Vercel y a `/api/health`;
   - pone la marca `chat-publicada`.
4. Las clientas no ven el chat hasta la Etapa B (16.12).

### 16.3 Los dos órdenes: primero el SQL
- **Código nuevo sin la 0053:** el layout del panel consultaría `conversaciones`, que no existe, y el respaldo diario se caería entero (sección 14).
- **Código nuevo sin la 0054:** `mensajes_para_constancia_panel` no existe, la lista de mensajes da `[]` y el panel no ofrece «Por mensaje en la tienda web» (17.6). Además, la pestaña «Devoluciones» no carga, porque lee `devoluciones.mensaje_id`, que todavía no existe. Por eso la cadena aplica primero el SQL, y para revertir va primero el código y luego la 0054. Si llegara un `chat:…`, la base de antes lo rechaza (`MOTIVO_INVALIDO` o `CONSTANCIA_REQUERIDA`) o hace lo mismo que sin constancia; no se mueve dinero (17.2).
- **SQL nuevo con código viejo: no cambia nada.**
  - Con la tienda apagada, las funciones de la clienta y las del panel que escriben responden `CHAT_NO_DISPONIBLE` (7.1, 7.2).
  - `tareas_hoy` trae una cola de más, que el panel de hoy ignora: `armarTarjetas` solo pinta las de `TARJETAS` (`src/lib/hoy/tareas.ts:313-337`) y `src/lib/datos/hoy.ts:14` no valida las claves.
  - `mantenimiento_diario` regresa ceros de más.
  - Las cinco funciones de dinero aceptan lo mismo que antes y guardan la misma constancia. La única diferencia: `cancelar_por_clienta_panel` deja una fila `CANCELAR_POR_CLIENTA`, que el panel viejo mostraría como «pedidos · CANCELAR_POR_CLIENTA». Con la tienda apagada y sin clientas, no pasa.
- **Si Vercel falla al publicar**, queda el SQL nuevo con el código de antes: un estado seguro. El script se detiene y dice qué hacer.
- **La reversa va al revés:** primero el código (Revert del PR y esperar a Vercel), después la 0054 y al final la 0053. Se pide un solo LISTO para todo (`lib-cadena.sh:202-210`). Si la reversa deja fotos en `mensajes` (la tienda ya estuvo encendida), la reversa no las borra, pero el respaldo diario del código revertido ya no las copia.

### 16.4 Si la cadena se corre en dos días distintos
Cómo funciona hoy `mejoras-panel.sh`, que `chat.sh` copia:
- `migracion()` (`mejoras-panel.sh:66-78`) salta lo que ya está verificado. Si una migración quedó aplicada sin verificar, solo la verifica.
- Si no está aplicada, pide respaldo y previas **del mismo día** (`lib-prod.sh:630-633` y `:674-676`).
- El respaldo de la cadena se hace una vez por día mientras falte aplicar alguna migración (`mejoras-panel.sh:81-92`, `:255-257`, `:305`). Si ya están todas verificadas, no se conecta a la base (`:258-259`).
- El «día» es la fecha de la Mac (`de_hoy`, `:49`).

| Caso | Qué pasa al otro día |
|---|---|
| Se cortó después de la 0053 (por ejemplo, ALTO en las previas de la 0054) | Repite el respaldo de la cadena (ya trae `mensajes`, vacío). Salta la 0053. Hace respaldo y previas de la 0054 y la aplica. Después fusiona. |
| La 0053 quedó aplicada y su verificación dio ALTO | Solo verifica (no vuelve a aplicar), después de que Claude revise el informe. |
| El SQL quedó listo y falló el merge (CI en rojo, PR no MERGEABLE, Vercel lento) | No se conecta a la base. Revisa el PR y lo fusiona. |
| Cambió la cabeza del PR | `revisar_pr` da ALTO hasta que Claude revise la nueva cabeza y reemplace su línea. **El archivo de una migración ya aplicada no se toca:** un arreglo de la 0053 va en una 0055. La 0054, si aún no se aplicó, se vuelve a fijar. |
| Otro PR se fusiona en `main` en medio | Si GitHub exige la rama al día, cambia la cabeza (caso anterior). Mejor no fusionar nada más entre el SQL y el merge del chat. |
| Pasa la medianoche durante la corrida | Da dos vueltas (`mejoras-panel.sh:66-78`). |

Mientras tanto, producción queda con el SQL nuevo y el código viejo: un estado seguro (16.3). Ya pasó: la 0051 se aplicó el 26-12, las previas de la 0052 fallaron ese día y se corrieron bien el 28-12 (en `~/respaldos-saskesita` hay dos respaldos de la cadena, 20261226-1722 y 20261228-1014).

### 16.5 Migración `supabase/migrations/0053_chat.sql`
- **Cabecera** como la de la 0052 (`0052_corregir_envio.sql:1-24`): qué cambia, que `version_esquema()` sigue en 36, que se puede correr dos veces, y dónde están la reversa y la guía.
- **Al empezar:** `begin; set local lock_timeout = '5s'; set local statement_timeout = '60s';`. Si sale un `lock_timeout`, no cambió nada y se vuelve a correr.
- **Guarda:**
  - `GUARDA_0053` si falta `es_personal`, `_encolar_aviso`, `_acceso_pedido`, `consumir_rate_limit`, `_solo_servidor` o `extensions.unaccent(regdictionary,text)` con su diccionario (para la búsqueda de 5.3, como la guarda de la 0051, `0051_buscador_panel.sql:70-76`). De `consumir_rate_limit` solo se revisa que exista, nunca su md5 (16.11).
  - «Falta la 0052 (corregir_envio_pedido): aplícala antes» si `to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)')` es nulo, como la 0052 pide la 0051 (`0052:40-42`).
  - `GUARDA_0053` si alguna de las cuatro funciones que se redefinen no es la esperada: `tareas_hoy` debe contener `_enviados_sin_entregar()` (solo la de la 0051 en adelante), `mantenimiento_diario` debe contener `rate_limits` (la de la 0046), y `_premisa_aviso` y `_render_aviso` deben contener `avisame_disponible` (las de la 0039, `0039_avisame.sql:227` y `:245`).
  Como la 0051 (`0051_buscador_panel.sql:57-88`), la guarda revisa contenido y no huellas, para que la 0053 se pueda correr dos veces.
- **Secciones:**
  - §1 tablas, índices (con `idx_mensajes_creado_en` e `idx_mensajes_acceso`), disparador y RLS;
  - §2 depósito (`on conflict (id) do update`) y su política (`drop policy if exists` antes);
  - §3 internas;
  - §4 de la clienta;
  - §5 del personal;
  - §6 `fotos_mensajes_por_borrar`;
  - §7 `_premisa_aviso` y `_render_aviso`;
  - §8 `mantenimiento_diario`;
  - §9 `tareas_hoy`;
  - permisos, `notify pgrst, 'reload schema'` y `commit`.
- **Las cuatro redefinidas** vuelven a dar sus permisos de hoy: `tareas_hoy`, a `authenticated` y `service_role`; `mantenimiento_diario`, `_premisa_aviso` y `_render_aviso`, a nadie (lo comprobé en la base local).

### 16.6 Runbook §0053
Va en `docs/runbooks/antes-de-encender.md`, después de §0052 (`:2654`) y antes de «Etapa B · lo que falta para encender» (`:2840`). Tiene las partes de §0052: Qué hace, Previas, Aplicar, Verificación, Reversa, Ensayo en local y Textos nuevos para el abogado.
- **Qué hace:** tablas, depósito, funciones (16 que se llaman desde fuera, 7 internas contando la del disparador, y 4 redefinidas), los dos órdenes y que no hay datos que migrar. Avisa que la huella de §0046 (`:697`, «5. Huella por función») deja de valer para `mantenimiento_diario`, y la de §0051 (`:2569`, «3. Huella por función») para `tareas_hoy`, como avisa §0054 de las suyas (16.7). `_premisa_aviso` y `_render_aviso` no tienen huella fijada.
- **§0051 suma una frase.** Junto a su «3. Huella por función» (`:2569`), fuera del bloque SQL: «Vale justo después de la 0051: una migración posterior que redefina alguna de estas funciones lo dice en su sección.». Es la frase que ya traen §0046 (`:697`), §0048 (`:1462`) y §0049 (`:1957`). El SQL no cambia, así que tampoco el sha de `prod/0051/funciones.md5`: solo el commit de su `ORIGEN.txt` (16.8).
- **Previas (solo lectura):**
  - **a) Lo que la 0053 necesita.** Esperado: ninguna fila. Lista lo que falte de la guarda.
  - **b) Todavía no se aplicó.** Esperado: `true | false | 0052 | 20261003004736` (sin `conversaciones`, la tienda apagada, la última de 4 dígitos y la última larga, como la previa b de §0052, `:2697-2703`).
  - **c) Las cuatro funciones que la 0053 redefine, como las dejó la cadena.** Esperado: ninguna fila. Compara el md5 sin espacios (`md5(regexp_replace(prosrc, '[ \t\n\r]+', '', 'g'))`), como `.superpowers/prod/0048/previas/14-funciones-de-antes.sql`, con valores fijados al construir con la base local en 0052. El md5 crudo de `mantenimiento_diario` y de `tareas_hoy` ya cuadró en producción (`prod/0046/funciones.md5`, `prod/0051/funciones.md5`). `_premisa_aviso` y `_render_aviso` se revisan por primera vez; deberían cuadrar, porque la copia de la 0039 que se aplicó es igual a la de la rama.
  - **d) Nada del chat existe todavía.** Esperado: ninguna fila: ni las tablas, ni el depósito `mensajes`, ni sus políticas, ni funciones nuevas.
  - **e) La tarea de avisos.** Informativa: `select jobname, schedule, active from cron.job where jobname = 'avisos-saskesita'`. En producción debe salir `avisos-saskesita | */5 * * * * | t`; el runbook dice que se hizo en la Etapa A (`:2870`, marca `0036-avisos-verificada`). En la base local no existe, así que no puede ser de pasa o falla. Si falta, la 0053 se aplica igual, pero hay que programarla (`supabase/snippets/0036_programar_avisos.sql`) antes de la Etapa B; sin ella, los correos de 15 minutos esperan al cron diario de Vercel.
- **Aplicar:** `aplicar-0053.sh` (o `chat.sh`) con `psql --single-transaction -v ON_ERROR_STOP=1`; registra `0053`. «Falta la 0052» o `GUARDA_0053`: **detente**.
- **Verificación (solo lectura):**
  - **1. Tablas, depósito, políticas y funciones.** Esperado: ninguna fila. Las tres tablas con RLS; `mensajes` privado, de 5242880 bytes y con sus tres tipos (solo esas columnas, no la fila entera); `mensajes_select_personal`; las 23 funciones nuevas; los índices `idx_mensajes_creado_en` e `idx_mensajes_acceso`.
  - **2. Permisos de las funciones y de las tablas.** Esperado: ninguna fila. Con `has_function_privilege` y `has_table_privilege`: las de la clienta y `fotos_mensajes_por_borrar`, solo service role; las del personal, solo `authenticated`; las 7 internas, nadie; las cuatro redefinidas, como hoy; las tablas, solo `select` para `authenticated`.
  - **3. Huella por función.** Esperado: ninguna fila. `funciones.md5` con 27 renglones (4 redefinidas, 16 que se llaman desde fuera y 7 internas): md5 y atributos, fijados al construir con la base local.
  - **4. Nada se encendió.** Esperado: `36 | false`. Es la consulta de la verificación 4 de §0051 (`:2599`).
- **Reversa** `supabase/reversa/reversa-0053.sql`:
  - se niega mientras exista `_constancia_chat(uuid,text)`: «Primero la reversa de la 0054» (como `reversa-0049` con la 0050 puesta);
  - devuelve las cuatro funciones a su cuerpo anterior;
  - descarta los avisos pendientes de los dos tipos (`ultimo_error = 'reversa_0053'`);
  - borra las funciones nuevas;
  - las tablas, las políticas y el depósito se quedan si tienen algo, sin error, como el depósito `devoluciones` en la reversa de la 0048 (`reversa-0048.sql:2725-2732`, que no avisa); si están vacíos, se borran. Si `mensajes` se queda, se queda también `_mensajes_inmutables`, porque su disparador depende de ella. El CHECK de `mensajes.texto` no llama funciones, así que no estorba.
  - **Previas de la reversa:** *i) Lo que hay en el chat* (informativa).
  - **Verificación de la reversa:** *i) Las funciones nuevas ya no están* (ninguna fila); *ii) Las cuatro funciones, como antes de la 0053* (ninguna fila, con el md5 de la previa c); *iii) Lo que se quedó porque tenía datos* (informativa; aquí se ve lo que la reversa dejó).
  - La reversa de un depósito nunca se ha corrido en producción. Si `storage` la rechaza, la transacción no cambia nada; si el depósito vacío se queda, la iii lo dice.
- **Ensayo en local:** 16.9. **Textos nuevos para el abogado:** sección 18.

### 16.7 Migración `0054_constancia_chat.sql` y runbook §0054
El SQL está en 17.5. Aquí, lo que toca a producción.
- **Cabecera** como la de la 0052, y el mismo `begin` con `lock_timeout` y `statement_timeout`. `version_esquema()` sigue en 36. Se puede correr dos veces. Al final, `notify pgrst, 'reload schema'` y `commit`.
- **Guarda.** Revisa contenido y no huellas, como la 0051:
  - «Falta la 0053 (chat): aplícala antes» si falta `conversaciones`, `mensajes`, `mensajes_fotos` o `mensajes_de_pedido_panel(uuid,integer)`;
  - `GUARDA_0054` si falta lo que usan los cuerpos: `_bloquear_pedido(uuid)`, `_cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)`, `_cancelacion_ya_hecha(uuid,uuid[])`, `_crear_cargo_envio_extra(uuid)`, `_devolver_hasta(timestamptz)` y `aprobar_revision(uuid,uuid[],numeric,text,text,date)`;
  - `GUARDA_0054` si alguna de las cinco no es la de la cadena. Cada una debe contener una marca que tienen la versión de hoy y la de la 0054, pero no las anteriores (comprobado en la base local): `cancelar_pedido_panel` → `v_pv_viva`; `cancelar_solo_preventa_panel` → `SALDO_INCOMPLETO_SOLO_PREVENTA`; `cancelar_por_clienta_panel` → `AVISO_ANTERIOR_AL_PEDIDO`; `enviar_existencia_mixto` → `coalesce(p_avisado_en, now())`; `registrar_devolucion_panel` → `ya_existia`.
- **Runbook §0054**, después de §0053 y antes de «Etapa B». Las mismas partes.
  - **Qué hace:** crea 3 funciones (`_mensajes_constancia`, `_constancia_chat` y `mensajes_para_constancia_panel`); redefine las 5 de 17.1 con la misma firma; cambia `devoluciones` (columna `mensaje_id` y dos CHECK); usa sin redefinir las de su guarda; los dos órdenes; no hay datos que migrar. Avisa que la huella de §0048 (`:1501`) y la de §0049 (`:1978-1980`, `:1984`) dejan de valer para esas cinco. La «3. Huella» de cada sección ya lo prevé (`:1462`, `:1957`: «una migración posterior que redefina alguna de estas funciones lo dice en su sección»), como hizo §0051 con `tareas_hoy` (`:2469`, `:2520-2525`).
  - **Previas (solo lectura):**
    - **a) Lo que la 0054 necesita.** Esperado: ninguna fila. Lo de su guarda y `version_esquema() >= 36`.
    - **b) Todavía no se aplicó.** Esperado: `true | false | 0053 | 20261003004736`, con `to_regprocedure('public._constancia_chat(uuid,text)') is null`.
    - **c) Las cinco, como las dejó la cadena.** Esperado: ninguna fila. md5 sin espacios, como la previa c de §0053. Su md5 crudo ya cuadró en producción (`.superpowers/prod/0049/funciones.md5:20-22`, `:26`; `.superpowers/prod/0048/funciones.md5:38`), y la 0053 no las toca.
    - **d) El CHECK de `devoluciones.origen_aviso`, como lo dejó la 0036** (`0036_pedido_confiable.sql:293`), y si ya existe `mensaje_id`. Esperado: `CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text]))) | false`. Con el método de `.superpowers/prod/0048/previas/13-checks.sql`, cuyo formato de `pg_get_constraintdef` ya cuadró en producción. El nombre `devoluciones_origen_aviso_check` no se ha visto allá: si es otro, ALTO y no cambia nada.
  - **Aplicar:** `aplicar-0054.sh` (o `chat.sh`); registra `0054`. «Falta la 0053» o `GUARDA_0054`: **detente**.
  - **Verificación (solo lectura):**
    - **1. Lo nuevo.** Esperado: ninguna fila. Las 3 funciones; `devoluciones.mensaje_id bigint`; el CHECK con `'chat'` y `devoluciones_mensaje_chat_check`, validados.
    - **2. Permisos.** Esperado: ninguna fila. Las cinco siguen como §0049 (`:1930-1936`): `anon` no, `authenticated` sí, `service_role` sí. `mensajes_para_constancia_panel`: solo `authenticated`. Las dos internas: nadie.
    - **3. Huella por función.** Esperado: ninguna fila. Las 8: md5 y atributos.
    - **4. Nada se encendió.** Esperado: `36 | false`.
  - **Reversa** `supabase/reversa/reversa-0054.sql`:
    - orden: primero el código, si ya se fusionó; después la 0054; después la 0053. Nada la detiene: es la última de la cadena;
    - vuelve a poner las cinco con su cuerpo literal de la 0049 y la 0048 (`create or replace`, misma firma) y comprueba sus md5;
    - borra las 3 funciones nuevas;
    - sin filas `'chat'` en `devoluciones`, quita `devoluciones_mensaje_chat_check` y `mensaje_id` y regresa el CHECK de 3 valores. Con alguna, se quedan sin error, como el CHECK de `motivo_rechazo` en la reversa de la 0048 (`reversa-0048.sql:2697-2702`). Es inofensivo: las funciones de antes nunca escriben «chat». Así la reversa no se bloquea después del encendido;
    - las constancias «chat» en `compensaciones` y en la bitácora se quedan: son jsonb, y el panel viejo mostraría «chat»;
    - **Previas de la reversa:** *i) Lo que quedó «por chat»* (informativa).
    - **Verificación de la reversa:** *i) Lo nuevo ya no está* (ninguna fila); *ii) Las cinco funciones, como antes de la 0054* (ninguna fila); *iii) `devoluciones`* (informativa: el CHECK y `mensaje_id`, que se quedan si hay filas «chat»).

### 16.8 Scripts (fuera de git; los corre el usuario)
**`.superpowers/scripts/chat.sh`.** Es una copia de `mejoras-panel.sh`, con estos valores (`:20-32`):
```
ID="chat"; TITULO="Cadena del chat (0053 y 0054)"
RUNBOOK="docs/runbooks/antes-de-encender.md §0053 y §0054"
HUELLAS="respaldar-comprobantes.mjs|<sha256>"   # lo llena cadena/fijar.mjs
RESPALDO_BUCKETS="comprobantes,reembolsos,devoluciones,productos,mensajes"
RAMA="feat/chat"; PUBLICADA="chat-publicada"; CADENA="0053 0054"
```
- La marca `chat-publicada` cuadra con el nombre del script: la ayuda de `lib-cadena.sh:38` arma el nombre del script quitándole `-publicada` a la marca.
- `pr_de_la_rama`: como `mejoras-panel.sh:55-58`, con `select(.headRefName == "feat/chat")` (hoy la rama está escrita a mano en `:57`).
- Candado nuevo al entrar: `exige_marca mejoras-panel-publicada` (`lib-prod.sh:428`).
- Se copian igual: `migracion()` (`:66-78`); `respaldo_de_la_cadena()` (`:81-92`, con «5 depósitos» en el texto); `esperar_publicacion()` (`:94-119`); `revisar_pr()` (`:123-156`); `fusion()` (`:159-186`, con «la 0053 y la 0054» en sus textos); `plan` (`:189-222`); el ALTO si el PR ya está fusionado y falta verificar la última (`:238-241`, ahora la 0054); la reversa con un solo LISTO (`:246-253` y `:292-303`, ahora la 0054 y luego la 0053); y el «no me conecto si no falta nada» (`:255-259`).
- Marcas de la cadena: `chat-respaldo` y `chat-publicada`.

**`aplicar-0053.sh` y `aplicar-0054.sh`.** Son copias de `aplicar-0052.sh`:
```
# aplicar-0053.sh
ID="0053"; MIGRACION="0053_chat.sql"; NOMBRE="chat"; REVERSA="reversa-0053.sql"
ANTERIOR="0052"; SIGUIENTE="0054"
RAMA_CADENA="feat/chat"; PUBLICADA_CADENA="chat-publicada"
# aplicar-0054.sh («Es la última de la cadena: después de su verificación, chat.sh fusiona el PR»)
ID="0054"; MIGRACION="0054_constancia_chat.sql"; NOMBRE="constancia_chat"; REVERSA="reversa-0054.sql"
ANTERIOR="0053"; SIGUIENTE=""
RAMA_CADENA="feat/chat"; PUBLICADA_CADENA="chat-publicada"
```
Cada uno lleva además su `TITULO`, `RUNBOOK` (§0053 o §0054), `QUE_HACE` y las `HUELLAS` que llena `cadena/fijar.mjs`, como `aplicar-0052.sh:8-25`. Marcas: `0053-respaldo`, `0053-previas`, `0053-aplicada` y `0053-verificada`, con `lib-cadena.sh`, y lo mismo para la 0054.

**Cambios en scripts que ya existen:**
1. **`aplicar-0052.sh:18` → `SIGUIENTE="0053"`**, con el comentario de `aplicar-0050.sh:18`. Es obligatorio: `cmd_reversa` solo revisa la siguiente si `SIGUIENTE` tiene algo (`lib-cadena.sh:197-201` y `:213-216`); sin esto, `aplicar-0052.sh reversa` correría con la 0053 encima. Las HUELLAS no cambian (son de las copias, no del script). `reversa-0052.sql` no cambia: su huella está fijada, y su comentario «Nada la detiene: es la última de la cadena» (`:11`) lo corrige el script.
2. **`mejoras-panel.sh`, antes del LISTO de la reversa (`:246`):** `if tiene_marca 0053-aplicada || tiene_marca 0053-verificada; then alto "la 0053 sigue aplicada: primero bash ${S}/chat.sh reversa"; fi`, como `antes-de-encender.sh:370-373`.
3. **`antes-de-encender.sh` no cambia:** su freno de la 0051 (`:370-373`) ya cubre este caso.
4. **`aplicar-0036.sh` no cambia:** el encendido tampoco revisa la 0051 ni la 0052, y la Etapa B pide `chat-publicada` (16.12). Encender con la 0053 y sin el código no rompe nada: las clientas seguirían con WhatsApp.

**`cadena/lecturas.mjs`:** suma la 0053 y la 0054 en `MANIFIESTO` (después de la 0052, `:145-154`) con las partes de 16.6 y 16.7 y sus esperados, y en `HUELLA` (`:176-181`) con «**3. Huella por función.**». `DE_ANTES` y `CADENA` (la revisión de la 0045 a la 0050) no cambian.

**`cadena/fijar.mjs`:**
- `RAMA_DE` (`:33`) pasa a `(id) => (id >= "0053" ? "feat/chat" : id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender")`. Hoy le daría `feat/panel-y-respaldo` a la 0053.
- El recorrido de `:60` suma `"0053", "0054"`.
- Un bloque nuevo, como el de `:124-140`, copia `scripts/respaldar-comprobantes.mjs` a `prod/chat/`, escribe su `ORIGEN.txt` (`feat/chat@…`) y llena las HUELLAS de `chat.sh`.
- Al editar el runbook cambian los 8 `ORIGEN.txt` de la 0045 a la 0052: solo cambia el commit de la línea de `funciones.md5`; ni el sha ni las HUELLAS (ya pasó con d661dba).
- Orden en la construcción: `node lecturas.mjs generar`, después `node fijar.mjs fijar` y al final `node fijar.mjs revisar`.
- Los dos leen el worktree `.worktrees/fase7a` (`fijar.mjs:22`, `lecturas.mjs:20`), que ya está en `feat/chat`: no cambian de carpeta.

**Carpetas en `.superpowers/prod/`:**
- `0053/`: `0053_chat.sql`, `reversa-0053.sql`, `funciones.md5` (27), `ORIGEN.txt`, `previas/10-14`, `verificar/10-13`, `reversa-previas/10` y `reversa-verificar/10-12`.
- `0054/`: `0054_constancia_chat.sql`, `reversa-0054.sql`, `funciones.md5` (8), `ORIGEN.txt`, `previas/10-13`, `verificar/10-13`, `reversa-previas/10` y `reversa-verificar/10-12`.
- `chat/`: `respaldar-comprobantes.mjs` y `ORIGEN.txt`.
- Después del merge se vuelve a fijar `respaldo/` (sección 14).

### 16.9 Ensayos locales (antes de que el usuario toque producción)
Necesitan la base en 0052 con `pruebas/base-como-produccion.sql`, y el gh y el curl falsos (`PATH_PRUEBA`). Los arma la fase de construcción.

**`pruebas/probar-aplicar-0053.sh`** (modelo: `probar-aplicar-0052.sh` y `probar-aplicar-0051.sh`):
1. Candados: falta `0052-verificada`, la tienda está encendida o el PR de `feat/chat` está fusionado → ALTO.
2. Se cambia un byte de la copia fijada → ALTO por HUELLAS.
3. Corrida completa: las previas a–d salen bien y la e sale informativa; se aplica; la verificación sale bien, con huella de 27.
4. Aplicar otra vez: la marca la salta. Con psql directo, la 0053 corre dos veces sin error.
5. `aplicar-0052.sh reversa` se detiene, y `mejoras-panel.sh reversa` se detiene antes del LISTO. Este caso necesita el freno de `mejoras-panel.sh` (16.8): por eso el freno se pone junto con `aplicar-0053.sh` (P7·T5 del contrato), no con `chat.sh`.
6. Reversa con las tablas vacías → vuelve a la huella de antes.
7. Reversa con datos (una conversación, un mensaje y una foto en `mensajes`): tablas, depósito y `_mensajes_inmutables` se quedan; las cuatro funciones vuelven; la iii lo informa.
8. Vuelta hacia adelante: la 0053 otra vez y la verificación sale bien. Antes, como después de la reversa con datos se quedan las tablas, el depósito y `_mensajes_inmutables`, el ensayo borra los datos a mano y corre `reversa-0053.sql` directo.

**`pruebas/probar-aplicar-0054.sh`:**
1. Candados: sin `0053-verificada` → ALTO.
2. CHECK alterado en la base de prueba → la previa d da ALTO y no se aplica.
3. Corrida completa → la verificación sale bien.
4. `aplicar-0053.sh reversa` con la 0054 puesta → ALTO; `reversa-0053.sql` directo también se niega.
5. Reversa sin filas «chat» → el CHECK de tres valores y las cinco funciones de antes.
6. Reversa con una devolución «chat» → el CHECK de cuatro valores y `mensaje_id` se quedan; las funciones vuelven.
7. Vuelta hacia adelante. La devolución «chat» de ensayo no se puede borrar (`trg_impedir_borrado_devoluciones`): se pasa a origen `correo`, con `mensaje_id` nulo, y se corre `reversa-0054.sql` directo.

**`pruebas/probar-chat.sh`** (modelo: `probar-mejoras-panel.sh`):
1. `plan`.
2. PR con otra cabeza → ALTO, sin conectarse.
3. Corrida completa: el respaldo de la cadena muestra los cuatro archivos de prueba y «Bucket 'mensajes' no existe todavía: se omite.»; la 0053, la 0054, FUSIONAR, Vercel y `/api/health`; la marca `chat-publicada`.
4. Segunda corrida → no se conecta.
5. Dos días: se escriben las marcas de la 0053 y `chat-respaldo` con fecha de ayer (`date -v-1d`), sin la 0054. Rehace el respaldo de la cadena, que ya lista `mensajes`, y aplica solo la 0054.
6. PR fusionado y la 0054 sin verificar → ALTO «primero el SQL».
7. Reversa: un solo LISTO, la 0054 y luego la 0053, y vuelve a la huella de antes.
8. Sin `mejoras-panel-publicada` → ALTO.

### 16.10 Pruebas del repositorio para la cadena
- `tests/integracion/runbook-0053.test.ts` y `runbook-0054.test.ts`: corren las previas y la verificación del runbook contra la base local y comparan marcas y huellas, como `runbook-0052.test.ts`. La previa e de la 0053 es informativa: en la base local no hay `avisos-saskesita`.
- `reversa-0053.test.ts` y `reversa-0054.test.ts`: ida, vuelta y otra vez ida (17.8 para la 0054).
- `guarda-0053.test.ts` (sin la 0052; con otra `tareas_hoy`) y `guarda-0054.test.ts` (17.8), como `guarda-0049.test.ts`.
- `runbook-0051.test.ts` cambia. Su verificación 3 exige cero filas en la pila local (`:177-182`), y con la 0053 `tareas_hoy` sale como «otra definición». Se le copia `redefinidasDespues` de `runbook-0046.test.ts:108-115`, con la 0051 como corte, y `:182` acepta las firmas que redefine una migración posterior, como `runbook-0046.test.ts:321-325`. La `:181` no cambia: compara con el archivo de la 0051. El mismo filtro (contrato D9) se aplica a las subpruebas de `runbook-0051.test.ts` que esperaban una sola fila. `runbook-0046.test.ts` ya tolera `mantenimiento_diario` sin cambios: su `redefinidasDespues` encuentra la 0053.
- `tests/helpers/reversas.ts`: `sin0054` corre dentro de `sin0053`, que va antes de `sin0051` (hoy la cadena empieza en `sin0051`, `:53`; no hay `sin0052`). Queda sin0054 → sin0053 → sin0051 → sin0050 → sin0049 → sin0048 → sin0047. No hace falta `sinDatosDe0054`: la reversa no se detiene con datos.

### 16.11 Lo que difiere entre la base local y producción
Lección del 26-12: la previa c de la 0052 esperaba un comentario que producción no tiene y detuvo la cadena (se arregló en d661dba). Reglas para las lecturas de la 0053 y la 0054:
1. **Comentarios.** Producción no tiene 25 `COMMENT ON COLUMN` de la 0001 (`pruebas/base-como-produccion.sql:12-15`). No se compara nada que la cadena no haya creado; si se lee, se aceptan los dos casos (`is not distinct from` o `coalesce`).
2. **Deriva de formato.** Cuatro funciones viejas tienen el código igual pero otros espacios y comentarios: `canjear_puntos`, `consumir_rate_limit`, `crear_cliente_para_usuario` y `revertir_pago_externo` (nota de `.superpowers/estado/0036-aplicada`). Del chat, `consumir_rate_limit`: solo se revisa que exista, su firma y sus permisos, nunca su md5.
3. **Historial.** En producción la 0033 está como `20261003004736` (`base-como-produccion.sql:11`) y en local no hay 0032. Las previas b usan «el máximo de 4 dígitos | el máximo de las largas»; sin `base-como-produccion.sql` la larga sale vacía en local, por eso los ensayos la aplican.
4. **Tareas programadas y Vault.** En local no existen `avisos-saskesita` ni los secretos de Vault: la previa e es informativa.
5. **Storage.** Del depósito se comparan solo `public`, `file_size_limit` y `allowed_mime_types`. La reversa de un depósito, con `storage.allow_delete_query`, nunca se ha corrido en producción.
6. **Datos.** Producción no tiene pedidos ni clientas; tiene 7 archivos de productos (`estado/mejoras-panel-respaldo`). Los conteos van como informativos: nunca se espera un número sacado de la base local.
7. **Nombres de los CHECK.** `devoluciones_origen_aviso_check` está comprobado en local, no en producción: lo confirma la previa d de la 0054.
8. **La fecha.** El «día» de las marcas es la fecha de la Mac (`mejoras-panel.sh:49`); `pg_cron` corre en UTC.

### 16.12 Sin secretos nuevos y lo que suma la Etapa B
- Sin secretos ni variables nuevas en Vercel: el borrado usa `CRON_SECRET` y la llave de service role, que ya existen.
- **«Etapa B · lo que falta para encender»** (`docs/runbooks/antes-de-encender.md:2840`) queda así: 11, el chat antes de encender (lo que sigue); 12, encender (`aplicar-0036.sh encender`); 13, el humo con un iPhone real; y 14, el repositorio privado con el respaldo con datos. El punto 11 suma:
  - el Aviso de privacidad publicado con «mensajes con la tienda» (12 meses por mensaje y, si se activan, hasta 90 días en las copias) y el aviso simplificado `mensajes` revisado;
  - los textos nuevos de «Mi pedido», de los correos (13.3, filas 1 a 9) y de las constancias por mensaje (sección 17), revisados por el abogado y publicados;
  - las filas 10 y 11 de 13.3 (la bonificación) con la versión del abogado, en un PR aparte que cambia juntos `componer.ts:327-330`, `dinero.ts:99-102`, `src/lib/legales/politica-fase3.ts:76` y los T&C publicados (decisión 18). Esos correos siguen con «Ver mi pedido», sin `botonChat` (13.3);
  - `avisos-saskesita` activa (la previa e de la 0053 lo muestra);
  - la marca `chat-publicada`;
  - los dos arreglos aparte de la sección 19 (la cuota de MB de los comprobantes y borrar desde el panel la cuenta que una clienta pide cancelar), antes de encender;
- **El punto 13**, ya encendida la tienda, es un recorrido de humo en producción con una cuenta de prueba de la dueña y un iPhone real: escribir como invitada y con cuenta; mandar solo una foto del carrete; responder desde el panel; en un pedido de prueba con un mensaje, ver que «Cancelar» ofrece «Por mensaje en la tienda web» con ese mensaje, sin registrar nada.
- Claude nunca se conecta a producción.

## 17. Constancias por mensaje (migración `0054_constancia_chat.sql`)
**La regla (decisión 15).**
- La clienta puede pedir por un mensaje de la tienda web cuatro cosas: cancelar su compra, cancelar solo su preventa, que le manden lo de existencia o una devolución. También puede decir por ahí qué elige cuando la tienda cancela: saldo a favor sí; un reembolso por transferencia no, porque pide su CLABE en «Mi pedido» (17.3).
- La dueña lo registra eligiendo ese mensaje: «Por mensaje en la tienda web».
- La base revisa que el mensaje sea de la clienta y de ese pedido. La fecha y la hora las toma del mensaje; nadie las teclea.
- Con esto, WhatsApp sale por completo de «Mi pedido», incluido `CancelarCompra` (17.7), salvo las excepciones de la decisión 15, que el usuario confirmó (2b).
- Correo y WhatsApp siguen como hoy.

### 17.1 Cómo está hoy
**Quién las usa.**
- Las cinco funciones solo aceptan `correo` o `whatsapp`.
- Ninguna función de SQL las llama (`pg_depend` está vacío para ellas). Solo las llama el panel: `src/lib/datos/acciones-cancelacion.ts:67, :95, :127`, `acciones-preventa.ts:93` y `acciones-devoluciones.ts:109`.
- La 0050, la 0051 y la 0052 no las redefinen.

| Función (firma de hoy) | Última versión | Medio | Fecha | Dónde queda la constancia | md5(prosrc) de hoy |
|---|---|---|---|---|---|
| `cancelar_pedido_panel(uuid, text, text default 'ofrecer_eleccion', jsonb default null, text default null)` | `0049_preventas_avisame.sql:3014-3352`, permisos en `:3353-3354`. La firma de 5 argumentos viene de la 0048, que borró la de 4 (`0048:680`). | `p_constancia.medio in ('whatsapp','correo')` y `telefono_coincide = true`, dentro de `v_eleccion` (`:3177-3180`). Sin elección: `CONSTANCIA_REQUERIDA` en camino (`:3182-3184`) y en crédito o reembolso (`:3204-3217`). | Solo el día. Vacía = hoy en la tienda (`:3163-3171`). `FECHA_ANTERIOR_AL_PEDIDO` (`:3174-3176`). | Bitácora `CANCELAR_PANEL` (`:3262-3274`) y `compensaciones.constancia` en crédito (`:3295`) y reembolso (`:3323`): siempre `{medio, fecha, telefono_coincide: true, nota}`. `elegido_por = 'tienda_whatsapp'` también con correo (`:3294, :3322, :3342`). | `baf429901d27ce3b5f27eac218d706f9` |
| `cancelar_solo_preventa_panel(uuid, text, timestamptz, boolean, text, numeric default null, text default null, date default null)` | `0049:3918-4065` (`:3909-3917` es su comentario), permisos en `:4066-4069`. | Si no es medio válido, `{ok:false, MOTIVO_INVALIDO}` (`:3939-3941`). Pide el teléfono (`:3948-3950`). | Nula = `now()` (`:3944`). `AVISO_FUTURO` (`:3945-3947`). `AVISO_ANTERIOR_AL_PEDIDO` contra el minuto de la compra (`:3962-3964`). | `v_const` (`:3988-3989`) en la compensación (`:4051`) y en la bitácora `CANCELAR_SOLO_PREVENTA` (`:4053-4062`). `cancelado_en = least(aviso, now())` (`:4047`). | `2948e30383f62915bf4b82fbd408b658` |
| `cancelar_por_clienta_panel(uuid, text, timestamptz, boolean, text, uuid[] default null)` | `0049:4074-4124`, permisos en `:4125-4128`. | `:4089-4091` y el teléfono. | `:4094-4097`. `AVISO_ANTERIOR_AL_PEDIDO` (`:4112-4114`). | Solo en la compensación, si la hay: pasa por `_cancelacion_clienta` (`:4120-4122` → `:3573-3575`). | `cbefb689d9f067ba25fc30765ca144c5` |
| `enviar_existencia_mixto(uuid, text, timestamptz, text)` | `0049:4136-4167`, permisos en `:4168-4169`. | Medio inválido o nota corta lanzan `MOTIVO_INVALIDO` (`:4149-4152`). | Nula = `now()` (`:4155`). `AVISO_FUTURO`. No revisa la fecha de la compra. | Bitácora `PEDIR_ENVIO_EXISTENCIA` `{origen, avisado_en, nota, pago_id}` (`:4160-4164`). | `cb0a42208a0d8b71820e4a419511c673` |
| `registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)`, sin valores por omisión | `0048_postventa_dinero.sql:1578-1677`, permisos en `:1678-1681`. | `:1594-1597`. | Obligatoria: nula o futura da `AVISO_FUTURO` (`:1598-1600`). `FECHA_ANTERIOR_AL_PEDIDO` (`:1609-1611`). En revocación, después de `_devolver_hasta` da `FUERA_DE_PLAZO` (`:1654-1660`). | Fila de `devoluciones` (`:1662-1669`): `origen_aviso`, `solicitada_en = avisado_en = aviso`, `responder_antes_de = aviso + 15 días` (salvo en la revocación, que no lo lleva), y la nota en `nota` (revocación) o `evidencias` (las demás). CHECK en `0036_pedido_confiable.sql:293` (en la base: `devoluciones_origen_aviso_check`). | `12e485939137b8c44c2493e70060897b` |

**Un hueco que ya existe.** `cancelar_por_clienta_panel` no escribe bitácora propia. Sin compensación (sin dinero de por medio) el medio y la nota se pierden: en la bitácora solo queda el UPDATE de `pedidos` (`cancelado_origen`, `cancelado_en`). La 0054 lo tapa (17.5).

**Lo que no se toca:**
- `_cancelacion_clienta` (`0049:3448`, md5 `fd5f77f442aa4ae147711381695b1f3c`). No mira el medio. Decide `FUERA_DE_PLAZO` de la preventa con el aviso (`:3487-3495`) y pone `cancelado_en = least(aviso, now())` (`:3543`, `:3568`).
- `registrar_eleccion_compensacion` (`0036:7750-7808`): fija el medio `'whatsapp'` (`:7801`) y `'tienda_whatsapp'` (`:7796`), exige que el teléfono coincida (`:7767-7768`) y no tiene argumento de medio. Es el respaldo de la política 6.1 y 6.3 (`:406`, `:410`) cuando la clienta no puede elegir sola en «Mi pedido». Sigue solo por WhatsApp (sección 19).
- `registrar_clienta_escribio` («Me escribió a tiempo», `0047_pagos_comprobantes.sql:235-289`). Solo cambia su formulario (17.4).
- `registrar_bonificacion_pedido` y `registrar_compensacion_manual`: tienen `p_reclamado_en` y nota, sin medio.
- `solicitar_devolucion` (en línea): inserta `'mi_pedido'` (`0048:1539`).
- El CHECK de `compensaciones.elegido_por` (`0036:334`). `'tienda_whatsapp'` pasa a querer decir «lo registró la tienda»; el medio real queda en `constancia.medio`.

### 17.2 Decisión: ninguna firma cambia
**Cómo viaja el medio.** El mensaje viaja dentro del argumento de hoy: `p_origen = 'chat:<id del mensaje>'`, y en `cancelar_pedido_panel`, `p_constancia.medio = 'chat:<id>'`. Las cinco se redefinen con `create or replace` y la misma firma.

**Por qué:**
- **Las guardas ya aplicadas fijan las firmas de hoy:** `0049_preventas_avisame.sql:95` (`cancelar_por_clienta_panel`), `:100` (`enviar_existencia_mixto`) y `0048_postventa_dinero.sql:167-168` (`registrar_devolucion_panel`). Con otra firma fallan esas guardas y `tests/integracion/guarda-0049.test.ts:42`, que corre la guarda de la 0049 sobre la pila actual.
- **Las pruebas también las fijan:** `tests/rls/pedido-y-pago-0036.test.ts:61`, `tests/rls/preventas-3d.test.ts:24`, `tests/integracion/reversa-0049.test.ts:80-109`, `reversa-0048.test.ts:114-124`, y los permisos de `runbook-0049.test.ts:351` y `runbook-0048.test.ts:338`.
- **Un argumento nuevo obliga a `drop` + `create`**, como en `0048:680`. Si una reversa vieja vuelve a crear la versión de antes, quedan dos y PostgREST responde `PGRST203`; con el código nuevo y la base vieja, `PGRST202`.
- **Con la misma firma, el código de `main` no nota nada.** Manda `whatsapp` o `correo` y la base guarda la misma constancia de hoy. Lo único nuevo es la fila `CANCELAR_POR_CLIENTA` de la bitácora (17.5), que el panel viejo muestra en crudo (16.3). `create or replace` conserva el OID y los permisos.
- **Con el código nuevo y la base sin la 0054, no se mueve dinero.** La base responde `MOTIVO_INVALIDO` o `CONSTANCIA_REQUERIDA`, o hace lo mismo que sin constancia: con «Ofrecerle elegir», la constancia no se usa.

**Descartadas:** el argumento nuevo `p_mensaje_id` (por lo de arriba); buscar el mensaje por su hora (el navegador pierde los microsegundos); funciones envoltorio con una marca de transacción; registrar en dos pasos.

### 17.3 Qué mensaje sirve y qué guarda la base
**El formato.** Debe cumplir `^chat:[1-9][0-9]{0,17}$`. Cualquier otro `chat:…`, o un mensaje que no sirve, da `CONSTANCIA_CHAT_INVALIDA`. Un origen que no empieza con `chat:` sigue la regla de hoy (`MOTIVO_INVALIDO`).

**Qué mensaje sirve.** La regla vive en un solo lugar, `_mensajes_constancia` (17.5):
- es de la conversación del pedido: la de la cuenta (`conversaciones.cliente_id = pedidos.cliente_id`) o, si el pedido es de invitada, la del pedido (`conversaciones.pedido_id = pedidos.id`);
- lo escribió la clienta (`autor = 'clienta'`);
- no está marcado con ningún pedido, o está marcado con este. Uno marcado con otro pedido no sirve;
- se mandó desde el minuto de la compra (`creado_en >= date_trunc('minute', pedidos.creado_en)`), la misma regla de `AVISO_ANTERIOR_AL_PEDIDO`.

**La fecha.** Con mensaje, `p_avisado_en` (o `p_constancia.fecha`) debe llegar nula; si llega con valor, `CONSTANCIA_CHAT_INVALIDA`. La base usa `mensajes.creado_en`.

**Lo que se salta con mensaje:** la casilla del teléfono (`TELEFONO_NO_COINCIDE`) y `AVISO_FUTURO`. La identidad es la de la conversación: la sesión de la cuenta o el enlace del pedido.

**Lo que sigue igual:** la nota de 5 caracteres o más (`CONSTANCIA_REQUERIDA`; en `cancelar_pedido_panel`, de 5 a 500), los candados, los estados, los roles y los plazos. En `registrar_devolucion_panel`, los 5 caracteres de la nota los exige el formulario (`minLength={5}`), no la base.

**La CLABE no entra por mensaje.** Con mensaje, `cancelar_pedido_panel` no registra un reembolso por transferencia: responde `REEMBOLSO_POR_MENSAJE`. La dueña elige «Ofrecerle elegir» y la clienta pone su CLABE en «Mi pedido», con un código a su correo (política 6.1 y 6.2). Saldo a favor y Mercado Pago (sin CLABE) sí pasan. Por qué:
- con el enlace, que es portador, cualquiera que lo tenga podría mandar una CLABE sin código;
- la CLABE se quedaría 12 meses en el chat, y el Aviso dice que la completa se borra 60 días después de transferir (`:745`).

La caja del chat lo advierte (4.3). Por WhatsApp sigue como hoy (política 6.3).

**La constancia.** La de correo y WhatsApp no cambia.

| Dónde | Hoy (correo o WhatsApp) | Con mensaje |
|---|---|---|
| `cancelar_pedido_panel`: bitácora y compensación | `{medio, fecha (día), telefono_coincide: true, nota}` | `{medio: 'chat', mensaje_id, mensaje_en, fecha (día del mensaje, hora del Centro), nota}` |
| `cancelar_solo_preventa_panel` y `cancelar_por_clienta_panel` | `{medio, fecha, telefono_coincide: true, nota, registrado_por}` | `{medio: 'chat', mensaje_id, fecha (= creado_en), nota, registrado_por}` |
| `enviar_existencia_mixto`: bitácora | `{origen, avisado_en, nota, pago_id}` | `{origen: 'chat', mensaje_id, avisado_en, nota, pago_id}` |
| `registrar_devolucion_panel`: fila | `origen_aviso` = el medio | `origen_aviso = 'chat'` y `mensaje_id` (columna nueva) |

**Cuando el mensaje se borra** (a los 12 meses, decisión 17), la constancia se queda con su copia (`nota`), su fecha y el número del mensaje. `devoluciones.mensaje_id` va sin llave foránea, a propósito.

### 17.4 La fecha y los plazos («nos escribiste a tiempo»)
**Hoy** la fecha del aviso la teclea la dueña. La base solo revisa que no sea futura ni anterior a la compra (`0049:3945-3947`, `:3962-3964`; `0048:1598-1600`, `:1609-1611`).

**Lo que decide esa fecha:**
- `FUERA_DE_PLAZO` de la preventa, si el aviso llegó después del fin de la gracia (`0049:3487-3495`; T&C 8.1, `:213`).
- `FUERA_DE_PLAZO` de la revocación, si llegó después de `_devolver_hasta(entrega)` (`0048:1654-1660`).
- `cancelado_en = least(aviso, now())` (`0049:3543`, `:3568`, `:4047`): «Tu cancelación cuenta desde que nos avisas» (T&C 8.2, `:215`; 8.4, `:224`; política 1.2 y 1.4, `:350`, `:354`).
- En las devoluciones, `solicitada_en`, `avisado_en` y `responder_antes_de` (`0048:1662-1669`): el «lo resolvemos en un máximo de 15 días desde tu aviso» de la T&C 13.2 (`:295`) y de la política 4.2 (`:390`).

**Con mensaje:**
- La fecha es `mensajes.creado_en`. La pone el reloj de la base al guardar el mensaje, y el disparador `mensajes_inmutables` no deja cambiarla (6.1).
- La base compara instantes: un mensaje de las 23:59:59 del último día cuenta; uno de las 00:00:01 del día siguiente, no.
- En `cancelar_pedido_panel` la constancia es por día: se guarda el día del mensaje en hora del Centro y, además, `mensaje_en` con la hora exacta.

**«Me escribió a tiempo»** (T&C 4.5, `:116`: «Si nos escribiste a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo»):
- Es `registrar_clienta_escribio` (`0047_pagos_comprobantes.sql:235-289`). Guarda la hora del mensaje y una nota, sin medio. La base rechaza una hora posterior al plazo (`ESCRIBIO_FUERA_DE_PLAZO`, `:275-276`).
- Con el chat, «Mi pedido» manda a la clienta a escribir un mensaje (`LoQueSigue.tsx:406-415`, 13.2).
- **La 0054 no la redefine:** no tiene argumento de medio, y agregárselo cambia la firma.
- Solo cambia el formulario (`src/app/panel/validacion-pagos/_componentes/acciones-esperando.tsx:102-127`). Si el pedido tiene mensajes, «Elegir su mensaje» llena la hora con la del mensaje, sin teclear, y la nota con `notaDeMensaje` (7.4): «Mensaje en la tienda web n.º 123: «…»», recortada a 500 puntos de código con todo y el prefijo. `registrar_clienta_escribio` pide una nota de 5 a 500 (`0047_pagos_comprobantes.sql:250`) y un mensaje llega a 2,000. La base sigue revisando el plazo como hoy.

### 17.5 El SQL
Cada una de las cinco es una copia completa de su última versión, con los cambios marcados `-- 0054`. Se repiten el `revoke` y el `grant` de hoy: `anon` no, `authenticated` sí, `service_role` sí. La cabecera, la guarda y el runbook están en 16.7.

**§1 Tabla `devoluciones`.**
```sql
alter table public.devoluciones add column if not exists mensaje_id bigint;
comment on column public.devoluciones.mensaje_id is
  'Mensaje del chat con que la clienta la pidió (origen_aviso = chat). Sin llave: el mensaje se borra a los 12 meses y la devolución se queda.';
alter table public.devoluciones
  drop constraint if exists devoluciones_origen_aviso_check,
  add constraint devoluciones_origen_aviso_check
    check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp', 'chat')),
  drop constraint if exists devoluciones_mensaje_chat_check,
  add constraint devoluciones_mensaje_chat_check
    check ((origen_aviso = 'chat') = (mensaje_id is not null));
```
- Las filas de hoy cumplen los dos CHECK. En producción no hay devoluciones, así que el bloqueo dura un instante.
- Nadie lee `origen_aviso` en SQL. En el código lo leen `reembolsos-admin.ts:394` y `tarjeta-devolucion.tsx:15-19, :90`.

**§2 Internas.** Sin permisos (`revoke all … from public, anon, authenticated, service_role`), como `_cancelacion_ya_hecha`.
```sql
-- La regla única de «qué mensaje sirve de constancia de este pedido».
create or replace function public._mensajes_constancia(p_pedido_id uuid)
returns setof public.mensajes
language sql stable security definer set search_path = ''
as $$
  select m.*
    from public.pedidos p
    join public.conversaciones c
      on (p.cliente_id is not null and c.cliente_id = p.cliente_id)
      or (p.cliente_id is null and c.pedido_id = p.id)
    join public.mensajes m on m.conversacion_id = c.id
   where p.id = p_pedido_id
     and m.autor = 'clienta'
     and (m.pedido_id is null or m.pedido_id = p.id)
     and m.creado_en >= date_trunc('minute', p.creado_en);
$$;

-- Sin fila, regresa nulos. El case evita convertir a número un texto malo.
create or replace function public._constancia_chat(
  p_pedido_id uuid, p_origen text, out mensaje_id bigint, out creado_en timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.creado_en
    from public._mensajes_constancia(p_pedido_id) m
   where m.id = case when p_origen ~ '^chat:[1-9][0-9]{0,17}$'
                     then substr(p_origen, 6)::bigint end;
$$;
```
`returns setof public.mensajes` deja la dependencia en `pg_depend`: nadie puede borrar `mensajes` mientras la 0054 esté puesta.

**§3 Para el panel.**
```sql
create or replace function public.mensajes_para_constancia_panel(p_pedido_id uuid, p_limite int default 20)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'conversacion_id', m.conversacion_id, 'creado_en', m.creado_en,
             'texto', m.texto, 'sobre_este_pedido', m.pedido_id is not null,
             'fotos', (select count(*) from public.mensajes_fotos f where f.mensaje_id = m.id))
           order by m.id desc)
      from (select * from public._mensajes_constancia(p_pedido_id)
             order by id desc limit least(greatest(coalesce(p_limite, 20), 1), 50)) m), '[]'::jsonb);
end;
$$;
revoke all on function public.mensajes_para_constancia_panel(uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.mensajes_para_constancia_panel(uuid, integer) to authenticated;
```
Funciona con la tienda apagada, como las demás lecturas (7.2). Si la tienda nunca se ha encendido, no hay mensajes: regresa `[]` y el panel no ofrece la opción. Si se apagó después de haber estado encendida, los mensajes que quedaron siguen sirviendo de constancia.

**§4 Las cinco.**

`cancelar_pedido_panel` (de `0049:3014-3352`). El pedido ya está bloqueado desde `:3078-3079`.
```sql
  v_chat   boolean := coalesce(p_constancia->>'medio', '') like 'chat:%';   -- 0054
  v_msg_id bigint;  v_msg_en timestamptz;  v_const jsonb;                   -- 0054
  ...
  -- 0054, antes de «la constancia se evalúa una vez» (:3163):
  if v_chat then
    select c.mensaje_id, c.creado_en into v_msg_id, v_msg_en
      from public._constancia_chat(p_pedido_id, p_constancia->>'medio') c;
    if v_msg_id is null or nullif(btrim(coalesce(v_c->>'fecha', '')), '') is not null then
      raise exception 'CONSTANCIA_CHAT_INVALIDA';
    end if;
  end if;
  -- v_fecha (:3167-3168): con mensaje, el día del mensaje en la tienda.
  v_fecha := case when v_chat then (v_msg_en at time zone 'America/Mexico_City')::date
                  else coalesce(nullif(btrim(v_c->>'fecha'), '')::date,
                                case when p_constancia is not null then v_hoy end) end;
  -- v_eleccion (:3177-3180):
  v_eleccion := ((coalesce(v_c->>'medio', '') in ('whatsapp', 'correo')
                  and v_c->'telefono_coincide' = 'true'::jsonb) or v_chat)          -- 0054
    and v_fecha is not null and v_fecha <= v_hoy and char_length(v_nota) between 5 and 500;
  v_const := case when v_chat                                                       -- 0054
    then jsonb_build_object('medio', 'chat', 'mensaje_id', v_msg_id, 'mensaje_en', v_msg_en,
                            'fecha', v_fecha, 'nota', v_nota)
    else jsonb_build_object('medio', v_c->>'medio', 'fecha', v_fecha,
                            'telefono_coincide', true, 'nota', v_nota) end;
  ...
  -- 0054, dentro de «if v_b.bp > 0 and p_destino <> 'ofrecer_eleccion'» (:3204), con v_medio ya calculado:
  if v_chat and p_destino = 'reembolso' and v_medio <> 'mercadopago' then
    raise exception 'REEMBOLSO_POR_MENSAJE';
  end if;
```
- `v_const` reemplaza los tres `jsonb_build_object` de la bitácora (`:3267-3270`) y de las compensaciones (`:3295-3296`, `:3323-3324`).
- El reembolso registrado por la tienda ya espera 24 h y avisa por correo, con cualquier medio (`:3318`, `reembolso_registrado`).

`cancelar_solo_preventa_panel` (de `0049:3918-4065`) y `cancelar_por_clienta_panel` (de `0049:4074-4124`) llevan el mismo cambio. Sus errores van en `{ok:false}`, como hoy:
```sql
  v_chat := coalesce(p_origen, '') like 'chat:%';                                   -- 0054
  if not v_chat and (p_origen is null or p_origen not in ('correo', 'whatsapp')) then  -- (:3939 / :4089)
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  if v_chat then                                   -- 0054: la fecha la pone el mensaje; sin teléfono
    if p_avisado_en is not null then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_CHAT_INVALIDA');
    end if;
  else
    -- lo de hoy: coalesce(now()), AVISO_FUTURO y TELEFONO_NO_COINCIDE
  end if;
  -- la nota < 5 → CONSTANCIA_REQUERIDA, como hoy; luego _bloquear_pedido
  if v_chat then                                   -- 0054
    select c.mensaje_id, c.creado_en into v_msg_id, p_avisado_en
      from public._constancia_chat(v.id, p_origen) c;
    if v_msg_id is null then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_CHAT_INVALIDA');
    end if;
  end if;
  -- AVISO_ANTERIOR_AL_PEDIDO como hoy; la constancia (:3988-3989 / :4121-4122):
  v_const := case when v_chat
    then jsonb_build_object('medio', 'chat', 'mensaje_id', v_msg_id, 'fecha', p_avisado_en,
                            'nota', btrim(p_nota), 'registrado_por', auth.uid())
    else <la de hoy> end;
```
`cancelar_por_clienta_panel` deja además su propia fila en la bitácora, con cualquier medio. Tapa el hueco de 17.1:
```sql
  v_res := public._cancelacion_clienta(v.id, p_avisado_en, p_item_ids, v_const);
  if coalesce((v_res ->> 'ok')::boolean, false) then                               -- 0054
    insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
    values ('pedidos', v.id, 'CANCELAR_POR_CLIENTA', jsonb_build_object('estado', v.estado),
            jsonb_build_object('renglones', to_jsonb(p_item_ids),
                               'compensacion_id', v_res -> 'compensacion_id', 'constancia', v_const));
  end if;
  return v_res;
```
Si se repite, no deja otra fila: `_cancelacion_ya_hecha` responde antes (`:4115-4118`). `actor_auth_uid` lo pone la tabla (`0017_integridad_y_auditoria.sql:196`).

`enviar_existencia_mixto` (de `0049:4136-4167`) lanza errores, como hoy:
- `MOTIVO_INVALIDO` si el medio no es correo, WhatsApp ni `chat:…`, o si la nota es corta.
- Con mensaje: `p_avisado_en` con valor da `CONSTANCIA_CHAT_INVALIDA`; la base busca el mensaje con `_constancia_chat(p_pedido_id, p_origen)` y, si no sirve, `CONSTANCIA_CHAT_INVALIDA`; `p_avisado_en` = `creado_en`.
- Sin mensaje, como hoy.
- En la bitácora: `'origen', case when v_chat then 'chat' else p_origen end`, y con mensaje además `'mensaje_id'`.

`registrar_devolucion_panel` (de `0048:1578-1677`):
- `MOTIVO_INVALIDO` pasa a `… or (not v_chat and (p_origen is null or p_origen not in ('correo','whatsapp')))`.
- Con mensaje, `p_avisado_en` con valor da `CONSTANCIA_CHAT_INVALIDA`. Sin mensaje, `AVISO_FUTURO` como hoy.
- Después de `_bloquear_pedido`, la base busca el mensaje con `_constancia_chat(v.id, p_origen)` y pone `p_avisado_en`.
- El insert (`:1663-1669`) guarda `origen_aviso = case when v_chat then 'chat' else p_origen end` y `mensaje_id = v_msg_id`.
- El mismo mensaje da la misma `avisado_en`, así que repetirlo responde `ya_existia: true` (`:1626-1635`).

### 17.6 El panel
**Acciones.** Ninguna firma cambia.
- `src/lib/datos/acciones-cancelacion.ts:42`: `export type MedioConstancia = "whatsapp" | "correo" | \`chat:${number}\`;`.
- Con mensaje, el navegador manda `avisadoEn: null` (`NULO`, `:9`) y `telefonoCoincide: false`; en `cancelarPedidoAction`, `fecha: ""`, que la acción ya convierte en `null` (`:56-81`).
- `registrarCancelacionClientaAction` (`:83-109`), `cancelarSoloPreventaAction` (`:111-143`) y `registrarPedidoExistenciaAction` (`acciones-preventa.ts:83-102`) solo cambian por el tipo.
- `registrarDevolucionAction` (`acciones-devoluciones.ts:98-122`): `origen: MedioConstancia` y `avisadoEn: string | null`, que manda `e.avisadoEn ?? NULO`. `SOLICITUD_YA_ABIERTA` (`:95-96`) dice «(con el mismo mensaje o la misma hora)».

**Lecturas.**
- `src/lib/chat/leer.ts` suma `mensajesParaConstancia(pedidoId)`, con la sesión. Si la base no tiene la 0054, regresa `[]` y avisa a Sentry: la opción del mensaje no sale y lo demás sigue.
- La cargan:
  - el detalle del pedido, en el `Promise.all` de `src/app/panel/pedidos/[id]/page.tsx:128-131`, que se la pasa a `<PreventaPedido>` (`:335-349`) y a `<CancelarPedido>` (`:544-566`);
  - `buscarPedidoDevolucionAction` (`acciones-devoluciones.ts:42-87`), que la suma a `PedidoParaDevolucion` (`:23-33`);
  - «Me escribió a tiempo», a pedido, con `mensajesParaConstanciaAction(pedidoId)` en `acciones-chat-panel.ts`.

**Componente nuevo `src/app/panel/_componentes/elegir-mensaje.tsx`.**
- Un `fieldset` con la leyenda «¿Cuál mensaje?» y un radio por mensaje, del más nuevo al más viejo.
- Cada renglón lleva la fecha y hora (`fechaHoraPanel`); «Sobre este pedido» si está marcado; «2 fotos»; el texto en tres líneas (`whitespace-pre-wrap`), o «(solo fotos)»; y «Ver la conversación», que abre `/panel/mensajes/<conversacion_id>` en otra pestaña.
- Al elegir uno, la nota se llena con `notaDeMensaje` (7.4), la misma de «Me escribió a tiempo»: su texto con el prefijo, recortado a 500 puntos de código. Se puede editar. Si el mensaje no trae texto, la nota dice «(solo fotos)» y la dueña la completa.

**En los formularios.**
- **Dónde va la opción.** Si el pedido tiene mensajes, la primera opción es «Por mensaje en la tienda web», y es la elegida por omisión. Va en:
  - `selectorMedio` (`cancelar-pedido.tsx:369-384`), que usan «La clienta canceló» (`:648-676`), «Solo la preventa» (`:583-647`) y «¿Por dónde lo eligió?» (`:488-506`);
  - «¿Por dónde lo pidió?» (`preventa-pedido.tsx:334-346`);
  - «Llegó por» (`registrar-devolucion.tsx:108-118`). Ahí la opción se llama «Mensaje en la tienda web», como las demás de ese select («WhatsApp» y «Correo»).
- **Qué se esconde.** Con el mensaje elegido se esconden la casilla del teléfono (`cancelar-pedido.tsx:385-390`, `:504`) y la fecha: «Cuándo avisó (vacío = ahora)» (`:391-405`), «Fecha del mensaje (vacío = hoy)» (`:491-503`), «Cuándo lo pidió» (`preventa-pedido.tsx:347-359`) y «Fecha y hora del mensaje» (`registrar-devolucion.tsx:119-129`). En su lugar sale «¿Cuál mensaje?».
- **Las revisiones del navegador.** Sin mensaje elegido: «Elige el mensaje de la clienta.». La del teléfono (`cancelar-pedido.tsx:240-243`) no se pide con mensaje. La de la nota sigue.
- **Reembolso.** Con el mensaje elegido y el destino «Reembolso» por transferencia, el formulario avisa antes de mandar lo mismo que `REEMBOLSO_POR_MENSAJE` y ofrece «Ofrecerle elegir».
- **Cuando el selector está escondido** (destino «Ya se le devolvió por fuera»), la constancia va como hoy, con `whatsapp` y `telefono_coincide: false`. Así nunca se guarda un mensaje que la dueña no eligió.
- **Lo que se muestra después:**
  - `MEDIO_CONSTANCIA` (`pedido-detalle-admin.ts:250`) suma `chat: "mensaje en la tienda web"`: «Lo eligió por mensaje en la tienda web el …» (`:525`) y «Avisó por mensaje en la tienda web el …» (`:542`).
  - `resumenBitacora` (`:511`) suma `CANCELAR_POR_CLIENTA`: «La clienta canceló · Avisó por … el …: «…»». Sin eso diría «pedidos · CANCELAR_POR_CLIENTA» (`:634`).
  - `reembolsos-admin.ts:394` suma `"chat"` y `mensaje_id` a la fila y a las columnas (`:431`).
  - `ORIGEN` (`tarjeta-devolucion.tsx:15-19`) suma `chat: "mensaje en la tienda web"`. Sin eso, `:90` diría «por undefined».
  - `tarjeta-compensacion.tsx:88` deja de decir «(registrado por WhatsApp)», que ya hoy sale mal con correo (`elegido_por` es `'tienda_whatsapp'` en los dos casos, `0049:3294`). Dice «(lo registró la tienda por …)», con el medio de la constancia: `medio_constancia:constancia->>medio` en las columnas de `reembolsos-admin.ts:169`.
  - Si el mensaje ya se borró, el panel muestra la copia de la nota y no enlaza a la conversación.
- **Errores.** `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE` (7.6).

### 17.7 «Mi pedido»: `CancelarCompra`
**La prop nueva.** `Props` (`src/components/pedido/CancelarCompra.tsx:70-85`) suma `chat?: { href: string } | null`. `LoQueSigue.tsx` le pasa `chat={ctx.chat}` junto a `whatsapp={ctx.whatsapp}` (`:604`); `ctx.chat` lo arma `VistaMiPedido.tsx:123-131` (7.5).

**Con `chat`:**
- `escribenos` (`:184-190`) es el enlace «escríbenos un mensaje», armado con `hrefConBorrador(chat.href, "cancelar")` (7.4): `/pedido/SK-01023?escribir=cancelar#mensajes` en el enlace o `/cuenta/mensajes?pedido=SK-01023&escribir=cancelar` en la cuenta. La caja empieza con «Quiero cancelar mi pedido SK-01023.».
- Eso cambia «Si tienes dudas, …» (`:216`), «Para resolverlo, …» (`:220`) y «Si no quieres esas piezas, …» (`:276`).
- En `por_validar` (`:197-210`): «Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos un mensaje.». Va al abogado (T&C 8.2).
- No se arma `enlaceWhatsApp` (`:183`).
- `REGRESO_SIN_COSTO` (`:150`) ya no nombra WhatsApp, con o sin chat (13.3, fila 8).

**Sin `chat`** (tienda apagada): todo queda como hoy, salvo `REGRESO_SIN_COSTO`, y las pruebas de `tests/unit/lo-que-sigue-acciones.test.ts:120-152` y `:691` siguen igual.

Dentro de `VistaMiPedido`, lo único que sigue nombrando WhatsApp en la fase 1 es el aviso de contra entrega (`LoQueSigue.tsx:330-331`, T&C 5.3). No es un enlace `wa.me`. El pie y el ticket son las excepciones de la decisión 15 (2b y 13).

### 17.8 Pruebas
**Nuevas:**
- `tests/integracion/constancia-chat.test.ts`. Para cada una de las cinco:
  - **Medios de hoy.** Con `whatsapp` y `correo`, la compensación, la bitácora y la devolución quedan iguales que con la 0049 y la 0048, salvo la fila nueva `CANCELAR_POR_CLIENTA` (17.5): se corre lo mismo bajo `sin0054` en la misma transacción y se compara sin ids ni horas. Esta comparación vive en `reversa-0054.test.ts`, no aquí: necesita `sin0054` y corre sola (G10 del contrato).
  - **Mensaje válido.** Se guarda `medio 'chat'` y `mensaje_id`, y la fecha es `creado_en`; `cancelado_en = least(creado_en, now())`; en la devolución, `origen_aviso 'chat'`, `solicitada_en = avisado_en = creado_en` y, salvo en la revocación, `responder_antes_de` a 15 días.
  - **Da `CONSTANCIA_CHAT_INVALIDA`:** los formatos `chat:`, `chat:0`, `chat:abc`, `chat:1e3` y un número de 20 dígitos; un mensaje de la tienda, uno marcado con otro pedido, uno de otra clienta, uno anterior a la compra o uno que ya no existe; mensaje con fecha.
  - **Otros errores y bordes.** Mensaje sin nota: `CONSTANCIA_REQUERIDA`. Un mensaje un minuto antes de `_devolver_hasta` pasa y uno un minuto después da `FUERA_DE_PLAZO`; lo mismo con el fin de la gracia de la preventa. El mismo mensaje dos veces en `registrar_devolucion_panel` da `ya_existia`.
  - **`CANCELAR_POR_CLIENTA`:** una sola fila, y ninguna al repetir.
  - **`REEMBOLSO_POR_MENSAJE`** con transferencia; saldo a favor y Mercado Pago sí pasan.
- `tests/rls/constancia-chat.test.ts`: `mensajes_para_constancia_panel` para administradora y auxiliar sí; almacén y clienta reciben `ROL_INSUFICIENTE`; anon y service_role no tienen permiso. Las internas ya las cubre `tests/rls/funciones-servidor.test.ts:121-126`.
- `tests/integracion/guarda-0054.test.ts`: sin la 0053; con otra versión de cada una de las cinco; dos veces seguidas. Las marcas que busca la guarda de la 0054 (16.7) se quedan en los cuerpos nuevos.
- `tests/integracion/reversa-0054.test.ts`: reversa → huella de antes; otra vez → igual; 0054 → huella nueva; otra vez → igual; reversa → huella de antes. Con una devolución `'chat'`, la columna y los CHECK se quedan. `reversa-0053.sql` se niega con la 0054 puesta.
- `tests/integracion/runbook-0054.test.ts`: corre las previas y la verificación contra la base local, como `runbook-0052.test.ts`.
- `tests/unit/elegir-mensaje.test.ts`, y axe en los formularios.
- `tests/constancia-chat.encendido.spec.ts`: una invitada escribe en «Mi pedido» «Quiero cancelar mi pedido»; la dueña elige «Por mensaje en la tienda web» y el mensaje, y la nota se llena sola; registra, y la bitácora lo dice. Lo mismo para una devolución desde «Reembolsos».

**Actualizadas:**
- `tests/helpers/reversas.ts` (16.10). `reversa-0049.test.ts:268-270` toma la huella nueva después de `sin0050`, así que sigue valiendo.
- Contrato: `tests/contract/acciones-detalle.test.ts` (con mensaje se manda `p_constancia.medio = "chat:123"` y `fecha: null`; en las otras, `p_avisado_en: null` y `p_telefono_coincide: false`) y `tests/contract/acciones-devoluciones.test.ts` (lo mismo para la devolución).
- Unitarias: `tests/unit/pedido-detalle.test.ts`, junto a `:78` y `:143-146` (el medio y `CANCELAR_POR_CLIENTA`); `tests/unit/panel-vistas.test.ts` (la tarjeta de devolución y la de compensación); `tests/unit/lo-que-sigue-acciones.test.ts` (`CancelarCompra` con `chat` no pinta `wa.me`).
- La matriz R15 suma «Constancia por mensaje» al flujo del chat (15.3).

**Lo que no se rompe:**
- Las guardas viejas solo revisan firmas (`0049:95`, `:100`; `0048:167-168`).
- Las huellas de §0048 y §0049 se toleran por nombre: `redefinidasDespues` (`runbook-0049.test.ts:110-118`; `runbook-0048.test.ts:111-117`, `:377-380`) lee los archivos posteriores y encuentra la 0054.
- Los orígenes inválidos que usan las pruebas (`'llamada'`, `'telefono'`, `'garantia'`) siguen dando `MOTIVO_INVALIDO`.

### 17.9 Riesgos
- **Dinero.** No hay un camino nuevo para mover dinero: las cinco mueven lo mismo que hoy, y el mensaje solo cambia de dónde sale la fecha y qué dice la constancia. Con correo y WhatsApp, lo guardado es igual, salvo la fila nueva `CANCELAR_POR_CLIENTA` de la bitácora (lo prueba 17.8). La CLABE no entra por mensaje (17.3). El reembolso registrado por la tienda ya espera 24 h y avisa por correo con cualquier medio (`0049:3318`).
- **Plazos.** La fecha deja de teclearse: no se puede adelantar ni equivocar. Los mensajes anteriores a la compra no salen. Un mensaje sin pedido marcado, en la conversación de una cuenta, sirve para cualquiera de sus pedidos: la dueña juzga por el texto. Si la clienta escribió primero por WhatsApp y después por mensaje, la dueña elige el medio que cuenta; WhatsApp con fecha tecleada sigue existiendo.
- **Identidad.** Con cuenta, la sesión pesa más que el teléfono. Con el enlace (invitada), pesa más o menos lo mismo que el teléfono (pregunta al abogado, sección 18). Lo mitiga el correo «Cancelaste tu compra», que va al correo del pedido.
- **Huellas que ya fijó la cadena.** Después de la 0054, `aplicar-0048.sh verificar` y `aplicar-0049.sh verificar` darían «otra definición» para esas cinco (`.superpowers/prod/0049/verificar/12-huella.sql:21-23, :27`; `.superpowers/prod/0048/verificar/12-huella.sql:39`). Ya están verificadas (marcas `0048-verificada` y `0049-verificada`), y la §0054 lo deja escrito. Esos archivos no se tocan: describen la base justo después de cada una.
- **Orden de las reversas:** 0054 antes que 0053. Lo imponen `SIGUIENTE`, la guarda de `reversa-0053.sql` y `tests/helpers/reversas.ts`.
- **Tamaño.** Las cinco copias suman 670 líneas (339 + 148 + 51 + 32 + 100), y lo nuevo, unas 130: la migración queda en unas 950 líneas y la reversa en unas 720. Código: unos 12 archivos (17.6 y 17.7). Pruebas: 7 nuevas y 6 actualizadas. El riesgo está en la revisión, no en producción: la tienda está apagada y sin clientas.
- **Borrado a los 12 meses** (decisión 17). Una devolución puede apuntar a un mensaje que ya no existe: el panel muestra la copia de la nota y no enlaza a la conversación.

## 18. Para el abogado
Las referencias son del documento legal `docs/legal/2026-12-16-textos-legales-para-abogado.md` (rama `docs/plano-reorganizacion`, aa5d8a0). Todo esto se publica antes de encender.

**Aviso de privacidad, texto propuesto:**
- **«2. Qué datos usamos»** (`:675`), después de «Para el boletín» (`:686`), un renglón nuevo:
  > - **Para los mensajes con la tienda:** lo que nos escribes y las fotos que nos mandas en «Mi cuenta → Mensajes» o en «Mi pedido», la fecha y hora de cada mensaje, el pedido del que hablas y si ya leímos tus mensajes o tú los nuestros. Los lee el personal de la tienda que atiende pedidos. No nos mandes por ahí contraseñas, datos de tarjetas ni tu CLABE.
- **«3. Para qué usamos tus datos»** (`:693`), el renglón de `:705` pasa a decir:
  > - Atender tus dudas, aclaraciones y reclamaciones por los mensajes de «Mi cuenta» o «Mi pedido», por correo o por WhatsApp, y avisarte por correo cuando tengas un mensaje nuestro (ese correo no trae el mensaje).
- **«4. Con quién compartimos tus datos»** (`:716`), Supabase (`:729`):
  > base de datos, cuentas y archivos privados (comprobantes y fotos de los mensajes).
- **«5. Cuánto tiempo guardamos tus datos»** (`:742`), después de «Registro de los correos que te mandamos» (`:748`):
  > - **Mensajes con la tienda y sus fotos:** cada mensaje se borra solo, con sus fotos, 12 meses después de enviarse, aunque la conversación siga. Si eliges una foto y no la mandas, se borra en menos de 3 días. Si pides cancelar tu cuenta, se borran los mensajes de tu cuenta; los de pedidos que hiciste sin cuenta se borran 12 meses después de enviarse. Si un mensaje tuyo sirvió para registrar algo de tu pedido (una cancelación, una devolución o reclamación, el envío de tus piezas en existencia o que nos escribiste a tiempo para pagar), copiamos su texto, su fecha y hora y su número al historial de ese pedido, que guardamos el mismo tiempo que tus pedidos. [SOLO SI SE ACTIVAN LAS COPIAS DE SEGURIDAD CON DATOS: Las copias de seguridad los guardan hasta 90 días más.]

  «Menos de 3 días»: la fila se borra entre 24 y 48 h después de autorizar la foto (6.1), y el archivo con el cron siguiente de las 07:00 UTC; el peor caso es de unas 68 h. «Si pides cancelar tu cuenta» sigue al renglón de la cuenta (`:749`): la tienda web no tiene un botón para borrarla (sección 12). Con la cuenta se va solo su conversación (`conversaciones.cliente_id`, `on delete cascade`). Los pedidos hechos sin cuenta no son de la cuenta (`pedidos.cliente_id` vacío, 4.2), así que su conversación sigue con su enlace y se borra mensaje por mensaje, a los 12 meses.

  «Copiamos su texto»: es la nota que llena `notaDeMensaje` (7.4). La guardan las constancias de cancelación y de devolución (17.3), la bitácora `PEDIR_ENVIO_EXISTENCIA` de «que le manden lo de existencia» (17.1) y la bitácora `CLIENTA_ESCRIBIO` de «Me escribió a tiempo» (`0047_pagos_comprobantes.sql:284-286`; 17.4). El número es el `mensaje_id`: va en la constancia o, en «Me escribió a tiempo», dentro de la nota («n.º 123»).
- **Aviso simplificado junto a la caja:** `src/components/legal/AvisoSimplificado.tsx:9-16` suma `mensajes`:
  > Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro

**Términos y políticas que nombran WhatsApp como canal después de comprar.**
- **T&C que lo nombran:** 4.1 (`:108`), 4.5 (`:116`), 5.3 (`:139`, se queda: la entrega se coordina por WhatsApp), 5.4 (`:141`), 6.14 (`:195`), 6.15 (`:197`), 8.2 (`:215`), 8.4 (`:222`, `:224`), 9.4 (`:245`), 10.1 (`:249`), 10.3 (`:253`), 12.4 (`:287`), 13.2 (`:295`), 14.2 (`:305`) y 14.4 (`:309`). La 12.2 (`:283`), la 12.3 (`:285`) y la 15.1 (`:317`) no lo nombran.
- **Textos propuestos** (decisiones 15 y 18):
  - **T&C 4.5** (`:116`): «…escríbenos un mensaje, por WhatsApp o por correo antes de que venza tu plazo. Si nos escribiste a tiempo, …». Un mensaje del chat a tiempo cuenta como «nos escribiste a tiempo»; la marca sigue manual (17.4).
  - **T&C 6.14** (`:195`): «También puedes pedirlo con un mensaje, por correo o por WhatsApp.».
  - **T&C 8.2** (`:215`): «…o escríbenos con un mensaje en «Mi cuenta → Mensajes» o en «Mi pedido», por correo a […] o por WhatsApp al […]…». Suma: «Si nos escribes un mensaje en la tienda web, tu aviso cuenta desde la fecha y hora en que lo mandaste.». Las dos «escríbenos por WhatsApp o correo» pasan a «escríbenos un mensaje, por WhatsApp o por correo». También el texto de «Mi pedido» en `por_validar` (17.7).
  - **T&C 8.4** (`:224`): «…desde que nos avisas en «Mi pedido», con un mensaje, por correo o por WhatsApp.». El renglón de `:222` (entrega en persona acordada por WhatsApp) se queda.
  - **T&C 10.1** (`:249`) y **política 6.1** (`:406`): suman «No nos mandes tu CLABE en los mensajes de la tienda web.» (17.3).
  - **T&C 13.2** (`:295`) y **política 4.2** (`:390`): «avísanos con un mensaje en la tienda web, por correo o por WhatsApp…». El chat acepta fotos, no video.
  - **T&C 14.4** (`:309`), en lugar de su texto de hoy:
    > Un mensaje nuestro por WhatsApp o por los mensajes de la tienda web no arranca ningún plazo para ti: tus plazos siempre cuentan desde nuestro correo (cláusula 14.2). Tus mensajes sí cuentan como aviso: la fecha y hora de tu mensaje es la de tu aviso o tu solicitud.
  - **Política 1.2** (`:350`): el mismo cambio que la T&C 8.2. La **1.4** (`:354`) acuerda por WhatsApp la entrega en persona: se queda, salvo que el abogado diga otra cosa.
  - **Política 3.3** (`:384`) y **T&C 9.4** (`:245`), la bonificación: «Pídela con un mensaje desde «Mi pedido», por correo o por WhatsApp: …». Los correos la copian sin parafrasear (13.3, filas 10 y 11; `componer.ts:330`, `dinero.ts:102`, `src/lib/legales/politica-fase3.ts:76`): no cambian hasta su versión (R12).
  - **T&C 4.1** (`:108`): «…Paga solo a esa cuenta: nunca te pediremos por teléfono, por WhatsApp ni por los mensajes de la tienda web que pagues a otra.». Ahora la tienda puede escribirle primero por el chat (5.5), y el aviso contra fraudes lo nombra.
  - **T&C 6.15** (`:197`): «Si nos lo pides con un mensaje o por WhatsApp, podemos guardar tu pedido pagado hasta 2 semanas…». Es una petición de la clienta después de comprar, como la 6.14.
  - **Se quedan con WhatsApp**, cada una por su razón:
    - **5.4** (`:141`, «Si recoge otra persona, avísanos antes por WhatsApp con su nombre»): es parte de la entrega en persona, que se coordina por WhatsApp (5.3);
    - **10.3** (`:253`, si no le llega el código del reembolso): la CLABE no entra por mensaje (17.3), y `registrar_eleccion_compensacion` sigue solo por WhatsApp (sección 19);
    - **12.4** (`:287`): es para quien perdió su enlace o ya le venció, y sin acceso no hay chat;
    - **14.2** (`:305`): es la tienda buscándola porque su correo rebotó, y el aviso del chat también va a ese correo.
- **Política de cancelaciones y devoluciones:** además, 6.3 (`:410`) y el contacto (`:434`) se quedan.
- **Ficha de preventa:**
  - **3.2** (`:472`), propuesta: «…te escribimos por correo y eliges en «Mi pedido»; también puedes escribirnos con un mensaje en «Mi pedido», a [CORREO DE CONTACTO] o por WhatsApp…». Es una petición de después de comprar (decisión 18).
  - **3.6** (`:503`), «Todos los avisos llevan número de pedido, botón «Ver mi pedido», horario de atención y WhatsApp». Son dos preguntas, con su propia respuesta:
    - ¿Se ajusta el texto? Sí. Los correos que invitan a escribir llevan «Escribir un mensaje» (13.3), y el aviso de un mensaje de la tienda («Saskesita te contestó») lleva «Leer la respuesta» y no trae WhatsApp (sección 9). Propuesta: «Los avisos de tu pedido llevan su número, un botón para abrirlo o para escribirnos, el horario de atención y WhatsApp; el aviso de que tienes un mensaje nuestro no trae WhatsApp.».
    - ¿El pie sigue diciendo «WhatsApp»? Sí: es un dato de contacto, no una invitación a escribir (13.3, «El pie»).
- **Checkout:** 4.1 (`:528`, `:530`): se queda (antes de comprar).
- **Correos de después de la compra (decisión 18, 13.3):** los que invitaban a escribir por WhatsApp ahora dicen «escríbenos un mensaje». Van al abogado:
  - «Tercer rechazo» (§4.6, `:589`) y la T&C 4.5 (`:116`);
  - los textos nuevos, nacidos en el código: `pago.ts:218, 227, 233, 292, 330, 360`, `dinero.ts:273` y `REGRESO_SIN_COSTO` (`src/lib/legales/textos-checkout.ts:58`);
  - la bonificación (arriba);
  - se quedan con WhatsApp: `pago.ts:56, 301` (T&C 5.3; §4.6 «Contra entrega», `:591`), `dinero.ts:360` (efectivo), `dinero.ts:216` (T&C 8.4, literal), `seguridad.ts:33, 57` (alertas) y el pie (`componer.ts:392`; ficha 3.6, `:503`).
- **En el código**, los textos que esperan la versión del abogado viven en:
  - `src/lib/legales/ayuda-fase3.ts:34, 42, 50, 54, 58, 66`;
  - `src/lib/legales/politica-fase3.ts:61, 63, 76, 79, 87, 89, 102`;
  - `src/app/(tienda)/ayuda/page.tsx:61, 165`;
  - `src/app/(tienda)/legal/devoluciones/page.tsx:87-88, 150-159`.
  Este diseño no los cambia. Sí cambia ya los de 13.2 y 13.3 (incluido `REGRESO_SIN_COSTO`), que el abogado revisa antes de encender.

**Preguntas:**
- **El enlace es portador** (T&C 12.3, `:285`) y cancelar en línea con él pide un código (T&C 8.2). ¿Un mensaje mandado con el enlace, sin código, vale como aviso de cancelación o de devolución? La propuesta es que sí, como hoy un WhatsApp desde el teléfono del pedido; la clienta recibe «Cancelaste tu compra» en su correo.
- ¿Bastan 12 meses contados desde que se envió cada mensaje? El texto y la hora del mensaje que sirvió de constancia quedan copiados en el historial del pedido (17.3), pero las fotos de una pieza dañada se borran a los 12 meses aunque la reclamación o la devolución sigan abiertas. ¿Hay que guardar más tiempo los mensajes y las fotos de un pedido con reclamación abierta?
- ¿Las fotos del chat necesitan una casilla de consentimiento, como se pregunta para los comprobantes (pregunta 35 del documento legal)?

## 19. Fuera del alcance
- Reseñas.
- Chat para visitantes que no han comprado (siguen por WhatsApp).
- Realtime, avisos al instante y notificaciones push del navegador o del celular.
- Respuestas guardadas o plantillas.
- Editar o borrar mensajes a mano (nadie, tampoco el personal). Se borran solos a los 12 meses (decisión 17) o con la cuenta (sección 12).
- Mensajes de voz, videos o PDF.
- Unir la conversación de invitada a la cuenta.
- Asignar conversaciones a una persona del personal.
- Mostrarle a la clienta «visto» o «escribiendo…».
- Registrar por mensaje la elección de una compensación ofrecida (`registrar_eleccion_compensacion`, 17.1): la clienta elige sola en «Mi pedido», y el respaldo por WhatsApp de la política 6.1 y 6.3 sigue igual.
- Registrar por mensaje una CLABE para un reembolso (17.3).
- Marcar sola «Me escribió a tiempo» con un mensaje: la marca sigue manual (17.4); automatizarla sería una regla de dinero nueva.
- **Dos arreglos aparte, después de este PR y antes de encender** (el usuario, 2026-12-28): la cuota de MB de los comprobantes, que solo suma lo registrado (riesgo 16), y una forma de borrar desde el panel una cuenta que la clienta pide cancelar (el Aviso de privacidad promete borrarla; con ella se va su conversación, sección 12).

## 20. Riesgos y preguntas abiertas

### Resueltas el 2026-12-28
1. **Constancias de cancelación y devolución por chat:** sí; la 0054 suma el mensaje como medio, en el mismo PR (decisión 15, sección 17). Sus excepciones en «Mi pedido» se confirmaron (punto 11).
2. **Mensajes solo con fotos:** se permiten; sin fotos hace falta texto (decisión 16).
3. **La conversación de una cuenta no tenía fin:** cada mensaje se borra a los 12 meses y el tope cuenta las fotos vivas (decisión 17).
4. **Correo de la tienda:** «Correos de la tienda» o, si está vacío, las administradoras activas; no el correo público de contacto (decisión 19).
5. **«Mensajes» en el celular:** va en «Más» (aceptado).
6. **La auxiliar ve nombre, correo y teléfono** en la conversación (aceptado).
7. **Cuentas sin pedidos:** pueden escribir (aceptado).
8. **Semáforo de «Hoy»:** ámbar a las 24 h y rojo a las 48 h (aceptado).
9. **Invitada en la bandeja:** «Ana · invitada», o «Invitada» si no hay nombre (aceptado).
10. **Correos de después de la compra:** llevan al chat y sus textos van al abogado (decisión 18, 13.3).
11. **Excepciones de la decisión 15:** se quedan el aviso de contra entrega, el pie, el ticket y el error de Mercado Pago (2b; el usuario, «sí a todo»).
12. **Cuando la tienda escribe primero:** «Saskesita te escribió», «Leer el mensaje» y «Saskesita te escribió · Leer» (sección 9).
13. **CLABE y elección de compensación por mensaje:** no (17.3, sección 19).
14. **Cuota de MB de los comprobantes y borrar una cuenta:** PR aparte, después de este y antes de encender (sección 19).
15. **«Mensajes sin contestar», segunda en «Hoy»** (contrato D8): la cola va en el orden 2 y las de hoy del 2 al 23 pasan al 3 a 24.
16. **La simulación de 10,000 operaciones con el chat** va en la simulación general de la tienda web, después de este PR; aquí, C1 a C6 entran en `invariantesDelDia` (contrato D38, 15.3).

### Riesgos y preguntas que siguen
1. **Un comprobante mandado por el chat** no cuenta como pago. La caja pide subirlo en «Subir comprobante» y, solo si el sitio ya no la deja, mandar una captura (4.3). La tienda lo adjunta con `adjuntar_comprobante_panel` (`0047_pagos_comprobantes.sql:1417`) para que se guarde como comprobante.
2. **La promesa del tercer rechazo depende de la marca manual** «Me escribió a tiempo». Si nadie la pone a tiempo, el pedido se cancela solo (`acciones-esperando.tsx:74`), igual que hoy con WhatsApp. La hora del mensaje queda en la base como prueba, y «Elegir su mensaje» la llena sin teclear (17.4).
3. **La CLABE mandada por mensaje.** Si una clienta la manda de todos modos, se queda en el chat 12 meses, aunque el Aviso dice que la CLABE completa se borra 60 días después de transferir (`:745`). La caja lo advierte (4.3) y la tienda no registra reembolsos con ella (17.3).
4. **Ventana fija:** caben hasta 40 mensajes en el borde de dos ventanas (sección 10).
5. **Espacio:** el plan gratis tiene 1 GB de almacenamiento, compartido con los comprobantes y las fotos de productos. Las fotos reducidas pesan del orden de 0.5 MB.
   - Como la cuota se cobra al autorizar (sección 10), las clientas suben a lo más unos 150 MB al día, se manden o no.
   - Lo que se sube y nunca se confirma cuenta 5 MB y se borra en menos de 3 días: a lo más unos 450 MB a la vez.
   - Lo que se manda se queda 12 meses. Con abuso sostenido de fotos mandadas, el 1 GB se llenaría en una semana; la cuota diaria frena, pero no evita, ese riesgo.
   - Un abuso sí puede acabarse las fotos del día para todas las clientas: bastan 30 autorizaciones sin confirmar. El texto sigue funcionando, y `CHAT_CUOTA_DIARIA` le pide que mande su mensaje sin foto.
6. **Carga de la actualización:** cada página abierta hace 6 llamadas por minuto mientras se ve. Con pocas clientas a la vez no pesa; la simulación lo mide.
7. **Si el cron de Vercel falla** (por ejemplo, sin `CRON_SECRET`), las filas se borran y los archivos se quedan. Nadie puede verlos, porque ninguna función los firma, y el fallo llega a Sentry. Un fallo de `liberar_reservas_vencidas` no salta el borrado: va antes (sección 12).
8. **Archivos que vencen a diario.** Cada día vencen las fotos mandadas 12 meses antes. Si un día pasan de 1000, no se borra ninguna y llega la alerta: se revisa y se sube el tope o se borra en tandas. La alerta sigue cuidando el caso peligroso (el 9).
9. **Después de restaurar una base vieja,** las fotos subidas después de esa copia quedan sin fila y se borran a las 24 h. Eran de mensajes que la restauración ya perdió.
10. **Un envío justo durante el mantenimiento** (04:30 del Centro) en una conversación que se está borrando recibe `CHAT_NO_EXISTE`. El texto se queda en la caja; al reenviarlo, se crea otra conversación. La página conserva en pantalla las burbujas ya borradas hasta que se recarga.
11. **iPhone real y HEIC.** Las pruebas usan el WebKit de Playwright con el perfil de iPhone 13 (15.2). Cómo abre un iPhone real una foto HEIC no está comprobado: si el navegador no la abre, sale `CHAT_FOTO_INVALIDA`. Se prueba en el humo de la Etapa B con un iPhone real (16.12).
12. **Un correo encolado con la tienda encendida y tomado después de apagarla** sí sale: `tomar_avisos` no vuelve a revisar el interruptor (`0036:8619-8680`). Su botón cae en «Mi pedido» sin chat, que muestra WhatsApp, o en `/cuenta/mensajes`, que dice «Muy pronto…». El pie trae el WhatsApp. No se rompe nada.
13. **La prueba en una reclamación:** las fotos de una pieza dañada se borran a los 12 meses aunque la reclamación siga (pregunta al abogado, sección 18).
14. **Los riesgos de la 0054** (dinero, plazos, identidad del enlace, huellas que ya fijó la cadena, orden de las reversas y tamaño) están en 17.9.
15. **Huellas que ya fijó la cadena (0053).** Después de la 0053, `aplicar-0046.sh verificar` y `aplicar-0051.sh verificar` darían «otra definición» para `mantenimiento_diario` (`.superpowers/prod/0046/verificar/14-huella.sql:10`) y para `tareas_hoy` (`.superpowers/prod/0051/verificar/12-huella.sql:9`). Ya están verificadas (marcas `0046-verificada` y `0051-verificada`), y §0053 lo deja escrito (16.6). Esos archivos no se tocan: describen la base justo después de cada una.
16. **Los comprobantes tienen el mismo hueco de la cuota.** Su cuota de MB solo suma lo registrado (`0036_pedido_confiable.sql:4055-4060`): un archivo subido con la URL firmada que nunca se registra no cuenta. Allá hace falta un pedido con pago pendiente, y cada pago da 6 subidas al día (`subidas_dia_pago`, `0036:625`, `:4049`). Arreglarlo queda fuera de este PR.
17. **Lo que el usuario confirmó el 2026-12-28 («sí a todo»):** las excepciones de la decisión 15 (2b); «Saskesita te escribió» cuando la tienda escribe primero (sección 9); la CLABE y la elección de una compensación no se registran por mensaje (sección 19); el riesgo 16 y el borrado de una cuenta van en un PR aparte, antes de encender (sección 19).
