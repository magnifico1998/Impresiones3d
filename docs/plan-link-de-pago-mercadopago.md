# Plan: link de pago de Mercado Pago desde el pedido

Estado: **idea, sin construir** (anotada el 2026-12-31 para una próxima modificación). Antes de implementar hay que
revisar la documentación vigente de Mercado Pago para desarrolladores: lo de abajo es el diseño probable, no algo ya
probado.

## Qué se quiere

Desde el detalle de un pedido, generar un **link de pago** de Mercado Pago para mandárselo al cliente (por WhatsApp,
por ejemplo). Cuando el cliente paga, el pedido se entera solo: queda cargado el **monto abonado** y su **fecha de
abono**, sin que el suscriptor lo tenga que cargar a mano.

## Cómo se hace en Mercado Pago

- **Checkout Pro**: el servidor crea una *preferencia* de pago (`POST /checkout/preferences`) con el monto, un título, un
  `external_reference` (para saber de qué pedido es), `notification_url` (webhook) y `back_urls`. La respuesta trae un
  link (`init_point`) que se le manda al cliente. El cliente paga con su cuenta, tarjeta o saldo.
- **Aviso del pago**: Mercado Pago llama al webhook con el id del pago; el servidor consulta el pago
  (`GET /v1/payments/{id}`), comprueba que está aprobado y que el `external_reference` es un pedido de esa cuenta, y
  recién ahí registra el abono.
- Alternativas más simples pero menos integradas: un **link de pago fijo** o un **QR** creados desde la cuenta de
  Mercado Pago del vendedor (no se enteran del pedido; habría que cargar el abono a mano).

## La pieza difícil: de quién es la plata

Hoy la app ya integra Mercado Pago, pero para **cobrarle la suscripción al suscriptor** (cuenta de Manager3D). Acá el
dinero tiene que ir a la cuenta de Mercado Pago **del suscriptor**, así que hay que conectar *su* cuenta:

1. **OAuth** (el suscriptor autoriza a Manager3D desde un botón "Conectar Mercado Pago"; requiere una aplicación de
   Mercado Pago configurada para eso), o
2. **Que pegue su propio Access Token** de producción en Configuración (más simple, menos prolijo).

En ambos casos el token es **secreto**: se guarda sólo en el servidor, en una colección que ni el dueño pueda leer desde
la app (como `credencialesMP`, hoy sin uso, o una nueva), y todo pasa por Cloud Functions. Nunca en `meta/config` ni en
nada que el cliente lea. Mercado Pago cobra su comisión al suscriptor por cada cobro.

## Piezas de Manager3D

- **Función** `crearLinkDePagoPedido` (callable, dueño o miembro, plan que lo incluya): arma la preferencia con el saldo
  pendiente del pedido (o un monto elegido, para una seña), guarda el link en el pedido (`linkPago`, con id de preferencia
  y fecha) y lo devuelve.
- **Webhook** propio para estos pagos (no mezclar con `webhookMercadoPago`, que es el de las suscripciones): valida la
  firma, es **idempotente** (un pago ya aplicado no se suma dos veces; ver `pagosMP` y `cobrosMercadoPago.js` como modelo)
  y suma al `montoAbonado` del pedido con su `fechaAbonado`.
- **Pantalla**: botón "Generar link de pago" en la sección de cobro del pedido, con copiar y mandar por WhatsApp
  (`buildWaLink`), y el estado del link (pendiente, pagado, vencido).
- **Configuración**: conectar o desconectar la cuenta de Mercado Pago; si no está conectada, el botón no aparece.

## Cosas para decidir antes

- OAuth o token pegado a mano.
- Si va en todos los planes o sólo en los que incluyan cobros (¿límite en `planes.limites`?).
- Seña o saldo completo (y qué pasa si el cliente paga de más o dos veces).
- **Cargos de plataforma:** un cobro por este link podría cargar solo la comisión de Mercado Pago en "Plataforma de venta"
  del pedido (hoy se cargan a mano) y la fecha de liberación del dinero; Mercado Pago informa ambas en el pago.
- Reembolsos y contracargos: ¿se descuenta el abono si se devuelve el pago?
- Vencimiento del link y qué ve el cliente al volver (`back_urls`).

## Reglas del proyecto que aplican

- Todo lo que toca plata pasa por una **Cloud Function**; el cliente no escribe el abono confirmado.
- Al construirlo hay que actualizar `docs/reglas-de-negocio.md` (cobros) y `docs/arquitectura.md` (función y colección
  nuevas), sumar pruebas en `pruebas/` para la lógica del abono idempotente y sumar la entrada de novedades.
