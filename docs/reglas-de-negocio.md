# Reglas de negocio

Cómo funciona Manager3D desde el lado del negocio: suscripciones, cobros,
revendedores, códigos promocionales y límites de los planes. Cada regla
indica dónde vive en el código, para poder verificarla.

> Este documento se mantiene al día con el código. Si cambiás una regla,
> actualizá la sección correspondiente en el mismo commit (ver `CLAUDE.md`).

Última revisión: 2026-12-31 (dinero retenido por liberar, plegable por plataforma y día).

---

## 1. Ciclo de vida de una suscripción

Cada cuenta tiene un único documento `users/{uid}/suscripcion/actual` con un
`estado`. El cliente nunca lo puede escribir: todo cambio pasa por una Cloud
Function y queda registrado en la subcolección `eventos`.

| Estado | Qué puede hacer la cuenta | Cómo entra | Cómo sale |
|---|---|---|---|
| `trial` | Todo | Al registrarse por primera vez | Vence a los **7 días** → `activa` en el plan gratuito si completó el perfil; si no, → `lectura` |
| `activa` | Todo (dentro de los límites del plan) | Pago por Mercado Pago, o activación desde el panel | Vence el ciclo sin renovar → `lectura` |
| `lectura` | Ve sus datos, **no puede editar ni crear** | Vencimiento de trial o de ciclo, o botón "Suspender" | Si renueva o completa el perfil → `activa`. A los **30 días** → `suspendida` |
| `suspendida` | **No ve ni edita nada** (bloqueada) | 30 días en `lectura` sin regularizar | Si renueva o completa el perfil → `activa` |

Reglas clave:

- **Prueba gratis: 7 días** desde el primer ingreso (`DURACION_TRIAL_DIAS`,
  `functions/admin.js`; alta en `functions/triggers/onNuevoUsuario.js`).
- **Modo lectura: 30 días** antes del bloqueo (`DURACION_LECTURA_DIAS`,
  `functions/admin.js`).
- **Las cuentas bloqueadas NO se borran solas.** Los datos quedan guardados y
  se recuperan si la cuenta se reactiva. El borrado definitivo es **manual**,
  desde el panel de Suscriptores (`functions/http/borrarCuenta.js`): exige
  escribir el email exacto de la cuenta, primero cancela el débito de Mercado
  Pago y no tiene vuelta atrás.
- Los cambios de estado automáticos los hace el cron diario
  `transicionSuscripciones` (03:00 UTC,
  `functions/scheduled/transicionSuscripciones.js`).
- El bloqueo lo aplican las reglas de Firestore (`cuentaPuedeEscribir` y
  `cuentaPuedeLeer` en `firestore.rules`). Una cuenta sin documento de
  suscripción no se bloquea (compatibilidad con cuentas viejas).

### Ciclos de facturación

- Un ciclo dura **un mes calendario**, anclado al día de activación: activó el
  15/07 → vence el 15/08. Si el mes siguiente no tiene ese día, se usa el
  último día del mes (igual que Mercado Pago). `sumarMesCalendario` en
  `functions/admin.js`.
- **Renovar antes de vencer no hace perder días:** el ciclo nuevo arranca desde
  el vencimiento vigente, no desde hoy. Si la cuenta ya estaba vencida,
  arranca desde hoy. `calcularCicloActivacion` en `functions/admin.js`.

### Mails automáticos del ciclo

Los manda `transicionSuscripciones`. Los textos se editan desde el panel
Admin → plantillas (defaults en `functions/emailTemplates.js`).

| Momento | Plantilla |
|---|---|
| Al registrarse | `bienvenida` (al usuario) y `nuevoSuscriptor` (al admin) |
| 5 días antes de que venza el trial o el ciclo | `avisoVencimiento` (no se manda si tiene débito automático) |
| Pasa a modo lectura | `modoLectura` |
| Pasa al plan gratuito (al vencer la prueba o al completar el perfil) | `planGratuitoActivado` (al usuario) |
| Completa el perfil por primera vez | `perfilCompletado` (al admin, con los datos) |
| Faltan 10 y 5 días para el bloqueo | `avisoBloqueo` |
| Se bloquea | `cuentaBloqueada` |
| 10 días sin ingresar (máximo uno cada 30 días) | `reactivacion` (cron `reactivacionInactivos`, 04:00 UTC) |

### Acciones manuales del panel (`cambiarEstadoSuscripcion`)

`functions/http/cambiarEstadoSuscripcion.js`:

| Acción | Qué hace | Quién |
|---|---|---|
| `activar` ("Renovar suscripción") | Activa o renueva con un plan; si corresponde, registra la venta del revendedor | Admin o el revendedor de la cuenta |
| `renovarCiclo` | Corre el ciclo un mes, sin registrar venta | Admin |
| `extenderTrial` | Suma 7 días de prueba | Admin (un revendedor no puede regalar prueba) |
| `suspender` | Pasa a `lectura` con los 30 días de gracia (no bloquea de golpe) | Admin o revendedor |
| `reactivar` | Ciclo nuevo completo desde hoy (ej. pagó por transferencia) | Admin |
| `toggleContactadoPostBloqueo` | Marca "ya lo contacté" en una cuenta bloqueada | Admin o revendedor |

- **Una cuenta con débito automático no se puede renovar a mano:** se renueva
  sola con cada cobro. Renovarla encima regalaría un mes o duplicaría la venta.
- **Una cuenta de un revendedor solo la opera ese revendedor.** El admin general
  puede vincularla o desvincularla y borrarla, pero no activarla ni
  suspenderla, para que siempre se aplique la comisión acordada.

---

## 2. Planes y límites

Los planes viven en la colección `planes` de Firestore y se administran desde
el panel Admin (`src/components/modals/ModalPlan.jsx`). **Los precios y
límites no están en el código**: se cambian desde el panel.

Campos de cada plan: `nombre`, `precioMensual`, `orden`, `activo` (visible
para contratar), `gratuito`, `facturacionElectronica`, `herramientasStl`
(herramientas de modelado, ver "Herramientas de modelado de STL") y `limites`:

| Límite | Qué controla | Qué pasa al llegar | Dónde se hace cumplir |
|---|---|---|---|
| `pedidosMes` | Pedidos nuevos por ciclo | No puede crear pedidos nuevos | `firestore.rules` (`dentroDelLimiteDePedidos`) |
| `montoFacturadoMes` | Monto facturado en pedidos por ciclo | No puede crear pedidos nuevos **ni subir el monto de los existentes** (precio o menos descuento); sí puede bajarlo, completarlos, cobrarlos y unirlos | `firestore.rules` (`dentroDelLimiteDeMonto`, `editaSinSubirElMonto`) y el aviso en `src/context/accionesDatos.js` |
| `aperturasCatalogoMes` | Aperturas del catálogo web por ciclo | El catálogo **se sigue viendo, pero no acepta pedidos** (la apertura que llega justo al límite todavía puede pedir) | `firestore.rules` (`dentroDelLimiteDeAperturas`) y `functions/http/registrarAperturaCatalogo.js` |
| `productosBiblioteca` | Productos guardados en total (no por mes) | No puede guardar productos nuevos | `firestore.rules` (`dentroDelLimiteDeBiblioteca`) |
| `usuarios` | Personas con acceso a la cuenta, contando al dueño | No puede invitar a nadie más | `functions/http/gestionarMiembros.js` |
| `gcodeGB` | Espacio para los archivos G-code de la Biblioteca (GB, total) | No puede subir más archivos (el que no entra se descarta con el motivo) | `functions/triggers/onGcodeSubido.js` |

- Un límite vacío (`null`) significa **sin límite**. Tampoco aplican durante
  la prueba (sin plan asignado).
- **Excepción, `gcodeGB`:** vacío o 0 es **sin espacio**. Todos los planes
  arrancan en 0 y se habilita desde el panel. Las cuentas **en prueba** (sin plan
  todavía, es decir sin `planId` en la suscripción) tienen **200 MB** para probar los
  archivos G-code. Si la suscripción tiene un plan asignado, manda ese plan aunque
  la cuenta siga en prueba: sin `gcodeGB` no hay espacio. Cliente y servidor aplican
  la misma regla.
- Los límites por ciclo se liberan solos cuando empieza el ciclo siguiente, o
  antes si la cuenta pasa a un plan con un límite más alto.
- Avisos: al crear un pedido pasado el límite, la app muestra el motivo. Con el
  catálogo sin pedidos, el dueño ve un aviso en "Catálogo web" y el visitante,
  uno en el catálogo que lo invita a contactar a la tienda directamente.
- Riesgo conocido: las aperturas se cuentan sin protección anti-bot, así que
  alguien podría inflar el contador de una tienda ajena y dejarla sin recibir
  pedidos hasta el próximo ciclo. La solución prevista es Firebase App Check.

### Plan gratuito (ej. "Boceto")

El plan con `gratuito: true` (si hay más de uno, el de menor orden; no importa si está visible para contratar) es
la salida gratis de toda cuenta que no paga, **a cambio de completar el
perfil**: nombre, apellido, teléfono y localidad (emprendimiento, cómo nos
conoció, documento y condición impositiva se piden pero son opcionales;
la condición impositiva se elige de una lista: consumidor final, monotributo,
responsable inscripto o exento, `SelectorCondicionImpositiva.jsx`; el
teléfono, además del largo de su país, no puede empezar con 0 y en Argentina
tiene que empezar por el código de área, 11, 2 o 3, sin el 15:
`motivoTelefonoInvalido` en `src/utils/paises.js`, que usan también la
suscripción y el catálogo web). El
perfil es **el mismo formulario de contacto** (`ModalContacto.jsx`), en dos
modos: "Contactate con el área comercial" y "Completá tu perfil y seguí
gratis" (Boceto). En los dos se guarda la solicitud en
`solicitudesContacto/{uid}` (con `origen`: contacto o boceto) y la ficha en
`datosSuscriptor/{uid}` vía `completarPerfil`, que marca `perfilCompleto` en
la suscripción. Al admin le llega un solo mail por persona: el de nueva
solicitud de contacto o, si la solicitud ya existía, el de perfil completo.
El panel muestra en "Solicitudes de contacto" el resumen de "cómo nos
conocieron" sobre todas las solicitudes.

- **En prueba:** la prueba de 7 días sigue con todas las funciones. Al vencer,
  si completó el perfil (o su ficha ya tenía esos datos, por ejemplo del
  checkout), pasa a `activa` en el plan gratuito en vez de a `lectura`. Sin
  perfil, cae a `lectura` como siempre.
- **En `lectura` o `suspendida`:** al completar el perfil pasa al plan
  gratuito en el momento. Es la vía para recuperar cuentas que dejaron de pagar
  o nunca se registraron del todo.
- Cada entrada al plan gratuito arranca un ciclo nuevo de **30 días**
  (`DIAS_PLAN_GRATUITO`, `functions/planGratuito.js`).
- **Se renueva solo:** cuando una cuenta con ese plan está en `lectura` y
  vuelve a entrar, recibe 30 días nuevos. No revive una cuenta `suspendida`
  (para eso, completar el perfil). `functions/http/registrarUltimoAcceso.js`.
- La app ofrece completar el perfil durante la prueba (como mucho una vez por
  día) y en los carteles de modo lectura y de cuenta bloqueada. A las cuentas
  en prueba, o en lectura sin plan, que todavía no completaron el perfil se
  les avisa por mail que existe el plan gratuito (como máximo cada 10 días).
- Sólo el dueño de la cuenta completa el perfil; los miembros invitados no.

Código: `functions/planGratuito.js`, `functions/http/perfil.js`,
`functions/scheduled/transicionSuscripciones.js`,
`src/components/modals/ModalContacto.jsx`.

---

## 3. Cobro con Mercado Pago

- **Débito automático mensual** (Suscripciones de Mercado Pago), en pesos
  (ARS). Hoy **todo se cobra en la cuenta de Mercado Pago de la plataforma**
  (opción A).
- El suscriptor contrata desde "Mi emprendimiento" en tres pasos: elige el
  plan, completa sus **datos de facturación** y confirma el email de su cuenta
  de Mercado Pago, que puede ser distinto del de Google. **Solo contrata el
  dueño de la cuenta**, no los miembros invitados.
- **Los datos de facturación son obligatorios para pagar:** nombre, apellido,
  DNI (7 u 8 dígitos) o CUIT (11 dígitos), condición impositiva, teléfono y
  localidad. Del login con Google la app solo toma el email, así que sin este
  paso quedaría un suscriptor que paga sin datos para facturarle. Los valida
  el servidor (`crearSuscripcionMP` rechaza la contratación si falta alguno) y
  se guardan en la ficha del suscriptor (`datosSuscriptor/{uid}`, la misma de
  "Consultar datos" en el panel), no en la solicitud de contacto, para no
  reabrir el lead. El paso se precarga con la ficha o, si no hay, con el
  formulario de contacto.
- **El plan se activa recién cuando Mercado Pago acredita el cobro**, no al
  abrir el link de pago.
- Cada cobro se aplica **una sola vez**, aunque llegue repetido: el candado es
  el documento `pagosMP/{paymentId}`.
- Si el aviso de Mercado Pago no llega, el plan igual se activa: la app
  sincroniza al volver del checkout (y con el botón "Verificar pago"), y el
  cron diario vuelve a consultar antes de bloquear.
- **Gracia de 3 días** después del vencimiento para cuentas con débito
  automático, antes de pasar a lectura (`DIAS_GRACIA_DEBITO_AUTOMATICO`).
- **Cambio de plan:** la suscripción nueva reemplaza a la anterior, que se
  cancela para no cobrar dos planes.
- **Cancelar el débito no corta el acceso:** la cuenta sigue activa hasta el fin
  del ciclo pagado y después pasa a lectura como cualquier otra.
- La comisión del revendedor se calcula sobre **lo efectivamente cobrado**, no
  sobre el precio actual del plan.

Código: `functions/http/pagosMercadoPago.js`, `functions/cobrosMercadoPago.js`,
`functions/http/webhookMercadoPago.js`, `functions/mercadopago.js`.

### Facturación electrónica (ARCA)

El admin factura como **monotributista**: siempre **Factura C** (código 11)
y, para anular, **Nota de Crédito C** (código 13), sin IVA discriminado. Se
configura y se usa desde panel Admin → pestaña "Facturación ARCA".

- **Cobros de suscripción:** si está tildado "Facturar automáticamente", cada
  cobro de Mercado Pago acreditado (`pagosMP/{paymentId}` con
  `aplicado: true`) genera su factura `facturas/mp_{paymentId}` y se le manda
  el PDF por mail al suscriptor. Es concepto **servicios**, con el período del
  ciclo pagado (desde el inicio del ciclo hasta el día anterior a `cicloFin`).
  Se factura aparte de la activación del plan: si ARCA está caído, el plan se
  activa igual y la factura queda en error para reintentar.
- **Receptor de una suscripción:** sale de la ficha `datosSuscriptor/{uid}`
  (la que se completa al contratar). Si la ficha no tiene un DNI/CUIT válido,
  o dice Monotributo/Responsable inscripto/Exento sin CUIT, se factura a
  **consumidor final** y queda la advertencia en la factura.
- **Pedidos y otros cobros** (transferencias, etc.): factura manual desde el
  panel, con productos o servicios y hasta 50 ítems.
- **Numeración:** la da ARCA (último autorizado + 1), de a una emisión por
  punto de venta y tipo. Si un pedido a ARCA queda sin respuesta, antes de
  reintentar se consulta ese número: si ARCA ya lo autorizó con el mismo
  importe y receptor, se toma ese; nunca se emite dos veces.
- **Anular** emite una Nota de Crédito C por el total, asociada a la factura.
  Una factura admite una sola nota de crédito.
- Los cobros acreditados **antes** de habilitar la facturación automática no
  se facturan solos: se facturan con "Facturar un cobro de Mercado Pago".
- **Homologación / producción:** en homologación los comprobantes son de
  prueba (el PDF lo avisa). El pase a producción se hace cambiando el entorno
  en la configuración, después de cargar el certificado de producción.

Código: `functions/facturacion.js`, `functions/arca.js`,
`functions/facturaPDF.js`, `functions/http/facturacion.js`,
`functions/triggers/onPagoMPRegistrado.js`.

---

## 4. Revendedores

Un admin puede habilitar a cualquier suscriptor como revendedor con un
**código propio** (4 a 12 letras o números, en mayúsculas).
`functions/http/gestionarRevendedores.js`.

### Comisión

- En el panel Admin, cada revendedor tiene una **comisión por plan, en
  porcentaje (0 a 100)**: es **la parte del precio que se lleva el
  revendedor**. Ejemplo: plan de $100 con 30% → $30 para el revendedor y $70
  para la plataforma.
- Ese valor es el default. Al activar o renovar una cuenta, el admin puede usar
  otro porcentaje para esa venta puntual. **El revendedor no puede cambiar su
  propio porcentaje.**
- Internamente el campo se llama `descuentosPorPlan` / `descuentoPct`; en
  pantalla se muestra como "comisión". `pctComision` y `armarVentaLedger` en
  `functions/ledgerRevendedor.js`.

### Quién cobra define hacia dónde va la deuda

| Venta | Quién cobró | Resultado |
|---|---|---|
| Activación manual desde el panel | El revendedor, por fuera | El revendedor **le debe** a la plataforma el precio menos su comisión ("a facturar") |
| Pago por Mercado Pago | La plataforma | La plataforma **le debe** al revendedor su comisión ("a pagarle") |

### Vinculación

- Una cuenta queda vinculada a un revendedor en la **primera venta**: cuando la
  activa el revendedor, o cuando la activa el admin y la solicitud de contacto
  trae el código. Después no cambia sola, y **cada renovación posterior también
  cuenta como venta de ese revendedor.**
- El admin puede vincular o desvincular a mano desde la tabla de Suscriptores.
- **Deshabilitar** un revendedor le corta el acceso al panel, pero sus cuentas
  siguen facturándose. **Borrarlo** solo se permite si no le quedan cuentas
  vigentes (en prueba o activas).
- Para validar un código hay un límite de **8 intentos fallidos cada 10
  minutos** por cuenta, para que no se puedan adivinar códigos.
- El formulario del perfil **no deja guardar un código que no existe**
  (`ModalContacto`). Si una solicitud vieja quedó con un código inexistente,
  la tabla de Suscriptores lo muestra en rojo como "(no existe)".

### Cierre mensual

- Las ventas se acumulan por mes, **en hora de Argentina**, en
  `revendedores/{codigo}/ventas/{YYYY-MM}`.
- El cron `cierreMensualRevendedores` corre el **día 1 a las 00:00 de
  Argentina** (el último día del mes a las 24 hs) y cierra el mes anterior:
  congela los totales y calcula el saldo.
- **Saldo = a facturar − a pagarle.** Si es positivo, el revendedor le debe a
  la plataforma; si es negativo, la plataforma le debe al revendedor.
- Desde el panel Admin se ve el historial por mes, se descarga el PDF y se
  marca el mes como **"Facturado"** (solo meses cerrados).
- Código: `functions/scheduled/cierreMensualRevendedores.js`.

### Pendiente: el revendedor cobra en su propia cuenta (opción C)

El código ya está preparado para que un revendedor cobre en su propia cuenta de
Mercado Pago (`modoCobro: 'propio'`), pero **todavía no está habilitado**. Hoy,
si un revendedor tuviera ese modo, sus clientes no podrían contratar solos por
la app.

---

## 5. Códigos promocionales de comercios

Distintos de los revendedores: un comercio le **regala** al suscriptor un plan
a **costo $0 durante N ciclos**. `functions/http/codigosPromocionales.js`.

- Solo se puede activar **durante la prueba** y después de enviar el
  formulario de contacto.
- **Un código por cuenta, de por vida**, aunque el beneficio ya se haya agotado.
- Cada código tiene plan, cantidad de ciclos, vigencia (fechas inclusivas, en
  hora de Argentina) y un cupo máximo opcional.
- Mientras quedan ciclos, el cron renueva el ciclo gratis cada mes. Cuando se
  agotan, la cuenta vence como cualquier otra.
- Hay un límite de **8 intentos fallidos cada 10 minutos** para evitar que se
  adivinen códigos.
- Los crea y edita un admin desde el panel.

---

## 6. Equipo: usuarios adicionales por cuenta

`functions/http/gestionarMiembros.js`.

- El dueño puede darle **acceso total** a otras cuentas de Google, hasta el
  límite `usuarios` de su plan. No hay roles.
- La invitación nace **pendiente** y solo da acceso cuando el invitado la
  **acepta**. Puede rechazarla, o salir después.
- Un email puede administrar **una sola cuenta ajena**.
- Mientras un invitado está activo, trabaja sobre la cuenta del dueño, no sobre
  la suya.

---

## 7. Presupuestos

Sección propia, separada de Pedidos: un presupuesto todavía no es una venta.
Se guardan en `users/{uid}/presupuestos`. Código:
`src/components/PresupuestosPage.jsx` y
`src/components/modals/ModalPresupuesto.jsx`.

| Estado | Significado | Se puede |
|---|---|---|
| `creado` ("Presupuesto creado") | Recién guardado | Editar, marcar enviado, aprobar, rechazar, eliminar |
| `enviado` ("Aguardando respuesta") | Ya se le mandó al cliente | Editar, aprobar, rechazar, eliminar |
| `aprobado` | El cliente lo aceptó: **se creó el pedido** | Ver el pedido, bajar el PDF |
| `rechazado` | No prosperó | Reabrir (vuelve a "aguardando respuesta"), eliminar |

- Se crean desde la Calculadora, desde la Biblioteca (seleccionando
  productos y tocando "Presupuesto" en la barra de abajo) o desde "Nuevo
  presupuesto" en la sección. Dentro del presupuesto se suman productos con
  "+ Desde biblioteca" (buscador; si el producto ya está, suma una unidad) o
  con "+ Línea libre".
- En la lista, bajo el nombre del cliente se ve la cantidad de líneas y los
  nombres de producto separados por coma (sin versiones ni colores; un producto
  repetido se muestra una vez; si no entra, se corta con "…" y el texto completo
  queda en el tooltip). Código: `src/utils/resumenPresupuesto.js`.
- Desde la Calculadora o la Biblioteca se elige el **presupuesto destino**:
  uno nuevo o uno existente **abierto** (creado o aguardando respuesta; nunca
  aprobados ni rechazados). Si es existente, los productos se suman al final
  de su lista y guardar actualiza ese presupuesto.
- Se puede **guardar**, **guardar y generar el PDF**, o generar **solo el
  PDF** sin guardar (como antes; solo en presupuestos nuevos).
- Numeración correlativa visible (N° 1, 2, 3…), que aparece en el PDF.
- **Imágenes adjuntas (anexo):** hasta 8 imágenes por presupuesto (un render, una foto, un plano), cada una con un comentario opcional de hasta 300 caracteres. Salen en hojas de anexo al final del PDF, de **1, 2 o 4 imágenes por hoja** a elección (1 para imágenes con detalle, 4 para cosas simples); la imagen entra entera, sin deformarse. Se guardan en `adjuntos` (`{ id, url, comentario }`) y `adjuntosPorHoja` del presupuesto; los archivos están en Storage, `users/{uid}/presupuestos/`, y se borran al quitar la imagen o eliminar el presupuesto. Con "Sólo PDF" no se sube nada. Aprobar el presupuesto no traslada las imágenes al pedido. Código: `AdjuntosPresupuesto.jsx`, `utils/adjuntosPresupuesto.js`, `utils/presupuestoPDF.js`.
- **Aprobar crea el pedido** en estado pendiente, con descripción
  "Presupuesto N° X", las notas del presupuesto y el total como precio de
  venta. Las líneas que vinieron de la Biblioteca o de la Calculadora
  conservan sus costos y datos de impresión; las líneas libres entran sin
  costos. Si el cliente no existe, se da de alta con el teléfono y el email
  del presupuesto.
- Aprobar respeta los **límites del plan** (pedidos y monto por ciclo, modo
  lectura): si el pedido no se puede crear, el presupuesto **no** queda
  aprobado.
- Un presupuesto aprobado no se edita ni se borra: desde ahí manda el pedido,
  que queda vinculado (`pedidoId` en el presupuesto, `presupuestoId` en el
  pedido).
- A diferencia de los pedidos, los presupuestos no aprobados **sí se pueden
  borrar**.
- Se incluyen en el backup. Un backup anterior a esta sección no borra los
  presupuestos existentes al restaurarse.

---

## 8. Pedidos, biblioteca y catálogo web

- **Los pedidos no se borran, solo se cancelan.** Las reglas de Firestore no
  permiten borrarlos, ni siquiera al dueño.
- **Semáforo de la ETA de producción** (con la capacidad de producción
  activada): compara la fecha estimada con la fecha de entrega del pedido.
  Verde "en fecha" con 2 días o más de margen, amarillo "ajustado" con 0 o 1
  día, rojo "no llega" si la estimada cae después, y gris si el pedido no
  tiene fecha de entrega (sólo informativo). Colores fijos, iguales en todas
  las paletas (`etaEstado` en `src/components/PedidosPage.jsx`).
- **Aviso de entrega** en la lista de pedidos (sin depender de la capacidad
  de producción): marco izquierdo y chip naranja "Entrega hoy / mañana / en
  N días" si se entrega en los próximos 7 días, y rojo "Vencido hace N días"
  si la fecha ya pasó. Sólo para pedidos que todavía se están haciendo (no
  listo, enviado, completado ni cancelado) (`alertaEntrega`).
- **Método de envío favorito del cliente:** en la ficha del cliente se elige
  uno de los métodos de envío de Configuración (`metodoEnvio` del cliente) y
  se muestra en sus datos. Es sólo informativo: no se precarga en los pedidos.
  Si el método se borra de Configuración, la ficha lo conserva y lo marca.
- **Productos sin impresión (reventa):** la Biblioteca también guarda cosas que el
  negocio vende pero no imprime ("+ Producto sin impresión"). Llevan `tipo: 'reventa'`,
  un costo de compra (`costoUnitario`) y un precio de venta (`precioSugUnitario`);
  el resto de la app sólo lee esos dos números, así que funcionan igual en pedidos,
  presupuestos, stock, tienda y catálogo web (con colores, fotos y stock). El precio
  se recomienda como costo + margen sobre el costo y se puede pisar a mano (al tocar
  el precio, el margen se recalcula). No tienen gramos, horas ni impresora, y por eso:
  **no entran a "Actualizar precios"** (recálculo por insumos de impresión; su costo
  se cambia a mano con "Costo y precio"), **sí entran a "Modificar precio Venta"**
  (es un cambio de precio, no de costos), no suman horas a la capacidad de
  producción, no piden descontar filamento al completar el pedido (la pieza lleva
  `sinImpresion: true`) y no muestran G-code ni "Calcular u.". Guardar desde la
  Calculadora con el nombre de un producto sin impresión se rechaza.
  (`src/utils/productoSinImpresion.js`, `ModalProductoSinImpresion.jsx`).
- **Carga masiva de productos sin impresión (ZIP):** Biblioteca → "Cargar productos
  desde ZIP". El ZIP lleva un `productos.csv` (una fila por color) y las fotos, que se
  indican por NOMBRE de archivo (un navegador no puede abrir rutas de la PC; las fotos
  pueden estar en cualquier carpeta del ZIP). Las filas se agrupan por `codigo` (o por
  `nombre`); los datos del producto se repiten o se dejan vacíos en las filas siguientes,
  y si dos filas traen valores distintos el producto se rechaza. Columnas: `codigo, nombre,
  categoria, subcategoria, subsubcategoria, desc_corta, desc_larga, notas_internas, costo,
  margen, precio, color, stock, foto_principal, fotos_extra (con |), foto_color`. El precio
  manda sobre el margen; sin ninguno de los dos se rechaza. Reglas: **máximo 50 productos
  por carga** (con más, se rechaza todo el archivo), **hasta 15 fotos por producto**, el
  **color tiene que existir** en Configuración → Colores, el **stock** es un entero ≥ 0
  (puede ser 0 o vacío), y un producto cuyo **nombre ya está en la Biblioteca se rechaza**
  (no se pisa). Cada producto se valida entero: un error en cualquiera de sus filas lo
  rechaza. Antes de subir nada hay una **vista previa** (productos, colores y stock, fotos,
  errores por producto) donde se puede destildar productos o cancelar. Se controla el
  máximo `productosBiblioteca` del plan (si no entran todos, se destilda o se borra).
  Cada producto se importa de a uno: sube sus fotos (comprimidas como en el alta común) y
  lo guarda; si algo falla se borran las fotos que había subido y se informa, sin frenar
  el resto. Un producto con colores queda con `limitarColores` y esos colores elegidos
  (el catálogo ofrece sólo los suyos); las fotos de color van a `fotosColor`; el stock a
  `stock`. No se publican solos en el catálogo y esta carga no se deshace en bloque.
  (`src/utils/importarProductos.js`, `ModalImportarProductos.jsx`,
  `pruebas/importar-productos.test.js`).
- **Archivos G-code de la Biblioteca:** cada producto puede guardar sus
  archivos laminados (`.gcode`/`.gco` o el `.gcode.3mf` de Bambu Studio, hasta
  300 MB cada uno), con la impresora para la que se laminaron. Se suben desde
  el botón 📄 del producto o al guardarlo desde la Calculadora ("Guardar
  también el archivo G-code"). El navegador lo sube con una compresión rápida
  y `onGcodeSubido` lo recomprime al máximo con Brotli (un G-code queda en
  ~12-16 %; un `.3mf` de Bambu, en ~55 % de lo que pesaba). El `.3mf` se
  guarda **entero** (placas, miniaturas, md5) para poder mandarlo después a la
  impresora tal cual; al bajarlo se vuelve a armar como un `.3mf` normal. El
  espacio usado (`suscripcion/actual.gcodeBytes`) se ve en "Tu plan y
  consumo" y en el consumo de la cuenta del panel. Borrar el producto borra
  sus archivos (`src/utils/archivosGcode.js`).
- **Enviar a imprimir desde el pedido:** en el detalle de un pedido, cada pieza
  cuyo producto de la Biblioteca tiene archivos G-code listos muestra **🖨 Enviar**
  (si no tiene, el botón no aparece). Abre el mismo panel de envío, con las
  cantidades y los colores pedidos como recordatorio. Las piezas nuevas guardan
  `bibliotecaId` (el producto del que salieron); las de pedidos anteriores se
  vinculan por nombre, y las piezas libres o de la Calculadora sin producto no
  tienen botón.
- **Impresión directa (conector):** desde el 📄 del producto, "🖨 Mandar" pone
  un archivo G-code en una cola (`users/{cuenta}/trabajosImpresion`) y el
  **Manager3D Conector**, un programa que corre en una PC del taller (carpeta
  `conector/`), lo manda a la impresora por la red local y **arranca a imprimir** (exige tildar
  "La cama está libre"); según el tipo de impresora, en cambio, se abre en un
  programa de laminado o se guarda en una carpeta. El programa se baja desde
  Configuración → Impresión directa (botón "Descargar el conector", Windows) y se
  vincula ahí mismo con un código de 8 caracteres (vale 10 minutos, un solo uso, hasta 5
  conectores por cuenta); desvincular lo corta. Impresoras: Anycubic Kobra 3 /
  3 V2 / S1 en modo LAN (solo imprime; con ACE se lee qué hay
  cargado y cada color va a un lugar con el mismo material; si la impresora
  rechaza la orden, se cancela para que no quede calentando), y
  **Guardar en una carpeta** siempre disponible para cualquier impresora (tarjeta SD, pendrive o carpeta de red; no hace falta cargar nada), impresoras con **Klipper/Moonraker** (Creality SparkX i7 y K1/K2, Elegoo Neptune 4, Sovol, Voron…) directo por su API (solo `.gcode`, arranca a imprimir), Anycubic Kobra **sin modo LAN** abriendo el `.gcode.3mf` en Anycubic Slicer Next (lo manda el propio programa, con la cuenta Anycubic; no sirve un `.gcode` suelto), y
  Bambu Lab abriendo el archivo en Bambu Studio / Orca (lo manda a la impresora el propio programa), por Bambu Connect o, experimental, por modo LAN + desarrollador. Un envío
  para **imprimir vence a los 10 minutos** en cola (con el conector cerrado, por
  ejemplo): pasado ese tiempo no se imprime y queda "Venció"; lo hacen cumplir las
  reglas de Firestore y el conector. Los de abrir en un programa o guardar en una carpeta siguen esperando. Las
  IP y códigos de acceso quedan sólo en la PC. Estado del conector (conectado si
  hizo su latido en los últimos 3 minutos) y de cada envío se ve en la app.
- **Datos para transferencia en los PDF:** con CBU/CVU o alias cargados en
  Mi emprendimiento → Datos bancarios (y "Mostrar en los PDF" tildado), el
  PDF del presupuesto y el del pedido suman "Datos para transferencia" al pie
  de la última página, arriba del nombre del emprendimiento y con un estilo
  liviano (separado del comprobante). En el pedido, **sólo si queda saldo  pendiente** (`src/utils/datosBancarios.js`).
- **Marca del catálogo:** en Catálogo web → "Marca del catálogo" se elige el
  **tamaño del logo** (chico 40 px, mediano 64, grande 96 o extra grande 128;
  `logoTamano`) y un **texto destacado**, como un eslogan o un gancho comercial
  (`eslogan`): hasta **3 líneas** de 60 caracteres (cada Enter es una línea) y con
  **tamaño a elección** (chico 11 px, mediano 14, grande 18 o extra grande 24;
  `esloganTamano`). Sale en el encabezado, debajo del nombre; sin texto, no se muestra
  nada. La frase "Elegí tus productos y armá tu pedido" va siempre **debajo de la
  línea divisoria** del encabezado (si la tienda acepta pedidos). La vista previa es el
  encabezado completo con los colores de la paleta del catálogo. Con un logo de más de
  64 px el encabezado deja de quedar fijo al desplazar, para no tapar la pantalla del
  celular. Se guardan en `catalogoTiendas/{uid}` (`src/utils/catalogoMarca.js`).
- **Pestañas del Catálogo web:** la pantalla tiene arriba, siempre a la vista, el
  **estado** (activo o inactivo) y la **dirección** del catálogo, y debajo dos pestañas:
  **Productos y pedidos** (solicitudes pendientes, selección de productos a publicar e
  historial; muestra entre paréntesis cuántas solicitudes esperan) y **Apariencia**
  (formato, marca, mensaje del catálogo desactivado y paleta). Es la que abre por
  defecto la primera vez; la elegida se recuerda en el navegador (`catalogo.seccion`).
  Los borradores de texto no se pierden al cambiar de pestaña.
- **Catálogo desactivado:** quien abre el link ve el **logo y el nombre** de la tienda
  (con su paleta), un título, un mensaje y, si la tienda tiene teléfono, un botón
  "Escribinos por WhatsApp". Por defecto dice "Estamos en mantenimiento" / "Estamos
  preparando novedades para vos. Volvé a visitarnos pronto, ¡te vamos a sorprender!".
  En Catálogo web → "Mensaje del catálogo desactivado" la tienda puede cambiar el
  **título** (hasta 60 caracteres) y el **mensaje** (hasta 5 líneas y 300 caracteres,
  `mantenimientoTitulo` y `mantenimientoTexto` en `catalogoTiendas/{uid}`), con vista
  previa; cada parte vacía vuelve al texto por defecto y "Volver al mensaje original"
  borra las dos. Un catálogo que no existe o no se puede leer muestra un aviso genérico,
  sin marca (`CatalogoEnMantenimiento` en `CatalogoPublico.jsx`).
- **Pedido enviado desde el catálogo:** la pantalla de confirmación ofrece "Avisar
  por WhatsApp" y **"Volver al catálogo"**, que vacía el carrito (el pedido ya se
  mandó, así no se repite por error) y conserva el nombre y el contacto por si arma
  otro.
- **Catálogo web público:** cada tienda tiene su catálogo en
  `/catalogo/{uid}`, que se ve sin login. Solo se publica lo que el dueño
  elige: nunca costos ni pedidos. Los visitantes pueden mandar solicitudes solo
  si el catálogo está **activo** y la tienda no pasó su límite de aperturas
  del ciclo (ver sección 2). Cada solicitud le llega por mail al dueño y a
  los miembros de la cuenta (`functions/triggers/onNuevaSolicitudCatalogo.js`).
- Cada apertura del catálogo suma al contador de aperturas del ciclo
  (`functions/http/registrarAperturaCatalogo.js`).

### Compras e inventario

- **Una compra es un ingreso tipo carrito:** varias líneas, cada una con su
  categoría (Filamento, Insumo, Accesorio, Equipo, Impuesto u Otro). Así un
  mismo pedido al proveedor con filamentos y boquillas es un solo ingreso.
  Las líneas se guardan en `lineas`; la compra además guarda un resumen
  (`desc`, `cat` = la única categoría o "Varios", `qty`, `precio` promedio,
  `total`) para los listados y el Resumen.
- **Las métricas y el filtro de Compras van por línea:** el total de una
  compra se reparte entre las categorías de sus líneas, y la compra aparece
  en cada categoría que tenga.
- **Todas las líneas tienen los mismos datos:** nombre, marca, color,
  cantidad y precio (marca y color son opcionales). En **filamento** (línea
  de Insumos con subtipo) el nombre es el tipo, de Configuración →
  Filamentos; en el resto es una descripción, de la lista de artículos de
  esa categoría (`cfg.articulosCompra`). El color sale de Configuración →
  Colores y las marcas son una sola lista para todas las categorías
  (`cfg.marcasFilamento`).
- **Lo que no existe se agrega desde la línea:** al guardar la compra, los
  tipos de filamento nuevos se suman a Filamentos (con el precio de la
  línea), los colores a Colores (con el tono elegido), y las marcas y los
  artículos nuevos a sus listas. También se sugieren dentro de la misma
  compra, en las otras líneas.
- Compras anteriores a las líneas se siguen leyendo igual: una compra común
  es una línea, y las de filamento con `items` son varias líneas de
  filamento (`lineasDeCompra`). Al editarlas y guardarlas pasan al formato
  nuevo.
- **Inventario:** se prende en Configuración → Aplicación → "Llevar
  inventario" (`cfg.inventarioHabilitado`) y suma la pestaña "Inventario"
  en Compras. Entran **todas las líneas salvo Impuestos** (filamentos,
  insumos, accesorios, equipos y otros: algunos se consumen y otros no, pero
  se sabe que se tienen) de las compras marcadas "Sumar al inventario"
  (`alInventario`): tildado por defecto en las compras nuevas; al editar se
  respeta lo que tenía (una compra vieja no entra sola).
- El stock **se calcula**: lo comprado más los movimientos
  (`users/{uid}/inventarioMovimientos`: **consumo**, **ajuste** por conteo
  físico y **baja**, con signo). No se guarda un stock aparte: editar o
  borrar una compra o un movimiento lo corrige solo. Cada artículo es la
  combinación de categoría (o filamento) + nombre + marca + color, sin
  distinguir mayúsculas ni espacios.
- **El filamento se lleva en gramos:** cada rollo comprado suma su peso
  (`pesoRollo` de la línea, 1000 g si no se cargó) y los consumos
  descuentan gramos. El costo promedio se muestra por kg. El resto de los
  artículos va en unidades.
- **Ajustar** registra la diferencia entre lo contado y el stock calculado;
  **Dar de baja** descuenta lo que se rompió o se vendió. Los **equipos** no
  se consumen ni se ajustan: sólo se dan de baja. Cada movimiento se puede
  deshacer desde el historial del artículo.
- **Carga inicial:** lo que ya se tenía antes de cargar compras se importa
  de un CSV (botón "Importar CSV" en el Inventario; formato y plantilla en
  `src/utils/importarInventario.js`). Cada fila válida es un movimiento
  **inicial** que trae la línea del artículo (`linea`, como una línea de
  compra) y **crea el artículo con su costo, como una compra, pero no es un
  gasto**: no aparece en Compras ni en las finanzas. Si el artículo ya
  existe, la cantidad se suma. Las filas con error no se importan. Todas las
  filas de una importación comparten un `lote` y se deshacen juntas desde el
  mismo modal (o de a una desde el historial). Opcionalmente suma a la
  configuración los tipos de filamento, colores, marcas y artículos nuevos.
- **Consumo de los pedidos:** al pasar un pedido a *completado* o *enviado*
  (desde la lista o el detalle) se propone descontarlo; también hay un botón
  en el bloque "Inventario" del detalle. Se estima el filamento **por versión**
  de cada producto: gramos por unidad × cantidad de la versión + desperdicio,
  con el color de la versión. En piezas multicolor hay una fila por material
  del G-code: el material con **más gramos va al "Color"** de la versión, el
  siguiente al **"Color 2"**, y los demás (o si la versión no tiene ese color
  cargado) quedan con el color del archivo. Los gramos salen de la pieza (las
  piezas nuevas los guardan al crearse) o, en pedidos anteriores, del producto
  de la Biblioteca con el mismo nombre. Para cada fila se sugiere el rollo del
  inventario con ese color (y tipo, si se conoce), el de más stock; los
  insumos del pedido se buscan por nombre. **Sólo se ofrecen los artículos con
  stock mayor a 0**: lo agotado o en negativo no aparece en la lista ni se
  sugiere. Todo es editable, y las filas que
  salen del mismo rollo se descuentan en un solo movimiento.
- Un pedido se descuenta **una sola vez**: los consumos quedan vinculados al
  pedido (`pedidoId`), y para volver a descontarlo hay que deshacer primero.
  Si no se elige ningún rollo ni insumo, el botón pasa a **"Confirmar sin
  descontar"**: pide confirmación y deja un movimiento `sinDescuento` (sin
  artículo ni cantidad) que marca el pedido como resuelto, así no se vuelve a
  proponer. En el detalle se ve "sin descuento" y se puede deshacer.
  Se puede descontar aunque no alcance el stock del artículo elegido (queda en
  negativo, para corregir con un ajuste); lo que no se puede es elegir uno que
  ya está en cero.

- **Stock mínimo:** hay un **mínimo por defecto** en Configuración →
  Aplicación → Inventario (`cfg.inventarioMinimoDefault`: `g` para
  filamento, `u` para el resto) y cada artículo puede tener uno **propio**
  (`cfg.inventarioMinimos[clave]`: número = propio, 0 = sin mínimo, null o
  ausente = usa el por defecto). Si el stock queda por debajo, la fila se
  resalta y la solapa muestra "Inventario (N)". Los equipos no llevan mínimo.
  "Exportar para pedir (Excel)" baja los artículos bajo el mínimo con el
  faltante para llegar al mínimo (en filamento, también en rollos enteros
  redondeados para arriba), el costo estimado con el costo promedio y el
  proveedor y la fecha de la última compra.

Código del consumo: `src/utils/consumoPedido.js`,
`src/components/modals/ModalConsumoPedido.jsx`,
`src/components/SeccionInventarioPedido.jsx`.

Código: `src/utils/inventario.js`, `src/components/ComprasPage.jsx`,
`src/components/modals/ModalCompra.jsx`,
`src/components/modals/ModalImportarInventario.jsx`.

### Facturación electrónica de los pedidos

Cada suscriptor puede emitir **Factura C** (monotributistas) de sus pedidos
con **su propio CUIT**, desde el detalle del pedido.

- **Quién la tiene:** solo las cuentas cuyo plan tiene activado
  "Facturación electrónica" (`planes/{id}.facturacionElectronica`, se prende
  por plan desde el panel admin, también en planes gratuitos o especiales).
  La prueba de 7 días no tiene plan, así que no factura. Una cuenta en modo
  lectura o bloqueada no puede emitir (sí ver y bajar las que ya tiene).
- **Cómo se habilita:** el suscriptor, en ARCA, **delega el servicio
  "Facturación Electrónica" al CUIT de Manager3D** (20262375065) y crea un
  punto de venta "Web Services". En "Mi emprendimiento" → pestaña "Facturación ARCA" carga CUIT, punto de
  venta y datos del emisor; el servidor lo verifica contra ARCA (delegación y
  punto de venta). Solo el dueño configura; el dueño y los miembros facturan.
- **Un CUIT, una cuenta:** la primera cuenta que configura un CUIT se lo
  reserva (`cuitsFacturacion/{cuit}`). Como la delegación es a Manager3D y
  no a una cuenta, sin esto otra cuenta podría facturar con un CUIT ajeno.
  Liberarlo es manual (ver operacion.md).
- **Una factura vigente por pedido.** Se puede volver a facturar solo si la
  anterior se anuló con nota de crédito, o si quedó con error y se descartó.
  No se descarta una factura "incierta" (ARCA pudo haberla autorizado): hay
  que reintentar, que primero lo consulta.
- No se factura un pedido cancelado ni uno "en verificación".
- La factura se precarga con las piezas del pedido, la **bonificación**
  (diferencia entre la suma de las piezas y el precio neto) y el **envío**
  como ítem; todo es editable (por ejemplo, facturar solo la seña). El
  receptor sale de la ficha del cliente: con CUIT se informa su condición
  frente al IVA; con DNI o sin documento, consumidor final.
- **El mail** con el PDF sale de la casilla de Manager3D con el nombre del
  emprendimiento, y las respuestas le llegan al suscriptor (plantilla
  `facturaEmprendimiento`).

Código: `functions/http/facturacionCuenta.js`, `functions/facturacion.js`,
`src/components/SeccionFacturaPedido.jsx`,
`src/components/modals/ModalFacturarPedido.jsx`,
`src/components/TarjetaFacturacionCuenta.jsx`.

### Totalizador de monotributo

En Mi emprendimiento → Facturación ARCA, la tarjeta "Facturación y monotributo"
(`src/utils/monotributo.js`, `src/components/TotalizadorMonotributo.jsx`):

- **Ingresos del mes:** Facturas C emitidas en **producción** (también las que
  después se anularon) − Notas de Crédito C emitidas + "otros ingresos" que el
  suscriptor carga a mano por mes (lo facturado fuera de la app,
  `empresa.ingresosExternos`). El mes sale de la fecha del comprobante.
- **Admin:** con "Incluir las facturas de Manager3D" tildado
  (`empresa.totalizadorConFacturasAdmin`) se suman también los comprobantes del
  panel admin (colección `facturas`: suscripciones y facturas manuales), que
  salen del mismo CUIT. Sólo lo ve una cuenta admin.
- El monotributo no tiene topes mensuales: se compara el **acumulado de los
  últimos 12 meses** con el tope anual de la categoría del suscriptor
  (`empresa.categoriaMonotributo`). Barra verde hasta el 70 % del tope,
  amarilla hasta el 90 %, roja después; dice qué categoría corresponde.
- En el **facturado por mes**, cada barra compara el mes con el promedio
  mensual de la categoría (tope anual / 12, marcado con una raya): verde por
  debajo, amarilla hasta un 20 % arriba, roja más arriba. Sin categoría
  elegida, compara contra el mejor mes de los 12.
- **Próxima recategorización:** en julio (12 meses al 30/06) o en enero (al
  31/12). Proyección: lo que ya está dentro de esos 12 meses + los meses que
  faltan al promedio de los últimos 3 meses completos.
- La tabla de categorías (`monotributo/categorias`: letra y tope anual, más la
  vigencia) la carga el admin en Administrador → Negocio y se actualiza
  cuando ARCA publica la nueva (cada semestre): **"Buscar en ARCA"** lee la
  página oficial (`functions/monotributoArca.js`), muestra los cambios contra
  lo cargado y el admin los aplica. Si la página no tiene el formato esperado,
  avisa y no propone nada. La leen todas las cuentas.
- Es orientativo: la recategorización también mira superficie, energía y
  alquileres.

---

## Personalizar pantallas (orden y secciones ocultas)

- Cada **persona** (el dueño y cada miembro del equipo) puede acomodar a su gusto el menú lateral ("⚙ Personalizar menú") y las pantallas que lo permiten ("⚙ Personalizar pantalla"): subir, bajar u ocultar secciones. Hoy: menú lateral, Resumen, Calculadora, Configuración (pestañas Aplicación y Herramientas), Mi emprendimiento (pestaña Emprendimiento), Catálogo web (pestañas Productos y pedidos, y Apariencia) y los detalles del pedido y del presupuesto.
- Se guarda en `preferenciasUi/{uid de la persona}`, **no en la cuenta**: cada uno arma la suya. Llega en tiempo real a sus otros dispositivos, con un aviso ("Pantallas acomodadas desde otro dispositivo"). Si la persona está personalizando esa pantalla, un cambio ajeno no le mueve nada hasta que termine. Cada pantalla se guarda por separado y gana el último cambio. El navegador guarda una copia sólo para dibujar al instante; nunca pisa lo del servidor (se sube una única vez si todavía no hay nada guardado).
- Es **sólo estético**: no da ni quita permisos ni funciones del plan, y se puede guardar aunque la cuenta esté en modo lectura o bloqueada. `firestore.rules` deja leer y escribir ese documento sólo a la propia persona, con forma limitada.
- Las secciones que alimentan un cálculo o tienen datos obligatorios son **fijas**: se mueven pero no se ocultan (en la Calculadora, todas menos "Importar archivo"; en el Resumen, el selector de período; en el Catálogo web, "Solicitudes pendientes", para no perder pedidos nuevos; en el pedido, Factura e Inventario, que tienen avisos y propuestas automáticas; en el presupuesto, Datos del interesado y Productos). Siempre hay un camino de vuelta: "Restaurar orden original" y la lista de secciones ocultas. Configuración y Mi emprendimiento (menú) no se pueden ocultar. Una sección nueva que se agregue en una versión posterior aparece en su lugar por defecto (`utils/layoutPantalla.js`).

## 9. Soporte: tickets

- **Quién:** cualquier cuenta, en cualquier plan y estado (también en modo
  lectura o bloqueada), y los miembros del equipo. El ticket queda en la
  cuenta (`cuentaId`, la del dueño si lo crea un miembro): todos los de la
  cuenta lo ven en **Soporte**.
- **Cómo:** Soporte → Nuevo ticket (categoría Error, Consulta, Facturación o
  Sugerencia, asunto y comentario obligatorios), o **Reportar** en cualquier
  aviso de error (los avisos de error duran 7 segundos para poder tocarlo).
- **Log:** la app registra en memoria los últimos 300 eventos de la sesión
  (errores de consola y de JavaScript, avisos de error, llamadas a Cloud
  Functions con su resultado, secciones y botones tocados). No registra lo
  que se escribe en los formularios; los textos se recortan y lo que parece
  un token se tapa. Con **Grabar el problema** se adjunta lo que pasó entre
  el inicio y el fin de la grabación; si no, los últimos 15 minutos (o, desde
  un aviso, lo que pasó hasta ese momento). Va con el contexto técnico:
  versión, sección, plan y estado, navegador, pantalla. El usuario puede ver
  lo que se envía antes de mandarlo.
- **Tope:** 5 tickets por día por usuario (día de Argentina).
- **Numeración:** TKT-0001, correlativa para todo el sistema.
- **Estados:** abierto → en análisis → respondido → cerrado. Los cambia el
  admin; responder pasa el ticket a *respondido* salvo que se elija otro.
- **Mails:** al crear, aviso al admin (con *reply-to* al usuario) y "recibimos
  tu ticket" al usuario; cada respuesta del admin le llega al usuario por mail
  y queda en el ticket. Plantillas `ticketNuevoAdmin`, `ticketRecibido` y
  `ticketRespondido` (editables desde el panel).
- El log (`tickets/{id}/adjuntos/log`) sólo lo ve el admin.
- **Avisos al admin dentro de la app:** el menú muestra en "Administrador" (y en
  la pestaña Tickets) cuántos tickets hay abiertos o en análisis, y cada ticket
  nuevo que entra con la app abierta aparece en un aviso emergente con "Ver"
  (`src/components/soporte/AvisosTicketsAdmin.jsx`). Los suscriptores no ven nada de esto.
- **Avisos al suscriptor:** cuando el admin le cambia el estado o le responde
  un ticket, el menú muestra en "Soporte" un contador rojo con los tickets con
  novedades sin ver, y en la lista cada uno queda marcado ("Nuevo") hasta que
  lo abre. Hay novedad si `actualizadoEl` es posterior a `creadoEl` y a lo ya
  visto; lo visto se guarda por persona en el navegador
  (`src/components/soporte/AvisosTicketsCuenta.jsx`).

Código: `src/utils/registroSoporte.js`, `src/utils/formatoTicket.js`,
`src/components/soporte/`, `src/components/admin/SeccionTickets.jsx`,
`functions/http/tickets.js`, `scripts/ticket.mjs`.

## 10. Administración

- Los admins se definen en la colección `admins/{email}` y **se agregan a mano
  desde Firebase Console**. Desde la app no se pueden crear.
- Las preguntas frecuentes (`faq`) y los planes (`planes`) son de lectura pública
  (la página de inicio, sin sesión, muestra las preguntas) y los edita solo un
  admin.
- **Plantillas de mail:** el admin edita el asunto y el cuerpo de cada mail en
  modo **visual** (escribiendo sobre el mail) o **HTML**. Las plantillas con una
  tabla que arma el sistema (`{{filasTabla}}`, los avisos internos) sólo se
  editan en HTML.
- **Boletín de novedades** (Administrador → Negocio): un mail a los
  suscriptores con el contenido de la plantilla `boletin`, que se reescribe
  para cada campaña.
  - Destinatarios: el email de cada cuenta (no los miembros del equipo), según
    los estados elegidos (prueba, activas, lectura, bloqueadas) **y** los
    planes tildados (cada plan de `planes` más "Sin plan", las cuentas que no
    tienen `planId`), sin repetidos y sin las **bajas**. Las dos condiciones se
    combinan: "Modo lectura" + "Boceto" son quienes usaron el plan gratuito y lo
    dejaron vencer; "En prueba" + "Sin plan", quienes se registraron y no
    eligieron nada. Si el envío no trae planes (clientes viejos), va a todos
    los planes. Cada envío guarda en `boletines/{id}` los `planes` usados. Las
    **bajas** (lista de emails que se carga a mano con quienes
    respondieron BAJA). El saludo es "Hola {nombre}," con el nombre de la
    ficha del suscriptor, o "Hola,".
  - Primero se manda una **prueba** al admin. Al enviar, el contenido se copia
    en `boletines/{id}`: editar la plantilla después no cambia un envío en
    curso.
  - Gmail permite unos 500 destinatarios por día: se manda de a **400 por
    vez** y, si quedan pendientes o Gmail corta por el límite, el envío queda
    **pausado** para reanudarlo otro día. Nunca se le manda dos veces a la
    misma persona en un mismo envío.
  - Las respuestas van al mail del admin.

## Varias tiendas en una misma cuenta

Código: `src/utils/tiendas.js` (reglas puras), `src/context/AppContext.jsx` (pestaña activa y listas filtradas),
`src/components/SelectorTienda.jsx` (pestañas y selector), `src/components/TarjetaTiendas.jsx` (configuración),
`firestore.rules` (`cuentaDeTienda`).

- Una cuenta maneja **hasta 2 tiendas** (`MAX_TIENDAS`), para todos los planes. La **principal** es la de siempre; la
  segunda se agrega en Mi emprendimiento → tarjeta "Tiendas" y vive en `cfg.tiendas` (id `t2`, con nombre, logo,
  teléfono, email, Facebook e Instagram propios). Sin segunda tienda la app se ve igual que antes (no hay pestañas).
- **Separado por tienda:** pedidos, presupuestos, productos de la biblioteca, clientes y catálogo web (con su propio
  link). Cada documento lleva `tiendaId`; el que no lo tiene es de la principal, así que no hizo falta migrar nada.
  Lo que se crea nace en la tienda de la pestaña activa (en "Todas", en la principal) y los formularios de pedido,
  presupuesto, cliente y producto traen un selector de tienda. Un pedido nace en la tienda de su presupuesto o de la
  solicitud del catálogo que lo originó; el cliente nuevo que se da de alta solo, en la tienda del pedido. Al editar,
  la tienda no se cambia.
- **Compartido por la cuenta:** impresoras y capacidad (la fila de producción y la ETA cuentan los pedidos de las dos
  tiendas), compras e inventario, facturación (mismo CUIT, dirección fiscal y datos bancarios), país y moneda,
  colores y combinaciones, paleta y demás configuración, usuarios con acceso y el plan.
- **Los límites del plan son de la cuenta:** pedidos por ciclo, monto facturado, productos de biblioteca, aperturas del
  catálogo, usuarios y G-code se suman entre las dos tiendas (los contadores no cambian: `registrarAperturaCatalogo`
  cuenta las aperturas de `{uid}_t2` en el contador de la cuenta).
- **Pestañas** `[Todas | Tienda A | Tienda B]` en Pedidos, Presupuestos, Clientes, Biblioteca y Resumen (en Catálogo web
  no hay "Todas": se administra el catálogo de una tienda a la vez). La elección es una sola para toda la app y se
  recuerda en el navegador.
- **Resumen por tienda:** las ventas y los pedidos salen de la tienda elegida. Las **compras no se reparten** (son de
  la cuenta), por eso sólo se descuentan en "Todas": en la pestaña de una tienda las compras quedan en cero (los cargos de plataformas de esa tienda sí se descuentan, dentro de "Costos Prod.") y se
  avisa en pantalla. El totalizador de monotributo es de la cuenta (un solo CUIT).
- **Catálogo web:** la tienda principal sigue en `catalogoTiendas/{uid}`; la segunda en `catalogoTiendas/{uid}_t2`
  (link `/catalogo/{uid}_t2`; cada tienda puede reservar su nombre corto `/{nombre}`, que apunta a su catálogo). Cada catálogo
  publica los datos de contacto y el logo de su tienda y los colores de la cuenta. Publicar productos en un catálogo
  no toca los de la otra tienda. Las solicitudes llegan al catálogo de cada tienda y el aviso por mail va a la cuenta.
- **PDF y mensajes:** los PDF de presupuestos y pedidos y el listado de productos llevan el nombre, el logo y el
  contacto de la tienda del documento; lo que la tienda no cargó (ej. el email) toma el de la principal. El CUIT, la
  dirección y los datos bancarios son siempre los de la cuenta. El mail "pedido listo" sale con el nombre y el email
  de la tienda del pedido.
- **Mover datos entre tiendas** (Mi emprendimiento → Tiendas → "Mover a otra tienda"; `src/utils/moverATienda.js`,
  `src/context/accionesTiendas.js`): para quien ya tenía datos al sumar la segunda tienda. Se eligen productos de la
  biblioteca de una tienda y pasan a la otra **con su stock** (es un campo del producto) y su copia del catálogo web
  (se borra la del catálogo de origen y, si estaba publicado, se crea en el de destino). Se arrastra lo que depende
  de ellos, siempre mirando sólo lo que está en la tienda de origen:
  - **Pedidos y presupuestos** que llevan un producto movido, o uno que ya está en la tienda de destino (quedó atrás
    en un movimiento anterior; aparecen aunque no se elija ningún producto): se mueven solos si todos sus productos de
    biblioteca van para ese lado (las piezas que no son de la biblioteca no cuentan). Si llevan además productos que
    se quedan, el suscriptor **decide uno por uno**: es obligatorio si incluyen un producto que se está moviendo, y si
    no, por defecto se quedan. La pieza se reconoce por el id del producto y, en pedidos viejos que no lo guardan, por
    el nombre (si está en las dos tiendas, se toma el de origen).
  - **Clientes** de esos pedidos y presupuestos (se buscan por nombre): se mueven si no les queda nada en la tienda de
    origen; si les queda algún pedido o presupuesto, se **copian** y figuran en las dos. Si la tienda de destino ya
    tiene uno con ese nombre, no se duplica.
  - Primero se escriben clientes, pedidos y presupuestos y al final los productos: si algo falla a la mitad, los
    productos siguen en origen y se puede repetir. Facturas y comprobantes siguen a su pedido; compras e inventario
    no cambian.
- **Mover a mano** (casillas en las listas de Pedidos y Presupuestos, sólo con dos tiendas;
  `components/BarraMoverTienda.jsx`, `planearDocumentos`): para lo que la herramienta no reconoce, por ejemplo
  pedidos con productos a los que después se les cambió el nombre. No mueve productos. Un pedido nacido de un
  presupuesto y ese presupuesto van juntos; los clientes siguen la misma regla (se mueven o se copian). Sólo se
  mueve lo tildado que está a la vista (pestaña, período y filtro actuales).
- **Quitar una tienda** sólo se puede si no tiene pedidos, presupuestos, clientes ni productos; al quitarla se borra
  su catálogo público.
- **Facturación ARCA:** el CUIT, el punto de venta y el emisor son de la cuenta (se factura con los mismos datos desde
  cualquier tienda). El listado de comprobantes (Mi emprendimiento → Facturación) lleva las mismas pestañas: cada factura
  y nota de crédito pertenece a la tienda de su pedido (`origen.pedidoId`), y si el pedido no se encuentra, a la principal.
  El totalizador de monotributo suma todo, porque el tope es por CUIT.

## Aviso por mail: pedido listo

Código: `functions/triggers/onPedidoListo.js` (trigger sobre `users/{uid}/pedidos/{id}`) y la decisión pura en
`functions/avisoPedidoListo.js`. Plantilla editable `pedidoListo` (panel admin → plantillas de mail).

- Se apaga y prende en Configuración → "Avisos a clientes" (`cfg.notificarPedidoListo`, **apagado por defecto**).
- Se manda cuando el pedido **pasa** a "Listo p/ entregar" (venía de otro estado). Crear un pedido ya listo o
  volver a guardar uno que ya lo estaba no avisa.
- Se busca al cliente por nombre (sin mayúsculas ni espacios de más) en la libreta. No se avisa si no está
  cargado, si no tiene mail válido o si tiene marcado "No enviarle notificaciones por mail"
  (`cliente.sinNotificaciones`). Esa marca vale para **todos** los avisos al cliente; las facturas de ARCA
  son la excepción y se mandan siempre que el cliente tenga mail.
- **Una sola vez por pedido**: se reserva `users/{uid}/avisosPedido/{pedidoId}` con `create()`. Si pasa a listo
  varias veces (por error o por volver atrás) sólo avisa la primera. Si el envío falla se libera la reserva.
- El mail sale de la casilla de Manager3D con el nombre del emprendimiento ("X vía Manager3D") y las
  respuestas van al email de la empresa (`empresa.email`). Con varias tiendas se usan el nombre y el email de la
  tienda del pedido, y el cliente se busca entre los de esa tienda.
- El mail nombra los productos (`{{productos}}`, armado con `textoProductos`: "Maceta (x2) y Llavero", hasta 3
  piezas y "y N productos más"). `{{numero}}` es el id interno del pedido y no se usa en la plantilla por defecto.

## Combinaciones de colores en las versiones de un pieza

Una versión de pieza lleva dos colores (`color` y `colorSecundario`). En los selectores de color de una versión (detalle
del pedido, armar pedido / agregar producto desde la Biblioteca y agregar pieza desde la Calculadora) las combinaciones
predefinidas (Configuración → Combinaciones de colores) aparecen como grupo aparte: elegir una carga **los dos colores a la
vez**, para no dejarla a medias (`src/utils/combinacionesColor.js`). "Agregar pieza" desde la Calculadora antes no tenía color
2: sólo guardaba el primero.

## WhatsApp desde un pedido

El botón WhatsApp de la lista y del detalle del pedido abre el chat del cliente (teléfono de la libreta) con el
mensaje "Hola Andrea! Te escribo por tu pedido de A | B | C." (`mensajeWhatsappPedido`, `src/utils/whatsapp.js`).
Nombra los productos del pedido (sin repetir y sin versiones) y no el número, que el cliente no conoce. Un pedido
sin piezas con nombre usa el número como antes.

## Dirección del catálogo con el nombre del emprendimiento

Código: `functions/http/nombreCatalogo.js` (función `reservarNombreCatalogo`), reglas puras en `functions/nombreCatalogo.js` (copia en `src/utils/nombreCatalogo.js`),
resolución en `CatalogoPublico.jsx`, vista previa en `api/catalogo-meta.js` y regla de ruta en `vercel.json`.

- Además del link de siempre (`/catalogo/{uid}`, que **sigue funcionando**), cada cuenta puede elegir un nombre: `manager3d.com.ar/{nombre}`.
  Se carga en Catálogo web → "Dirección de tu catálogo". El nombre se normaliza (minúsculas, sin acentos, espacios como guión),
  tiene de 3 a 40 caracteres y no puede ser una palabra reservada (rutas de la app, `admin`, `api`, `www`…).
- `catalogoNombres/{nombre}` = `{ uid, alias, hasta }`: lectura pública, escritura sólo de la función (que valida que ningún otro
  catálogo lo tenga, en una transacción). El nombre actual también se guarda en `catalogoTiendas/{uid}.nombreUrl`.
- Cambiar de nombre deja el anterior como **alias de la misma cuenta durante 30 días** (los links ya compartidos siguen abriendo); pasado
  ese plazo queda libre. Mientras el alias esté vigente nadie más lo puede tomar.
- Hace falta el catálogo activado (existir `catalogoTiendas/{uid}`) y la cuenta con plan activo o de prueba.
- La vista previa de WhatsApp (`api/catalogo-meta.js`) también entiende `/{nombre}`. La ruta `/{nombre}` la toma el catálogo público; la raíz
  `/` y las rutas reservadas siguen siendo de la app.

## Tienda con stock (catálogo web en formato "tienda")

Código: `src/utils/stock.js`, `src/components/StockPage.jsx`, `src/catalogo/VistaTienda.jsx` y el formato en
`CatalogoPublico.jsx`; la importación vive en `importarSolicitudComoPedido` (AppContext).

- **Formato:** Catálogo web → "Formato del catálogo": *Catálogo* (el de siempre, por defecto) o *Tienda*
  (`catalogoTiendas/{uid}.modo = 'tienda'`). Elegir Tienda prende también "Productos en stock" en Configuración.
- **Stock:** cada producto de la Biblioteca guarda `stock: [{ color, colorSecundario, cantidad }]` (una línea por
  variante; sin color = ''). Se carga en la sección "Productos en stock" (se prende con `cfg.stockHabilitado`). Es
  stock de producto terminado, distinto del Inventario de Compras (insumos). La copia pública del producto en
  `catalogoTiendas/{uid}/productos` lleva el stock, y se actualiza sola al editarlo.
- **La tienda:** categorías arriba como desplegables con sus subcategorías, grilla de fotos grandes con botón
  Comprar y ficha del producto. Por defecto muestra "En stock"; "Todo el catálogo" suma los productos a pedido. En
  la ficha, cada color indica cuántos hay en stock; lo que se pide de más de lo que hay queda "a pedido".
- **Menú de categorías:** las categorías que no entran en la barra van en un desplegable "Más". Un producto puede tener un tercer
  nivel, la **sub-subcategoría** (`subsubcat`, se carga al editar o guardar el producto en la Biblioteca, y sólo si tiene
  subcategoría): en el menú se abre como desplegable de su subcategoría. El catálogo de formato "Catálogo" no la usa.
- **Foto de cada color:** en Biblioteca → editar producto (con 2 o más fotos), "Foto de cada color" asigna a cada color una de las
  fotos del producto (`fotosColor: [{ color, colorSecundario, imagen }]`, `src/utils/fotosColor.js`). En la ficha de la tienda, al
  elegir un color se muestra su foto; sin foto asignada queda la que se estaba viendo. Se busca primero la combinación
  exacta (color + color 2) y si no, el color solo. Si se quita una foto del producto, su asignación se descarta al guardar.
- **Colores disponibles por producto:** en Biblioteca → editar producto → "Colores y fotos" se marcan los colores que tiene el
  producto (buscador incluido) y se activa "Mostrar en el catálogo sólo los colores marcados" (`limitarColores` +
  `coloresElegidos`, `src/utils/coloresProducto.js`). Con eso activado, el catálogo, la tienda y la carga de stock ofrecen sólo esos
  colores, tengan foto o no. Sin la opción, o sin ningún color marcado, se ofrecen todos. Los selectores internos de la app
  (pedidos, armar pedido) siguen mostrando todos los colores.
- **Color obligatorio:** en el catálogo y la tienda todo producto se pide con su color, tenga o no stock: cada unidad lleva su
  color elegido, se controla al agregar el producto (ficha / panel) y de nuevo al enviar el pedido, que lista los productos a los
  que les falta (`versionesSinColor`, `src/utils/coloresProducto.js`). La única excepción es una cuenta sin ningún color cargado en
  Configuración. El stock sigue la misma regla: cada línea de "Productos en stock" lleva su color (no se guarda sin él) y el stock
  viejo sin color se marca con una advertencia en esa pantalla y no se ofrece en la tienda hasta asignarle uno.
- **La compra** llega como solicitud en Catálogo web, igual que siempre; cada versión trae `deStock` (cuántas
  unidades salen de stock). Al **importar** la solicitud como pedido: `deStock` se revalida contra el stock real
  (se toma lo menor entre lo declarado y lo que hay; el visitante no es de fiar), esas unidades quedan **realizadas**
  en el pedido, lo que falta fabricar queda pendiente, y el stock se descuenta de la Biblioteca. Si todo salió de
  stock el pedido nace en "Listo p/ entregar"; si falta fabricar, en "Pendiente"; sin stock de por medio, en
  "En verificación" como siempre.
- El stock no se reserva al armar el carrito: se descuenta al importar. Dos compradores pueden pedir lo mismo a la vez;
  gana el que se importa primero y el otro queda con esa parte a pedido.

## Fabricar para stock y usar el stock en los pedidos

Código: `src/utils/usoStock.js`, `src/components/modals/ModalFabricarStock.jsx`, `ModalUsarStock.jsx`,
`ModalConsumoPedido.jsx` (con `produccion`), `StockPage.jsx`, `ModalArmarPedido.jsx`, `ModalPedidoDetalle.jsx`.

- **Fabricar para stock** (Productos en stock → **Fabricar**, para los productos que se imprimen; los productos sin
  impresión se cargan con "Editar stock"): se elige cuántas unidades de cada color se fabricaron (mismas reglas de color
  que el stock a mano: con colores en la cuenta, cada línea lleva el suyo). Con el **inventario prendido**
  (`cfg.inventarioHabilitado`) sigue el mismo paso que al completar un pedido: se estiman los gramos del producto por
  color (con desperdicio y multicolor), se elige de qué rollos e insumos sale cada cosa y, **al confirmar el descuento**,
  se registran los consumos y se suman las unidades al stock. Los consumos quedan en el historial del inventario como
  "Consumo" con la nota "Fabricación para stock · N u. de X" y sin pedido (`produccion: true`, `productoId`). Si no se
  elige ningún rollo, las unidades se suman igual al stock sin descontar nada. **Sin inventario prendido**, se suman
  directo. "Ahora no" cancela y no suma nada. Borrar un consumo desde el inventario devuelve el filamento, pero **no**
  saca las unidades del stock (eso se corrige con "Editar stock").
- **Usar stock en un pedido:** al **armar un pedido desde la Biblioteca**, cada producto con stock muestra "Tomar del
  stock" (apagado de entrada): toma lo que haya de **cada color elegido** en las versiones, hasta la cantidad pedida. En el
  **detalle del pedido**, cada pieza cuyo producto tiene stock de los colores de sus versiones y todavía le faltan unidades
  por hacer muestra **📦 Usar stock** (no en pedidos cancelados, completados o enviados): se elige cuántas tomar por versión.
  Las unidades tomadas **salen del stock del producto** (primero se baja el stock; si eso falla, el pedido no se toca),
  quedan **hechas** en la versión (`deStock` y `realizados`) y el pedido se guarda **enseguida**, sin esperar a "Guardar
  cambios". Un pedido nuevo con unidades de stock nace "en progreso", o "listo p/ entregar" si todo salió de stock. No
  hay reserva de stock ni se deshace desde el pedido (se corrige con "Editar stock").
- **Sin doble descuento:** las unidades de stock **no vuelven a descontar insumos** al completar o enviar el pedido (el
  estimado de consumo usa cantidad − `deStock`; un pedido hecho sólo con stock no propone el descuento). Vale también para
  las solicitudes de la tienda del catálogo (que ahora guardan `deStock` por versión). Lo que se cargó a mano con
  "Editar stock" sin pasar por "Fabricar" tampoco descuenta al venderse: si hace falta, se ajusta en el inventario.

## Plataformas de venta: cargos y liberación del dinero

Código: `src/utils/plataformasVenta.js`, sección "Plataforma de venta" de `src/components/modals/ModalPedidoDetalle.jsx`,
tarjeta "Plataformas de venta" de Configuración → Aplicación, sección "Plataformas de venta" de `ResumenPage.jsx`.

- Cada pedido puede indicar la **plataforma** por la que se vendió (Mercado Libre, Tienda Nube, etc.; sin elegir =
  venta directa, sin cargos). La lista es de la cuenta (`cfg.plataformasVenta`, editable; si nunca se tocó, la de
  `PLATAFORMAS_POR_DEFECTO`). El pedido guarda el **nombre**, así que renombrar o borrar una plataforma de la lista no
  cambia los pedidos viejos.
- Los montos se cargan **a mano en cada pedido**, sin cálculo automático (comisiones, impuestos y envío dependen de cada
  venta): `costoPlataforma` (costo de venta), `impuestosPlataforma`, `envioPlataforma` (costo de envío **a cargo del
  vendedor**; no es el campo "Envío" que se le cobra al cliente) y `fechaLiberacion` (cuándo la plataforma acredita el
  dinero). Vacío o negativo cuenta como cero.
- **Ganancia:** la del pedido (detalle y lista) y la **Ganancia neta del Resumen** descuentan los cargos, además de los
  costos de siempre. Las **ventas** no cambian: siguen siendo el precio neto.
- **Son costos de producción del Resumen:** por ser intangibles (no son compras), los cargos de los mismos pedidos que
  dan los costos (completados, listos o enviados con precio, dentro del período) se **suman a "Costos Prod."** (que
  muestra "prod. + plataformas") y no a "Compras/Insumos". Quedan registrados en la sección "Plataformas de venta",
  en "Cargos del período": una fila por concepto de cada pedido (costo de venta, impuestos, envío a cargo). No se
  descuentan dos veces: la ganancia resta los cargos una sola vez, aunque "Calcular gastos con el costo completo del
  producto" deje de restar las compras.
- **Por plataforma y por día:** "Dinero retenido por liberar" se agrupa por **plataforma** (orden alfabético) y, dentro de cada
  una, por **día de liberación** (el más próximo primero), hasta llegar al **cliente**: todo arranca **plegado** y se
  abre tocando cada renglón (plataforma → día → clientes), o con "Abrir todo" / "Cerrar todo". Cada plataforma muestra
  su total, cuántos pedidos y su próxima liberación, y cada día cuánto se espera recibir ese día, para controlarlo día
  por día contra lo que informa cada plataforma. Con más de una plataforma con dinero retenido aparece un **filtro por
  plataforma** (el título y los totales siguen al filtro; las tarjetas de arriba siguen mostrando todo). Un pedido se
  cuenta en el día de su fecha de liberación; ese mismo día **sigue en la lista** (la plataforma puede acreditar a última
  hora) y recién sale cuando pasa el día.
- **Detalle plegable:** "Dinero retenido por liberar" (abierto de entrada) y "Cargos del período" (cerrado) se abren y
  cierran tocando el título, y recuerdan en el navegador cómo quedaron.
- **Liberación del dinero:** lo que la plataforma tiene que acreditar es el precio neto menos los cargos (el envío que
  paga el cliente se considera de paso hacia el correo). Mientras `fechaLiberacion` sea hoy o posterior el pedido muestra
  "libera dd/mm" ("libera hoy" el mismo día) y suma a **Por liberar** del Resumen (sección "Plataformas de venta": cargos del período, monto
  retenido, próxima liberación y la lista, la más próxima primero). El pedido pasa a "liberado" recién cuando termina el día de la fecha. No
  depende del período elegido. Los pedidos cancelados o en verificación no cuentan.
- **Unir pedidos:** los cargos se suman, la plataforma es la del pedido que se conserva (o la del otro, si no tenía) y la
  liberación es la fecha más tardía.

## Archivos compartidos entre productos

Código: `src/utils/archivosCompartidos.js`, `src/utils/archivosGcode.js`, `src/components/ArchivosCompartidos.jsx`,
`functions/triggers/onGcodeSubido.js` (`borrarArchivosDeProducto`).

- Un mismo G-code / 3MF puede usarse en **varios productos** (también de tiendas distintas): se guarda y ocupa
  espacio **una sola vez**. La ficha lleva `productoIds`; sin esa lista, vale su `productoId`.
- Desde 📄 de un producto: **"Usar un archivo ya subido"** (el de otro producto) o **"Compartir"** (elegir en qué
  otros productos usar uno).
- Al **subir** un archivo idéntico a otro guardado (misma huella SHA-256) no se vuelve a subir: se asigna el que ya
  estaba. Los subidos antes de esta función no tienen huella.
- **"Buscar archivos repetidos"**: compara los que coinciden en formato y tamaño bajándolos (un 3MF, por lo que
  tiene adentro) y, con confirmación, deja una sola copia usada por todos esos productos y borra el resto. Un archivo
  con un envío a impresora en curso no se borra.
- La **✕** quita el archivo del producto; sólo se borra (y libera espacio) cuando no lo usa ningún otro. Lo mismo al
  borrar un producto de la Biblioteca.

## Envío de G-code desde un pedido

- El botón "🖨 Enviar" de una pieza lista **todos** los archivos G-code de su producto (no sólo uno), cada uno con su botón Enviar.
- Cada envío queda registrado en la pieza (`gcodeEnvios`: archivo, trabajo, fecha, impresora y tipo: imprimir, subir a la impresora, guardado en carpeta o abierto en el programa). Los archivos ya mandados se **marcan** con el estado (en cola, imprimiendo, enviado, guardado…) y la fecha, y el botón pasa a "Mandar de nuevo", que pide confirmación. Un envío que falló, venció o se canceló NO cuenta como enviado. El botón del pedido muestra "✓ n/total".
- El estado en vivo sale del trabajo de impresión mientras exista; si se lo quitó de la lista de envíos, la marca queda como enviado.

## Agregar productos a un pedido existente

- Al agregar productos a un pedido que ya existe (desde la Biblioteca con "Agregar producto", o una pieza de la Calculadora), se guardan enseguida y se abre el detalle del pedido con un aviso. Ahí, **Guardar cambios** los deja; **Cerrar**, la ✕ o Esc los **quitan** y el pedido vuelve a como estaba antes de agregarlos (sólo lo último agregado). Si desde la Calculadora se elige "Seguir acá" en lugar de ver el pedido, ya no hay nada que deshacer.

## Notas internas de un producto

- Cada producto de la Biblioteca tiene un campo **Notas internas** (`notasInternas`, hasta 2.000 caracteres), en "Editar producto" y al guardar un producto nuevo desde la Calculadora. Es **privado**: sólo lo ven el dueño y los miembros de la cuenta. A diferencia de "Descripción / notas" y "Descripción extendida", **nunca va al catálogo público**: `proyeccionCatalogoProducto` (AppContext) arma la copia pública con una lista explícita de campos, y una prueba automática (`pruebas/funciones-nuevas.test.js`) falla si alguien agrega ahí las notas o los costos.
- En el detalle de un pedido, las piezas cuyo producto tiene notas muestran un botón **📝 Notas** (junto a 🖨 Enviar) que las abre en sólo lectura (`ModalNotasProducto.jsx`). Se leen del producto actual de la Biblioteca; se editan ahí. Al reemplazar un producto desde la Calculadora, si el formulario deja las notas vacías se conservan las que ya tenía.

## Unir pedidos de un mismo cliente

- **Aviso, nunca unión automática.** Al crear un pedido nuevo (a mano, desde la Biblioteca, desde la Calculadora o importando una solicitud del catálogo web) para un cliente que ya tiene un pedido **abierto** (en verificación, pendiente, en progreso o listo), la app muestra un aviso con esos pedidos y deja elegir: crear el pedido nuevo igual, o cancelar y sumarlo al existente ("Pedido destino" / "Agregar a un pedido"). El cliente se compara por nombre sin mayúsculas ni espacios de más; en el catálogo manda el teléfono del cliente ya cargado. En la lista de Pedidos, un pedido abierto cuyo cliente tiene otros abiertos muestra "⚠ +N abiertos".
- **Unir después:** en el detalle de un pedido abierto, el botón **Unir pedidos** lista los demás pedidos abiertos (primero los del mismo cliente), muestra cómo queda el resultado y pide confirmación (con un segundo aviso si son clientes distintos). Código: `ModalUnirPedido.jsx`, `utils/unirPedidos.js`.
- **Qué pasa al unir:** el pedido actual se conserva y suma las piezas, el precio, el envío, lo abonado, los insumos y las notas del otro; los descuentos se pasan a monto y se suman; el estado queda en el **menos avanzado** de los dos; las fechas, en las más tempranas. El otro pedido queda **cancelado** con la marca "unido al pedido #N" (los pedidos no se borran) y la nota correspondiente; el pedido que absorbe guarda `unidos` y sus piezas nuevas `unidaDe`. Los dos cambios se guardan en un solo lote (o se guardan los dos o ninguno).
- **No se unen:** pedidos enviados, completados o cancelados (ya tienen entregas, cobros y consumo de inventario) ni pedidos con factura emitida (la factura quedaría con otras piezas y otro total).

## Campos numéricos: cantidades y montos nunca quedan vacíos

- Todos los campos de cantidad y monto de la app usan `CampoNumero` (o `CampoMoneda`, para plata con formato) en vez de un `<input type="number">` común. Mientras se escribe, **se puede borrar todo el número** y escribir otro (las flechitas del navegador siguen funcionando); antes, los formularios que guardan 0 o 1 cuando el campo queda vacío volvían a mostrar ese valor al instante y siempre quedaba un dígito.
- Al **salir del campo vacío**, se completa con el `min` del campo si es mayor a 0 (una cantidad con mínimo 1 queda en 1) y, si no, con **0**, así que nunca hay una cantidad o un monto vacío o `null` (`valorAlDejarVacio` en `utils/campoNumerico.js`). El `onChange` del formulario se entera como si se hubiera escrito a mano.
- Excepción deliberada, con `permitirVacio`: el campo donde vacío **significa** algo, como el stock mínimo por defecto del inventario (vacío = sin mínimo). Los campos de administración (límites de planes, cupos y descuentos de códigos promocionales y de revendedores, donde vacío es "sin límite" o "sin descuento") siguen siendo campos comunes.
- **Pegar un monto** (`numeroPegado` en `utils/campoNumerico.js`): los dos campos interpretan lo pegado antes de que el navegador lo toque, porque un campo numérico no entiende "5.496,47". Con punto y coma, el de más a la derecha es el decimal; con una sola coma, es decimal ("12,5"); con puntos solos, varios son miles y uno solo con tres dígitos detrás ("1.500") también, salvo que empiece con 0 ("0.125"); el símbolo de moneda y los espacios se ignoran. Un "1,500" con una sola coma se toma como 1,5, como se escribe acá.
- Al sumar un campo numérico nuevo, usá `CampoNumero` o `CampoMoneda` y no un `<input type="number">`. (`src/components/CampoNumero.jsx`, `src/components/CampoMoneda.jsx`, `pruebas/campo-numerico.test.js`.)

## Paleta personalizada de colores

- En Configuración, "Paleta personalizada" permite retocar **7 colores** de la paleta elegida (se guardan en `cfg.paletaCustom` y se aplican por encima de la paleta base; al elegir otra paleta se reinician con los valores de esa): **Fondo**, **Tarjetas**, **Acento 1**, **Acento 2** y los tres textos: **Texto** (títulos de página, de formularios y del encabezado), **Texto de apoyo** (`text2`: subtítulos y descripciones) y **Etiquetas y títulos** (`text3`: títulos de tarjeta, etiquetas de campos y encabezados de tablas). Las cuentas con una paleta personalizada guardada antes de sumar los dos textos nuevos los siguen tomando de la paleta base hasta que los retoquen. Los otros 11 colores (bordes, avisos, errores, etc.) siempre salen de la paleta base. Una prueba automática exige que toda paleta defina los 7 con un color válido.

### Paleta del catálogo web

- Igual que la de la app, la paleta del catálogo (Catálogo web → Paleta del catálogo, `catalogoConfig.paletaCatalogo`) tiene **7 colores editables**: Fondo, Tarjetas, Acento 1, Acento 2, **Texto**, **Texto de apoyo** (eslogan y descripciones) y **Etiquetas y frase** (la frase de arriba de los productos y los textos más suaves). La vista previa usa esos colores reales. Una paleta del catálogo guardada antes de poder elegir los dos textos nuevos los **calcula sola** mezclando el texto con el fondo (75 % y 60 %), así nunca quedan ilegibles sobre un fondo distinto del de siempre (`textosSecundariosDe` en `utils/catalogoMarca.js`, lo usan el catálogo público y el editor).

## Conector: un solo destino, abrir en el slicer de la marca

- Al cargar una impresora en el conector se ofrece **un solo destino: "Abrir en el slicer de tu marca"** (`drivers/slicer.js`), con un desplegable de **marca**: Bambu Lab (Bambu Studio u Orca), Anycubic (Slicer Next), Creality (Creality Print), Elegoo (ElegooSlicer), Prusa (PrusaSlicer), QIDI (QIDI Studio), Flashforge, Snapmaker y **Otra marca**. Todas las marcas se manejan igual: el conector guarda el archivo en la PC y lo abre en el programa de laminado, donde se revisa el perfil, se lamina y se manda a la impresora con el flujo oficial de la marca (sin depender del protocolo de cada impresora). **Guardar en una carpeta** sigue estando siempre.
- **Cómo encuentra el programa:** el de la marca elegida se busca solo (registro de Windows y carpetas de instalación habituales). Si no lo encuentra, o está en otro lugar, o la marca no está en la lista, se escribe la **ruta del .exe** en "Programa". Con "Otra marca" y sin ruta, se usa el programa que la PC tenga para los `.3mf`. Los nombres de programa de Bambu y Anycubic están verificados en uso; los demás se buscan por su nombre habitual y la ruta manual siempre alcanza.
- **Destinos anteriores:** el envío directo (Kobra por LAN, Bambu por LAN, Klipper/Moonraker), Bambu Connect, "abrir en Bambu Studio" y "abrir en Anycubic Slicer Next" y el explorador de puertos **ya no se ofrecen** al cargar una impresora (quedan ocultos en el panel), pero **siguen funcionando** en las impresoras que ya estaban cargadas. El motivo: en las Creality el envío directo arrancaba pero la impresora se pausaba a los segundos porque se salteaba su rutina de arranque, y cada marca exigía una prueba distinta.
- **Un proyecto `.3mf` sin laminar** (con el perfil de impresión incluido) **nunca se manda directo a una impresora**: sólo a un programa de laminado o a una carpeta. Un `.3mf` laminado (`*.gcode.3mf`) o un `.gcode` sí pueden ir directo a las impresoras viejas que los aceptan. La regla está en `utils/formatoEnvio.js` (`puedeRecibir`), la usa `impresorasPara`, y si ninguna impresora cargada puede recibir el proyecto, el panel de envío lo explica.

## Tipos de archivo y colores del conector

- **Tipos de archivo con insignia:** en las listas de archivos (Biblioteca → 📄, 🖨 Enviar de una pieza del pedido, el selector de archivo y la lista de envíos) cada archivo lleva una insignia con ícono y color propios, para no confundir archivos que se llaman igual: **📄 G-code** (azul, `info`), **📦 3MF laminado** (verde, acento; `*.gcode.3mf`, listo para imprimir) y **🧩 Proyecto 3MF** (ámbar, aviso; `.3mf` sin laminar, se abre en el slicer). Los colores salen de la paleta de la app. La clasificación es `tipoDeArchivo` en `utils/formatoEnvio.js`; las filas del envío desde el pedido muestran además la fecha en que se subió.
- **El conector usa la paleta de la app:** la app (componente `SincronizarTemaConector`, siempre montado) deja en cada conector vinculado, en `users/{cuenta}/conectores/{id}.tema`, los colores de la paleta que se usa (la elegida más los retoques de "Paleta personalizada"); el conector los escucha, los limpia (`conector/src/tema.js`: sólo nombres simples y valores hex o rgb), los guarda en su configuración y el panel los aplica como variables de color. Se actualiza solo al cambiar la paleta y al vincular un conector nuevo. Requiere la regla de Firestore que permite a la cuenta escribir `tema` (un mapa) en su conector: si todavía no está desplegada, la app deja de intentarlo en esa sesión y el panel conserva sus colores de siempre.

## Herramientas de modelado de STL: separar por colores

Sección "Separar por colores": parte un STL o 3MF en piezas para imprimir
cada color por separado (y armarlas con encastres) o para mandarlo armado a
una impresora multicolor. Es la primera de las herramientas de modelado que
se venden como beneficio del plan.

- **Quién la tiene** (`utils/accesoHerramientas.js`): las cuentas cuyo plan
  tiene activado "Herramientas de modelado" (`planes/{id}.herramientasStl`,
  se prende por plan desde el panel admin). Las cuentas **en prueba sin plan
  asignado** también, para conocerla antes de pagar; si la cuenta en prueba
  ya tiene plan, manda el plan. En **lectura o suspendida, no**. El admin
  siempre. Sin acceso, la sección muestra qué hace y el botón "Ver planes";
  al elegir plan, los que la incluyen lo dicen.
- **Es sólo del navegador:** el archivo no se sube ni se guarda nada en
  Firestore o Storage, así que el control de acceso es del cliente y no hay
  reglas que tocar.
- **Cómo corta:** se marca la zona con la varita (sigue la superficie y se
  frena en los pliegues de más del ángulo elegido; con "frenar sólo en los
  valles" toma los cantos hacia afuera, como una letra en relieve entera),
  con pincel o borrando. El corte sigue las aristas de la malla, así que la
  pieza y el resto comparten el mismo borde. "Afinar malla" parte los
  triángulos largos (sin cambiar la forma) para marcar con más detalle.
- **Cierre plano:** la pieza termina en una tapa plana a la profundidad
  elegida por debajo del punto más hundido de la zona; se imprime apoyada
  sobre esa tapa. No se permite si la zona se dobla hacia atrás (más del 1 %
  del área mirando en contra): ahí se pide cierre curvo.
- **Cierre curvo:** la pieza copia la superficie hacia adentro la
  profundidad elegida. No lleva encastre (se pega o se imprime con AMS).
- **Encastres** (sólo con cierre plano): perno, doble perno o llave cuadrada
  (no gira). El perno sale del fondo del hueco en el resto y el agujero queda
  en la pieza, con holgura radial por material: PLA 0,15 mm, PETG 0,2, ABS/ASA
  0,2, TPU 0,25, o una propia; el agujero es 0,3 mm más profundo que el
  perno. Se ubica donde la tapa tiene más lugar, con al menos 0,8 mm de pared
  alrededor; si no entra, no se corta. Si la pieza es fina, el perno se acorta
  para dejar 0,8 mm de pared hasta la cara visible (mínimo 1 mm de alto).
- **Revisión antes de aplicar:** la pieza y el resto tienen que ser sólidos
  cerrados (si no, no se puede aplicar). Se avisa en rojo dónde el fondo del
  hueco queda a menos de 0,8 mm del otro lado del modelo; ahí se puede
  "Aplicar igual". Los cortes se acumulan y se pueden deshacer.
- **Exportar:** ZIP con un STL por pieza o un 3MF con un color por pieza, en
  posición original (en Bambu Studio / Orca se abre como un objeto con una
  parte por color) o para imprimir (las piezas con tapa plana acostadas
  sobre ella y todas en fila).
- Código: `utils/mallas3d.js` (lectura, escritura y revisión de mallas),
  `utils/separarPiezas.js` (selección, corte, encastres y revisión),
  `components/herramientas/`.

## Herramientas de modelado: tarjetas plegables

- Los pasos de **todas** las herramientas (Llaveros y toppers, Imagen a llavero, Separar por colores, Modificador de
  superficies y Jarros porta-lata) son **tarjetas plegables que arrancan cerradas**: se abren tocando el título
  (`TarjetaColapsable` con `conservar`). Al cerrarse **no se desarma el contenido** (sólo se oculta), así no se
  pierde lo escrito, el archivo cargado ni el punto elegido de un editor. No se recuerda cuál quedó abierta:
  siempre se vuelve a empezar compacto. En Jarros, cada tarjeta cerrada muestra un **resumen** de lo elegido
  (medidas de la lata, silueta, forma del asa, nombre del cartel, impresora). En Separar por colores, la tarjeta de
  "Cortar" (con su propio encabezado) no es plegable.

## Jarros porta-lata (herramienta de modelado)

Pestaña "Jarros porta-lata" de Herramientas (Fases 0 y 1 del plan en
`docs/plan-generador-jarros.md`, que tiene el recorrido completo de fases). Arma un jarro
con el hueco para una lata y exporta para imprimir. Es sólo del navegador, como las otras
herramientas, y **usa el mismo permiso de plan** (`herramientasStl`, `utils/accesoHerramientas.js`, con
`PuertaPlan`).

- **Lata y hueco:** se elige una lata de la lista (250 a 946 ml; la de **500 ml, de 70 × 170 mm**, es
  la de arranque) o **"Medida propia"**. El **diámetro y el alto del hueco se pueden escribir a mano**:
  el hueco es el diámetro de la lata más una **holgura** (0,5 mm de arranque) y escribir cualquiera
  de los dos pasa a "Medida propia". Pared (desde 1,2 mm) y fondo del cuerpo.
- **Silueta del cuerpo:** siete formas de lista (recto, más ancho arriba, más ancho abajo, barril, cintura,
  copa y base ancha) o **a tu gusto** con un **editor de puntos**: cada punto es una altura (0 base a 1 borde)
  y cuánto se **ensancha sobre la pared** (0 a 30 mm), así que la pared nunca queda más fina que la pedida; se
  pueden agregar (hasta 8) y quitar puntos, y la curva pasa suave por ellos (interpolación monótona, sin
  pasarse). Hay un aviso si la pared exterior se abre **más de 45°** hacia arriba (necesita soportes).
- **Abertura en el fondo:** un agujero pasante (desde 4 mm; deja al menos 6 mm de aro) para empujar la lata hacia
  arriba y sacarla. 0 = sin abertura.
- **El diseño es una lista de piezas** (cuerpo, asa…), cada una con su malla, su color y una marca
  **desmontable**. Cada pieza trae además su malla "de impresión", apoyada como se imprime (el asa,
  acostada sobre su lado, sin soportes). Es la base de las piezas desmontables que se van sumando.
- **Asa:** por defecto va **pegada**: sus extremos se meten en la pared (hasta 2 mm, sin llegar al hueco)
  y se imprime junto al cuerpo. Con **"Asa desmontable (con encastre)"** el cuerpo lleva **dos placas de
  montaje** con una ranura rectangular (que deja 1,2 mm de pared hacia adentro) y el asa trae **una espiga
  en cada extremo**, con una **holgura de encastre** (0,3 mm de arranque; se ajusta con una prueba de
  impresión). Las placas siguen la silueta del cuerpo (se apoyan donde la pared está más lejos del eje).
- **Forma del asa:** cinco formas de lista (clásica, en D, oreja, angular y **sin soportes**) o **a tu
  gusto** con un **editor de curva**: puntos que se arrastran sobre una cuadrícula (hacia afuera y de
  abajo hacia arriba, hasta 8), **doble clic = esquina viva**, agregar y quitar puntos. Cada extremo
  arranca con un **tramo recto horizontal de 4 mm** pegado a la pared (así el encastre apoya plano). Además:
  cuánto sobresale, ancho, grosor, distancia de cada extremo al borde y a la base, redondez de la sección,
  **más gruesa en los extremos** (100 a 160 %, 115 % de arranque) y **giro alrededor del jarro**
  (de qué lado sale).
- **Aviso de soportes del asa:** se calcula sobre la curva real: se suma el largo (mm) de los tramos con menos
  de **40° de inclinación** (se pintan en rojo en el editor; los tramos rectos de arranque no cuentan). Hasta
  **12 mm** se imprime sin soportes (cada giro deja unos 5 mm casi planos, que se aguantan como puente); más
  de eso avisa cuántos mm son y propone la forma "Sin soportes" o hacer el asa desmontable e imprimirla
  acostada. También avisa si la curva se cierra tanto que se pliega sobre sí misma para ese grosor (radio de
  curvatura menor que la mitad del grosor más 0,5 mm).
- **Nombre y cartel (Fase 2):** "Con cartel con el nombre" (apagado de arranque). El **nombre** puede tener
  **hasta 4 renglones de 30 letras** (Enter = renglón nuevo) y usa las mismas **tipografías** que Llaveros
  (o una propia que se lee en la compu y no se sube), con alto de letra, letras más gruesas,
  mayúsculas/minúsculas y la **separación entre renglones** (1,35 de fábrica). **Alineación** del texto
  (`cartelAlineacion`): izquierda, centrada (de fábrica), derecha, **ambos márgenes** (cada renglón llena el
  ancho del más largo y el último queda a la izquierda) y **ambos márgenes (todo)** (llena también el último). Para
  llenar el ancho se reparte lo que sobra entre las **palabras**; un renglón de **una sola palabra** se estira
  repartiendo el espacio entre las **letras**. El cartel "ajustado" se mide con el renglón más largo y el
  alto total. **Seis formas** (placa, pastilla, óvalo,
  cinta, hexágono y etiqueta), en tamaño **ajustado a las letras** (con un **espacio alrededor**; cada forma
  agrega lo que necesita para que el texto entre) o **medida propia** (avisa si el nombre no entra). Grosor de
  la base, **relieve** de letras, borde y remaches, **bisel** (el borde de arriba en tres escalones),
  **arco** (sube o baja el centro) y **onda**, **borde levantado** (con su ancho) y **remaches** (2 a los
  costados o 4 con arriba y abajo, con tapa redondeada). Se ubica con la **altura** (del fondo al centro) y el
  **giro alrededor** del jarro (0 = de frente); si se sale por arriba o por abajo se corre, y no puede dar más
  de unos 170° de vuelta (se achica y avisa). También se **mueve agarrándolo en la vista 3D**: tocar el
  cartel y arrastrarlo sobre el jarro lo hace seguir el puntero en vivo (gira alrededor del eje y sube o
  baja) y al soltar se suman lo que se movió al giro y a la altura (con "Deshacer"). El arrastre usa el
  cuerpo del jarro como superficie (el puntero se apoya en la pared), y no está activo con la vista
  **Despiece** (ahí se mueve todo junto). Mientras se arrastra no se vuelve a calcular el jarro: el cartel
  se mueve como un bloque y al soltar se arma de nuevo con la silueta exacta. Para poder **hacer ajustes
  chicos seguidos**: cada arrastre se **suma** al anterior aunque el jarro todavía se esté rearmando; la
  **cámara no se reencuadra** al mover el cartel, el asa o la silueta (sólo al cambiar el tamaño de la lata,
  `claveEncuadre`); y la forma del cartel (plana, con arco y onda) se guarda aparte de su colocación, así moverlo
  sólo lo vuelve a envolver y no recalcula las letras, el borde ni la cavidad.
- **Emblemas (Fase 3):** "Con emblema" (apagado de arranque). Un **símbolo** de lista (estrella, corazón, escudo,
  rayo, luna, gota o corona) sobre un **respaldo** (círculo, cuadrado, hexágono, octógono o **sin respaldo**, donde el
  símbolo mismo es la pieza). Tamaño del símbolo (alto, 10 a 80 mm), espacio alrededor, grosor, relieve, bisel y
  borde levantado. **De 1 a 4 emblemas repartidos parejo** alrededor del jarro desde el **giro** elegido (0 = de
  frente, como el cartel; 180 = atrás), a una **altura** común. Se arman planos y se **envuelven** sobre la silueta,
  igual que el cartel. Cada emblema es **una pieza** ("Emblema", "Emblema 1"…) con partes de color (respaldo,
  borde y símbolo). **Desmontable** (de arranque): el cuerpo lleva una cavidad por emblema (contorno del respaldo
  más la holgura de encastre) y el emblema se imprime parado, aparte; **pegado**: apenas se mete 0,6 mm en la pared.
  Avisos: se corre si se sale por arriba o por abajo, no entran varios uno al lado del otro, se pisa con el cartel o
  con el asa. No se arrastra en la vista 3D (sólo el cartel).
  **Símbolo propio (SVG):** se puede subir un archivo `.svg` (hasta 300 KB) desde la compu; se lee en el navegador y
  **no se sube a ningún servidor** (`utils/svgSimbolo.js`, con el lector de SVG de three). Se usan las **formas rellenas**
  (con sus huecos; los trazos sin relleno se ignoran, hay que convertirlos a contorno en el programa de dibujo), de
  cualquier color, y todo entra en el tamaño del símbolo (lado mayor) manteniendo la proporción. Se rechazan los archivos
  que no son SVG, sin formas rellenas, de más de 300 KB o con más de 30000 puntos. Un SVG que ya no se pueda leer al armar el
  jarro no lo rompe: se usa la estrella y se avisa. El texto del SVG vive en los parámetros (`emblemaSvg`, `emblemaSvgNombre`);
  por ahora el diseño no se guarda entre sesiones.
- **Estilos y diseños (Fase 7):** tarjeta "Estilos y diseños" (`utils/jarrosDisenos.js`). *Estilos listos para usar:* Cervecero,
  Vikingo, Navideño, Rústico de madera, Fibra de carbono, Panal de miel y Minimalista. Un estilo **reemplaza el diseño** a partir del jarro
  de fábrica (silueta, textura, asa y complementos, cartel, emblemas, aros y colores) pero **conserva la lata** (medidas, pared, fondo,
  abertura y holgura) y los ajustes de impresión; se puede deshacer con "Deshacer". *Mis diseños:* un diseño son los parámetros del
  jarro (saneados) en JSON; se guarda en la cuenta, colección `users/{uid}/disenosJarro` (`nombre` hasta 60 letras, `datos` hasta 700 KB y
  `miniatura`, una foto de 160 px del visor, hasta 60 KB), con **hasta 30 por cuenta** (lo controla la app), y se puede reemplazar uno del mismo nombre
  (pide confirmar). Dueño y miembros los comparten; en modo lectura o suspendida no se escribe (mismas reglas que clientes). Al abrir uno
  se sanea todo (lo raro vuelve a su valor de siempre). Se escuchan sólo mientras la lista está abierta. *Compartir:* "Descargar este
  diseño" baja un archivo `.jarro.json` (formato `manager3d-jarro`, versión 1) con todos los parámetros —también el SVG o el símbolo propio de
  los emblemas— y "Abrir un diseño compartido" lo lee (hasta 800 KB), rechaza lo que no sea un diseño de Manager3D y sanea el contenido. No
  lleva una tipografía propia cargada de la compu (el archivo no la incluye).
- **Impresión y costos / Guardar en la Biblioteca (Fase 6):** tarjeta "Impresión y costos" (`utils/jarrosImpresion.js`). Es una
  **estimación** a partir del **volumen de las piezas** (no se lamina nada): cada parte gasta su cáscara (perímetros y tapas) más el
  relleno (15 % de arranque, editable) y los gramos salen de la densidad del PLA (1,24 g/cm³); el tiempo, del plástico depositado
  (unos 12 mm³/s en promedio) más **0,5 min por cada cambio de filamento** en las piezas de varios colores. Muestra el **material por
  color** y los costos con **los valores de la Configuración de la cuenta y la misma fórmula de la Calculadora**: filamento (el que se
  elija, con el desperdicio), electricidad (watts de la impresora elegida por el precio del kWh), mantenimiento de esa impresora, mano de
  obra (por las horas de trabajo que se indiquen, 0,5 h de arranque) y el **precio sugerido** con el margen de la cuenta. **"Guardar en la
  Biblioteca"** abre el mismo modal de siempre (`ModalBibGuardar`) con esos costos, la **foto del modelo** tal como se ve (se sube al
  guardar y queda de imagen principal; se puede destildar) y el **3MF a color** como archivo del producto: cuenta contra el cupo de
  G-code del plan y **es el modelo sin laminar** (se abre en el laminador; no sirve para mandarlo tal cual a la impresora). Con el
  modelo con textura, el 3MF que se guarda es el final, con todo el detalle.
- **Botones para elegir archivos:** los selectores de archivo del navegador ("Seleccionar archivo / Ningún archivo seleccionado") se
  reemplazaron por botones visibles (`BotonArchivo`) en las tipografías propias, el SVG de los emblemas y la imagen de las preguntas
  frecuentes; las zonas de soltar archivos (imagen a llavero, separar por colores, superficies) muestran además un botón.
- **Complementos del asa (Fase 5):** tarjeta "Complementos del asa" (sólo con asa). Son **piezas aparte** que se imprimen sueltas
  y se pegan sobre el asa; cada una es una "manga" hueca que rodea al asa con la holgura de encastre y sigue su curva
  (`utils/jarrosAsa.js`). Giran junto con el asa alrededor del jarro. *Envoltura del agarre:* estilo **lisa (cuero)**, **cuerda**
  (nervios en hélice, con paso en mm), **bandas** o **acanalada**; largo (15 a 300 mm), posición en el asa (% del largo),
  cuánto sobresale (1 a 8 mm) y extremos biselados; no se acerca a la pared (deja libre el tramo recto de arranque) y se
  acorta y avisa si no entra. *Collarines:* anillos de otro color, **en las dos puntas de la envoltura** y/o **uno junto a cada
  pared** (ancho 3 a 15 mm, sobresalen 0,8 a 4 mm). *Descanso para el pulgar:* almohadilla en forma de lente sobre el lado de
  afuera del asa (posición en % desde arriba, largo, altura 1 a 8 mm y cuánto abraza, 40° a 160°). La envoltura y los
  collarines se arman en **dos mitades cortadas por el plano de la curva**, así entran aunque el asa esté pegada al jarro; en
  la placa y el ZIP salen acostadas sobre su cara de corte, una al lado de la otra (una sola pieza por complemento). Avisos: el largo
  se acortó, el espesor es excesivo para la curva del asa, no hay lugar para los collarines, y el descanso o un collarín se
  pisan con la envoltura. *Símbolo sobre el asa:* una plaquita (respaldo y símbolo, de dos colores) con **el mismo símbolo que se
  eligió en Emblemas** (de lista, SVG, dibujado o de la biblioteca), tamaño (6 a 30 mm; avisa si es más ancho que el asa),
  posición en % desde arriba y relieve; se curva a lo largo del asa y se imprime **plana**, apoyada sobre su cara de atrás.
  *Placas de montaje decorativas:* un **rosetón plano** (círculo, cuadrado, hexágono u octógono, 14 a 60 mm, grosor 1 a 6 mm)
  alrededor de cada extremo del asa, con un agujero del tamaño de la sección del asa más la holgura de encastre; va contra la
  pared (la asa pegada: se mete lo que hace falta por la curva de la pared) o contra la placa de montaje del asa desmontable;
  se imprimen acostados sobre su cara de atrás. No reemplazan a las placas de encastre del cuerpo (esas siguen siendo las que sostienen el asa desmontable).
- **Textura del cuerpo (Fase 4):** tarjeta "Textura del cuerpo" (lisa de arranque). Se elige una textura del **catálogo
  de superficies** (madera, fibra de carbono y geométricas: las mismas de la herramienta Modificador de superficies) o
  **duelas de madera**. El relieve es **real** y sólo **hunde** la pared exterior respecto de la silueta: lo más alto toca la
  silueta de siempre, así el cartel, los emblemas, los aros y el asa (que se apoyan en esa silueta) siguen calzando. La
  profundidad se limita para dejar **al menos 1,4 mm de pared** (con pared 3 mm, hasta 1,6 mm) y avisa si se pidió más.
  Arriba y abajo hay un **borde liso** (3 mm de arranque) donde el relieve se apaga. *Catálogo:* tamaño de cada repetición
  (4 a 60 mm; se ajusta a un número entero de repeticiones alrededor para que cierre sin costura), profundidad (0,1 a 3 mm) e
  invertir. *Duelas:* cantidad (4 a 60), ancho y profundidad de la ranura entre duelas (0,4 a 4 mm y 0,3 a 3 mm),
  **irregularidad** (duelas de distinto ancho y algo más hundidas unas que otras), **veta** (profundidad de las vetas
  a lo largo de cada duela) y "Otra variante" (cambia la semilla, mismos ajustes; es repetible). La pared exterior se arma
  como una **grilla** (ángulo × altura, `revolucionRelieve` en `utils/mallasJarro.js`, lógica en `utils/jarrosTextura.js`).
  **Vista liviana y modelo final:** la vista 3D usa una grilla gruesa (hasta 150000 triángulos) y todas las
  exportaciones (3MF, Bambu, STL, ZIP por piezas, placa) arman primero el **modelo final** con el detalle completo, con tope de
  **600000 triángulos** en el cuerpo (si el detalle pedido lo pasa, se baja la resolución y se avisa). El "Detalle de la malla" (mm entre
  puntos, 0 = automático) se puede ajustar. Las cavidades del cartel, los emblemas, los aros y las placas del asa se
  restan igual sobre el cuerpo texturado.
- **Biblioteca de símbolos y editor con simetrías (Fase 3):** el símbolo del emblema puede ser uno **propio** (`emblemaSimbolo
  = 'propio'`, con sus contornos en `emblemaForma`, JSON). Se arma en el **editor con simetrías** (`EditorSimbolo.jsx`,
  lógica en `utils/simbolosPropios.js`): se marcan los puntos de una parte y el resto sale solo — **espejo** (se dibuja el
  lado derecho), **giratoria** (una porción de 360/n° que se repite, n de 2 a 16) o **giratoria con espejo** (media
  porción) — más un **suavizado** de esquinas (0 a 3 vueltas). Hasta 40 puntos; clic = punto nuevo, arrastrar = mover,
  doble clic = borrar. Los símbolos (dibujados o un SVG subido) se pueden **guardar en la biblioteca de la cuenta**,
  colección `users/{uid}/simbolos` (`nombre` hasta 40 letras, `datos` = contornos en JSON de hasta 150 KB y 3000 puntos,
  simplificados al guardar). **Hasta 50 por cuenta** (lo controla la app, no las reglas), nombres sin repetir. La ven y la
  usan el dueño y los miembros (mismas reglas que clientes: en modo lectura o suspendida no se escribe). Elegir uno de la
  biblioteca lo copia a los parámetros del jarro, así el diseño no depende de que el símbolo siga guardado. Un símbolo guardado que no se
  pueda leer no rompe el jarro: se usa la estrella y se avisa. La biblioteca se escucha sólo mientras la herramienta
  tiene un emblema activo.
- **Aros decorativos (Fase 3):** "Aro arriba" y "Aro abajo" (apagados de arranque). Son bandas que dan toda la
  vuelta y **siguen la silueta** del cuerpo (sólido de revolución con chaflán arriba y abajo): alto (3 a 20 mm),
  cuánto sobresalen, distancia al borde de arriba o al fondo, y **remaches** (0 a 36 cabezas redondeadas repartidas
  parejo, como parte de otro color). Pegados (de arranque) se meten 0,6 mm en la pared; **desmontables**: el cuerpo lleva
  una **ranura redonda** y el aro se imprime parado, aparte, y se calza **deslizándolo desde arriba**. Avisos: con
  desmontable y una silueta que se ensancha por encima del aro no se puede deslizar (se pega); demasiados
  remaches (se tocan) o aro muy bajo para ellos; el aro se pisa con las placas del asa.
- **Lo que se mete en la pared** (cartel, emblemas y aros desmontables) se limita para dejar al menos **1,4 mm de
  pared** hacia adentro. Todas las cavidades se restan del cuerpo de una sola vez.
- **Repetir el cartel:** `cartelCantidad` (1 a 4, de arranque 1) pone carteles **iguales repartidos parejo** alrededor
  del jarro a partir del giro elegido, a la misma altura. Cada copia es una pieza ("Cartel 1", "Cartel 2"… con ids
  `cartel`, `cartel2`…) con su cavidad si es desmontable; la forma plana se arma una vez y se envuelve por copia. Al arrastrar
  uno en la vista 3D se mueven todos juntos (giro y altura). Avisa si no entran uno al lado del otro o si alguna copia se
  pisa con el asa o con un emblema.
- **El cartel se curva sobre el jarro:** se arma plano y se envuelve: cada punto queda a la distancia de la
  pared que le toca a su altura, así sigue la silueta (también la de un barril o una copa) y su cara de atrás
  apoya parejo. Cada color es una **parte** de la misma pieza (base, borde, letras y remaches), con su color.
- **Cartel desmontable** (de arranque): el cuerpo lleva una **cavidad** con el contorno del cartel más la
  **holgura del encastre** (0,3 mm), que se mete en la pared hasta 1,5 mm (limitado para dejar al menos 1,4 mm
  de pared: `cartelEmpotrado`). El cartel se imprime **parado**, como va sobre el jarro (una placa curva de
  pie no necesita soportes), apoyado en su borde de abajo; con arco u onda ese borde no es recto y avisa
  que necesita soportes. **Pegado:** no se talla cavidad, el cartel se mete 0,6 mm en la pared y sale en la
  misma impresión. Avisa si el cartel **se pisa con el asa** (mismo lado y misma altura).
- **Placa y 3MF con partes de color:** las partes de una pieza (cartel, letras, borde, remaches) salen en la
  **placa de impresión** como un solo objeto con varias partes (`grupo` en `crear3mf`), cada una con su color
  para asignarle su filamento; las piezas de un solo color siguen como objetos sueltos. El **ZIP por piezas**
  trae el cartel entero y, en una carpeta `por colores`, cada color suelto. El 3MF armado lista todas las
  partes.
- **Vista:** Liso, Colores, Alambre, Transparente, **Con lata** (la lata, translúcida, no se
  exporta) y **Despiece**.
- **Exportar:** como en las otras herramientas, según la impresora elegida: 3MF a color, 3MF para Bambu A1
  (plantilla de la A1) y STL armado. Con piezas desmontables suma el **ZIP por piezas** (un STL de cada
  una, apoyada como se imprime) y la **placa de impresión** en 3MF: las piezas sueltas acomodadas en
  filas dentro de la cama elegida (hay un aviso si no entran juntas).
- **Geometría:** el cuerpo es un sólido de revolución con la silueta de los puntos; el asa, un barrido de una
  sección superelíptica a lo largo de la curva (con las uniones en esquina en inglete para que no se afinen). Las
  placas y ranuras se hacen con operaciones booleanas con **Manifold** (WebAssembly, archivos de terceros en
  `src/vendor/manifold/`, que garantiza sólidos cerrados; se carga en segundo plano al abrir la herramienta y
  se usa a través de `utils/motorBooleano.js`). Si no cargara, se usa `three-bvh-csg`, que puede dejar alguna
  arista abierta con paredes inclinadas. Todo está en `utils/jarros.js` (sin navegador, se prueba en Node con
  `pruebas/jarros.test.js`, `pruebas/jarros-fase1.test.js` y `pruebas/jarros-cartel.test.js`); el cartel está
  en `utils/jarrosCartel.js` (contornos, capas con bisel, curvado y cavidad; guarda en memoria el último
  cartel armado, así editar el asa no lo recalcula); la pantalla es
  `components/herramientas/HerramientaJarros.jsx`, los editores de puntos son
  `components/herramientas/EditoresJarro.jsx` y el visor (`VisorPiezas.jsx`) suma los modos de vista y los
  cuerpos "fantasma".
