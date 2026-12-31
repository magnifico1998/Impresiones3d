import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { usePedidos, useClientes, useConfig, useUi, useCuenta, useBiblioteca } from '../context/contextos';
import { precioNeto } from '../utils/precioNeto';
import { ventasDePedido, pendienteDePedido } from '../utils/finanzasPedido';
import { calcularFechaCompletado, fechaLocalHoy } from '../utils/fechaCompletado';
import { buildWaLink, findClientePedido, mensajeWhatsappPedido } from '../utils/whatsapp';
import { useFiltroPeriodo } from '../hooks/useFiltroPeriodo';
import { useCapacidadProduccion } from '../hooks/useCapacidadProduccion';
import { useMovimientosInventario } from '../hooks/useMovimientosInventario';
import { inventarioResuelto, pedidoSinConsumo, ESTADOS_QUE_CONSUMEN } from '../utils/consumoPedido';
import ModalConsumoPedido from './modals/ModalConsumoPedido';
import { ESTADOS_PEDIDO, textoEstadoPedido } from '../utils/estadosPedido';
import { formatoNumero } from '../utils/numeros';
import { esUnible, pedidosAbiertosDelCliente } from '../utils/unirPedidos';
import { PestanasTienda } from './SelectorTienda';
import BarraMoverTienda from './BarraMoverTienda';
import { estadoLiberacion, fechaCorta, gananciaDePedido } from '../utils/plataformasVenta';

export default function PedidosPage({ onOpenNewOrder, onOpenOrderDetail }) {
  const { pedidos, updatePedido } = usePedidos();
  const { clientes } = useClientes();
  const { cfg, fmt, hayVariasTiendas } = useConfig();
  // Pedidos tildados para pasarlos a otra tienda (sólo con dos tiendas).
  const [elegidos, setElegidos] = useState(() => new Set());
  const alternarElegido = (id) => setElegidos((prev) => {
    const sig = new Set(prev);
    if (sig.has(id)) sig.delete(id); else sig.add(id);
    return sig;
  });
  const { showToast } = useUi();
  const { cuentaId, planContratado } = useCuenta();
  const { bibliotecaTodos: biblioteca } = useBiblioteca();
  const capacidad = useCapacidadProduccion();

  // Al pasar un pedido a completado/enviado desde la lista, se propone
  // descontarlo del inventario (si está habilitado y todavía no se hizo).
  const { movimientos } = useMovimientosInventario();
  const [pedidoAConsumir, setPedidoAConsumir] = useState(null);

  // Estado de la factura de cada pedido (users/{cuenta}/facturasPorPedido,
  // lo mantiene el servidor). Sólo si el plan incluye la facturación.
  const facturacionHabilitada = !!planContratado?.facturacionElectronica;
  const [facturasPorPedido, setFacturasPorPedido] = useState({});
  useEffect(() => {
    if (!cuentaId || !facturacionHabilitada) {
      setFacturasPorPedido({});
      return undefined;
    }
    return onSnapshot(collection(db, 'users', cuentaId, 'facturasPorPedido'),
      (snap) => setFacturasPorPedido(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]))),
      (err) => console.error('Error al escuchar las facturas de los pedidos:', err));
  }, [cuentaId, facturacionHabilitada]);

  // Badge de facturación del pedido. Un pedido sin confirmar o cancelado no
  // se factura, así que no muestra nada.
  const badgeFactura = (p) => {
    if (!facturacionHabilitada || ['cancelado', 'en_verificacion'].includes(p.estado)) return null;
    const estado = facturasPorPedido[String(p.id)]?.estado;
    if (estado === 'emitida') return ['badge-ok', 'facturado'];
    if (estado === 'error') return ['badge-cancelled', 'factura con error'];
    if (estado === 'pendiente' || estado === 'emitiendo') return ['badge-progress', 'facturando'];
    return ['badge-pending', 'sin facturar']; // nunca facturado, o anulado con nota de crédito
  };

  // Los completados y cancelados quedan colapsados juntos por defecto: con
  // el tiempo se acumulan y ocupan espacio sin aportar nada al vistazo diario.
  const [completadosExpandido, setCompletadosExpandido] = useState(false);

  // Mismo esquema de filtro por período que Resumen: presets en días o un
  // rango de fechas manual (fechaDesde/fechaHasta pisan el preset). 0 =
  // "Todo", que es el valor por defecto la primera vez (antes de que el
  // usuario elija algo) para no cambiar el comportamiento previo de la
  // página. Se persiste en localStorage para que quede fijo al salir y
  // volver a "Pedidos", hasta que se elija otro período.
  const { diasPeriodo, setDiasPeriodo, fechaDesde, setFechaDesde, fechaHasta, setFechaHasta } =
    useFiltroPeriodo('filtroPeriodo.pedidos', 0);

  // Fecha de referencia de un pedido para filtrarlo por período: la fecha
  // en que se cargó el pedido (no la de entrega ni la de completado).
  const getFechaPedido = (p) => p.fechaPedido || p.fecha || p.creado || null;

  // Acepta tanto 'YYYY-MM-DD' (inputs de fecha / fechaLocalHoy) como
  // 'dd/mm/aaaa' (campo legado `creado`).
  const parseFecha = (fechaStr) => {
    if (!fechaStr) return null;
    if (fechaStr.includes('-') && fechaStr.length === 10) return new Date(fechaStr + 'T12:00:00');
    const partes = fechaStr.split('/');
    if (partes.length === 3) return new Date(parseInt(partes[2]), parseInt(partes[1]) - 1, parseInt(partes[0]));
    return null;
  };

  const periodDates = useMemo(() => {
    const hasta = fechaHasta ? new Date(fechaHasta + 'T23:59:59') : new Date(fechaLocalHoy() + 'T23:59:59');
    let desde;
    if (fechaDesde) {
      desde = new Date(fechaDesde + 'T00:00:00');
    } else if (diasPeriodo === 0) {
      const fechas = pedidos.map(getFechaPedido).filter(Boolean).map(parseFecha).filter(d => d && !isNaN(d));
      desde = fechas.length ? new Date(Math.min(...fechas.map(d => d.getTime()))) : new Date(hasta);
      desde.setHours(0, 0, 0, 0);
    } else {
      desde = new Date(hasta);
      desde.setDate(desde.getDate() - diasPeriodo);
      desde.setHours(0, 0, 0, 0);
    }
    return { desde, hasta };
  }, [diasPeriodo, fechaDesde, fechaHasta, pedidos]);


  // Aviso de entrega en la tarjeta (marco + chip), para ver de un vistazo
  // lo que hay que sacar pronto. Sólo pedidos que todavía se están
  // haciendo: listo, enviado, completado y cancelado ya no corren riesgo.
  //   - vencido: la fecha de entrega ya pasó;
  //   - urgente: se entrega en los próximos 7 días (incluye hoy).
  // Colores fijos, como el semáforo de la ETA.
  const DIAS_URGENTE = 7;
  const alertaEntrega = (p) => {
    if (!p.fechaEntrega || ['completado', 'listo', 'enviado', 'cancelado'].includes(p.estado)) return null;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const entr = new Date(p.fechaEntrega + 'T00:00:00');
    const dias = Math.round((entr - hoy) / (1000 * 60 * 60 * 24));
    if (dias < 0) {
      return { tipo: 'vencido', color: '#ef4444', texto: `Vencido hace ${-dias} día${dias === -1 ? '' : 's'}` };
    }
    if (dias <= DIAS_URGENTE) {
      const texto = dias === 0 ? 'Entrega hoy' : dias === 1 ? 'Entrega mañana' : `Entrega en ${dias} días`;
      return { tipo: 'urgente', color: '#f97316', texto };
    }
    return null;
  };

  // Semáforo de la ETA estimada por la simulación de capacidad contra la
  // fechaEntrega comprometida, según los días de margen (entrega − ETA):
  //   - verde (en fecha): 2 días o más;
  //   - amarillo (ajustado): 0 o 1 día, llega pero justo;
  //   - rojo (no llega): la ETA cae después de la entrega;
  //   - gris: sin fechaEntrega no hay contra qué comparar, sólo se informa.
  // Colores fijos (no los de la paleta): el acento y los colores de alerta
  // cambian entre paletas (rosa, naranja, celeste...) y un semáforo tiene
  // que significar lo mismo en todas. Mismo criterio que el verde fijo de
  // WhatsApp más abajo.
  const ETA_VERDE = '#22c55e';
  const ETA_AMARILLO = '#eab308';
  const ETA_ROJO = '#ef4444';

  const etaEstado = (p, etaEstimada) => {
    if (!p.fechaEntrega) return { color: 'var(--text3)', texto: 'sin fecha de entrega' };

    const diaEta = new Date(etaEstimada);
    diaEta.setHours(0, 0, 0, 0);
    const diaEntrega = new Date(p.fechaEntrega + 'T00:00:00');
    const margenDias = Math.round((diaEntrega - diaEta) / (1000 * 60 * 60 * 24));

    if (margenDias < 0) return { color: ETA_ROJO, texto: 'no llega' };
    if (margenDias <= 1) return { color: ETA_AMARILLO, texto: 'ajustado' };
    return { color: ETA_VERDE, texto: 'en fecha' };
  };

  const getTimestamp = (p) => {
    // creadoTs es un timestamp real (con hora/minuto/segundo) fijado una
    // sola vez al crear el pedido, y nunca se edita — es la única fuente
    // confiable de "cuándo se creó" este pedido. Antes se ordenaba por
    // fechaPedido, que es un campo que el usuario puede editar libremente
    // (no refleja creación), y como respaldo por 'creado', que sólo tiene
    // fecha sin hora — dos pedidos del mismo día quedaban en un orden
    // arbitrario. Pedidos creados antes de este cambio no tienen
    // creadoTs, así que caen al respaldo de siempre.
    if (p.creadoTs) return p.creadoTs;
    if (p.fechaPedido) return new Date(p.fechaPedido + 'T12:00:00').getTime();
    if (p.creado) {
      let pts = p.creado.split('/');
      if (pts.length === 3) return new Date(pts[2], pts[1] - 1, pts[0]).getTime();
    }
    return 0;
  };

  // Pedidos sin fecha de pedido cargada no se ocultan con ningún filtro
  // (mismo criterio que ResumenPage): es preferible que sigan a la vista a
  // que desaparezcan por no tener el dato.
  const pedidosDelPeriodo = useMemo(() => {
    const { desde, hasta } = periodDates;
    return pedidos.filter(p => {
      const d = parseFecha(getFechaPedido(p));
      if (!d || isNaN(d)) return true;
      return d >= desde && d <= hasta;
    });
  }, [pedidos, periodDates]);

  const stats = useMemo(() => {
    const total = pedidosDelPeriodo.length;
    const prog = pedidosDelPeriodo.filter(p => p.estado === 'progreso' || p.estado === 'listo').length;
    const done = pedidosDelPeriodo.filter(p => p.estado === 'completado').length;

    // "Facturado" y "Pendiente" siguen las reglas de finanzasPedido.js: lo
    // abonado cuenta como venta desde su fecha de abono (y sale de
    // pendiente), en_verificacion no aporta a ninguno de los dos, y un
    // pedido enviado/completado ya reconoce todo su precio neto como venta
    // (nada le queda pendiente).
    const fact = pedidosDelPeriodo.reduce((s, p) => s + ventasDePedido(p), 0);
    const pendGlobal = pedidosDelPeriodo.reduce((s, p) => s + pendienteDePedido(p), 0);

    return { total, prog, done, fact, pendGlobal };
  }, [pedidosDelPeriodo]);

  const sortedPedidos = useMemo(() => {
    return [...pedidosDelPeriodo].sort((a, b) => getTimestamp(b) - getTimestamp(a));
  }, [pedidosDelPeriodo]);

  // Prioridad de producción de los pedidos activos: el que tiene la fecha
  // de entrega más próxima va primero; entre los que no tienen fecha de
  // entrega cargada, el más antiguo tiene mayor prioridad. Se recalcula
  // solo en cada render a partir de los datos del pedido -- no hay ningún
  // campo de orden manual, así que si se carga o cambia una fechaEntrega el
  // orden se actualiza automáticamente, sin que nadie tenga que reordenar.
  const comparaPorPrioridad = (a, b) => {
    if (a.fechaEntrega && b.fechaEntrega) return a.fechaEntrega.localeCompare(b.fechaEntrega);
    if (a.fechaEntrega) return -1;
    if (b.fechaEntrega) return 1;
    return getTimestamp(a) - getTimestamp(b);
  };

  // Antes de aplicar esa prioridad por fecha, los pedidos se agrupan por
  // estado: primero los que ya están en producción (para que se vea qué se
  // está haciendo ahora), después los pendientes en orden de prioridad, y
  // por último el resto de los activos (en verificación, listo, enviado).
  const grupoEstado = { progreso: 0, pendiente: 1 };
  const grupoDe = (p) => grupoEstado[p.estado] ?? 2;

  const pedidosActivos = useMemo(
    () => pedidosDelPeriodo
      .filter(p => p.estado !== 'completado' && p.estado !== 'cancelado')
      .sort((a, b) => {
        const diffGrupo = grupoDe(a) - grupoDe(b);
        return diffGrupo !== 0 ? diffGrupo : comparaPorPrioridad(a, b);
      }),
    [pedidosDelPeriodo]
  );
  const pedidosCompletados = useMemo(
    () => sortedPedidos.filter(p => p.estado === 'completado' || p.estado === 'cancelado'),
    [sortedPedidos]
  );

  const handleStatusChange = (e, id, newStatus) => {
    e.stopPropagation();
    updatePedido(id, (p) => {
      const fechaCompletado = calcularFechaCompletado(p.estado, p.fechaCompletado, newStatus);
      return { ...p, estado: newStatus, fechaCompletado };
    });

    showToast('Estado actualizado a: ' + textoEstadoPedido(newStatus));

    if (cfg.inventarioHabilitado && ESTADOS_QUE_CONSUMEN.includes(newStatus) && !inventarioResuelto(movimientos, id) && !pedidoSinConsumo(pedidos.find((p) => p.id === id), biblioteca)) {
      setPedidoAConsumir(id);
    }
  };

  const renderPedidoCard = (p, prioridad) => {
    const alerta = alertaEntrega(p);

    const costoPiezas = p.piezas.reduce(
      (s, pz) => s + ((pz.costoUnitario || pz.total || 0) * pz.cantidad),
      0
    );
    const costoIns = (p.insumos || []).reduce(
      (s, i) => s + i.precio * i.qty,
      0
    );
    const costoTotal = costoPiezas + costoIns;

    // Con plataforma de venta, la ganancia también descuenta sus cargos (ver utils/plataformasVenta.js).
    const ganancia = (p.precioVenta || 0) ? gananciaDePedido(p, costoTotal) : null;
    const liberacion = estadoLiberacion(p, fechaLocalHoy());

    const totalUnidades = p.piezas.reduce((t, pz) => t + pz.cantidad, 0);
    const totalElaboradas = p.piezas.reduce(
      (t, pz) => t + (pz.elaborados || 0),
      0
    );
    const unidadesTexto = String(totalUnidades);

    const clienteObj = findClientePedido(clientes, p.cliente);
    const waLink = buildWaLink(
      clienteObj?.tel,
      mensajeWhatsappPedido(p)
    );
    const avanceColor = totalUnidades === 0
      ? 'var(--danger)'
      : (totalElaboradas === 0 ? 'var(--danger)' : (totalElaboradas < totalUnidades ? 'var(--warn)' : 'var(--accent)'));

    return (
      <div
        key={p.id}
        className="pedido-card"
        onClick={() => onOpenOrderDetail(p.id)}
        // Marco del aviso de entrega: borde izquierdo grueso del color del aviso.
        style={alerta ? { borderLeft: `4px solid ${alerta.color}` } : undefined}
      >
        <div className="pedido-izq" style={{ flex: '1 1 22%', minWidth: 0, maxWidth: '26%', display: 'flex', alignItems: 'center', gap: '8px' }}>
          {hayVariasTiendas && (
            <input
              type="checkbox"
              checked={elegidos.has(p.id)}
              onClick={(e) => e.stopPropagation()}
              onChange={() => alternarElegido(p.id)}
              title="Elegir para mover a otra tienda"
              aria-label={`Elegir el pedido de ${p.cliente} para mover a otra tienda`}
              style={{ flexShrink: 0, width: '16px', height: '16px' }}
            />
          )}
          {prioridad && (
            <div
              title="Prioridad de producción"
              style={{
                flexShrink: 0, width: '22px', height: '22px', borderRadius: '50%',
                background: 'var(--bg3)', border: '1px solid var(--border)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '11px', fontWeight: 700, color: 'var(--text2)', fontFamily: 'var(--mono)'
              }}
            >
              {prioridad}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: '14px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {p.cliente}
              {esUnible(p) && pedidosAbiertosDelCliente(pedidos, p.cliente, p.id).length > 0 && (
                <span
                  title={`Este cliente tiene ${pedidosAbiertosDelCliente(pedidos, p.cliente, p.id).length} pedido(s) abierto(s) más. Se pueden unir desde el detalle del pedido ("Unir pedidos").`}
                  style={{ marginLeft: '8px', fontSize: '10px', fontWeight: 600, color: 'var(--warn)' }}
                >
                  ⚠ +{pedidosAbiertosDelCliente(pedidos, p.cliente, p.id).length} abierto{pedidosAbiertosDelCliente(pedidos, p.cliente, p.id).length === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {p.desc || 'Sin descripción'}
            </div>
            {/* Número de pedido (el mismo del detalle) y si ya se facturó. */}
            {/* Una sola línea: si no entra, se acorta el número de pedido (con
                "…", completo en el tooltip) y los chips quedan siempre enteros,
                así la tarjeta no crece. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', minWidth: 0, flexWrap: 'nowrap' }}>
              <span
                title={`Pedido #${String(p.id).padStart(4, '0')}`}
                style={{ flex: '0 1 auto', minWidth: '3ch', fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                #{String(p.id).padStart(4, '0')}
              </span>
              {alerta && (
                <span
                  className="badge"
                  title={`Fecha de entrega: ${p.fechaEntrega.split('-').reverse().join('/')}`}
                  style={{ fontSize: '10px', flexShrink: 0, whiteSpace: 'nowrap', fontWeight: 700, color: alerta.color, background: `${alerta.color}26` }}
                >
                  {alerta.texto}
                </span>
              )}
              {liberacion && (
                <span
                  className={`badge ${liberacion === 'pendiente' ? 'badge-pending' : 'badge-ok'}`}
                  title={`${p.plataforma}: el dinero ${liberacion === 'pendiente' ? 'se libera' : 'se liberó'} el ${p.fechaLiberacion.split('-').reverse().join('/')}`}
                  style={{ fontSize: '10px', flexShrink: 0, whiteSpace: 'nowrap' }}
                >
                  {liberacion === 'pendiente' ? (p.fechaLiberacion === fechaLocalHoy() ? 'libera hoy' : `libera ${fechaCorta(p.fechaLiberacion)}`) : 'liberado'}
                </span>
              )}
              {badgeFactura(p) && (
                <span className={`badge ${badgeFactura(p)[0]}`} style={{ fontSize: '10px', flexShrink: 0, whiteSpace: 'nowrap' }}>{badgeFactura(p)[1]}</span>
              )}
            </div>
          </div>
        </div>

        {/* ✅ CONTENEDOR DERECHO FIX */}
        <div
          className="pedido-der"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            flex: 1,
            flexWrap: 'nowrap',
            justifyContent: 'flex-end'
          }}
        >
          <div style={{ textAlign: 'center', width: '70px', flexShrink: 0 }}>
            <div style={{ fontSize: '9px', color: 'var(--text3)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: '3px' }}>
              Unidades
            </div>
            <div style={{ fontSize: '20px', fontWeight: 700 }}>
              {unidadesTexto}
            </div>
          </div>

          <div style={{ textAlign: 'center', width: '60px', flexShrink: 0 }}>
            <div style={{ fontSize: '9px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '3px' }}>
              Avance
            </div>
            <div style={{ fontSize: '12px', fontWeight: 700, fontFamily: 'var(--mono)', color: avanceColor }}>
              {totalElaboradas}/{totalUnidades}
            </div>
            <div style={{ fontSize: '10px', color: avanceColor, marginTop: '2px' }}>
              listas
            </div>
          </div>

          {/* Columna de ETA de producción: se reserva el mismo ancho fijo
              siempre que la feature esté habilitada (con contenido vacío si
              este pedido en particular no tiene ETA todavía), para que las
              columnas de la derecha no se corran de lugar entre pedidos que
              sí muestran ETA y los que no. */}
          {cfg.capacidadProduccion?.habilitado && (p.estado === 'progreso' || p.estado === 'pendiente') && (() => {
            const detalle = capacidad[p.id];
            const estado = detalle?.etaEstimada ? etaEstado(p, detalle.etaEstimada) : null;
            return (
              <>
                {/* Horas totales pendientes del pedido, sin repartir entre
                    impresoras -- sólo para verificar a ojo que la ETA de al
                    lado tiene sentido (ej. 25hs con 1 impresora = +25hs
                    laborales). Siempre en horas, nunca en días. */}
                <div style={{ textAlign: 'center', width: '56px', flexShrink: 0 }}>
                  <div style={{ fontSize: '9px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '3px' }}>
                    Hs total
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 700, fontFamily: 'var(--mono)' }}>
                    {detalle ? `${formatoNumero(detalle.horasTotales, 1)}h` : '-'}
                  </div>
                </div>

                <div style={{ textAlign: 'center', width: '64px', flexShrink: 0, overflow: 'hidden' }}>
                  <div style={{ fontSize: '9px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '3px' }}>
                    ETA prod.
                  </div>
                  {estado ? (
                    <>
                      <div style={{ fontSize: '12px', fontWeight: 700, fontFamily: 'var(--mono)', color: estado.color }}>
                        {detalle.etaEstimada.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}
                      </div>
                      <div
                        title={estado.texto}
                        style={{ fontSize: '10px', color: estado.color, marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {estado.texto}
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: '12px', color: 'var(--text3)' }}>-</div>
                  )}
                </div>
              </>
            );
          })()}

          <div style={{ display: 'flex', gap: '10px', flexShrink: 0, textAlign: 'right', alignItems: 'flex-start' }}>
            <div style={{ width: '72px', flexShrink: 0 }}>
              <div style={{ fontSize: '8px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '2px' }}>
                Costos
              </div>
              <div style={{ fontSize: '14px', fontWeight: 700, fontFamily: 'var(--mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {fmt(costoTotal)}
              </div>
            </div>
            <div style={{ width: '72px', flexShrink: 0 }}>
              <div style={{ fontSize: '8px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '2px' }}>
                Ganancia
              </div>
              <div style={{ fontSize: '14px', fontWeight: 700, fontFamily: 'var(--mono)', color: ganancia >= 0 ? 'var(--accent)' : 'var(--danger)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ganancia !== null ? fmt(ganancia) : '-'}
              </div>
            </div>
            <div style={{ width: '72px', flexShrink: 0 }}>
              <div style={{ fontSize: '8px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '2px' }}>
                Venta
              </div>
              <div style={{ fontSize: '14px', fontWeight: 700, fontFamily: 'var(--mono)', color: 'var(--accent)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.precioVenta ? fmt(precioNeto(p)) : '-'}
              </div>
            </div>
          </div>

          {/* Botón para escribirle al cliente por WhatsApp sin copiar el
              teléfono a mano. Se reserva el espacio siempre (visibility, no
              display) aunque el cliente no tenga tel cargado -- así su
              ausencia no corre el resto de las columnas de un pedido a otro. */}
          <div style={{ width: '28px', flexShrink: 0, visibility: waLink ? 'visible' : 'hidden' }}>
            <a
              href={waLink || undefined}
              target="_blank"
              rel="noreferrer"
              title={`Enviar WhatsApp a ${p.cliente}`}
              onClick={(e) => e.stopPropagation()}
              className="btn btn-ghost btn-sm"
              style={{ padding: '5px 7px', color: '#25D366' }}
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '16px', height: '16px', display: 'block' }}>
                <path d="M10 2.5a7.5 7.5 0 0 0-6.4 11.4L2.5 17.5l3.75-1.05A7.5 7.5 0 1 0 10 2.5z" strokeLinejoin="round" />
                <path d="M7.2 6.8c.15-.35.3-.35.45-.35h.35c.15 0 .3 0 .45.35.2.45.6 1.5.65 1.6.05.1.1.25 0 .4-.1.15-.15.25-.3.4l-.35.4c-.1.1-.2.2-.1.4.15.3.6 1 1.3 1.6.9.8 1.6 1.05 1.85 1.15.2.1.3.05.4-.05l.5-.55c.15-.15.3-.2.5-.1.2.05 1.25.6 1.45.7.2.1.35.15.4.25.05.15.05.6-.15 1.15-.2.55-1.15 1.05-1.6 1.1-.45.05-.9.25-2.95-.65-2.5-1.1-4.05-3.7-4.15-3.9-.1-.15-.85-1.15-.85-2.15 0-1.05.55-1.5.75-1.7z" fill="currentColor" stroke="none" />
              </svg>
            </a>
          </div>

          {/* ✅ STATUS AL LADO */}
          <select
              className={`status-select pedido-estado ${p.estado}`}
              value={p.estado}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) =>
                handleStatusChange(e, p.id, e.target.value)
              }
              style={{
                height: '28px',
                width: '168px',
                flexShrink: 0,
                padding: '3px 22px 3px 10px',
                fontSize: '11px',
                minWidth: 'auto',
                textAlign: 'left'
              }}
            >
              {ESTADOS_PEDIDO.map((e) => (
                <option key={e.id} value={e.id}>{e.icono} {e.nombre}</option>
              ))}
            </select>
          </div>
        </div>
     );
  };

  return (
    <div className="page active">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span>Gestión de Pedidos</span>
            <span style={{ fontSize: '11px', fontWeight: 600, padding: '3px 10px', borderRadius: '20px', background: 'var(--accentDim)', color: 'var(--accent)', fontFamily: 'var(--mono)' }}>
              Producción
            </span>
          </div>
          <div className="page-sub" style={{ marginBottom: 0, marginTop: '4px' }}>
            Seguimiento de órdenes, estado de impresión y entregas.
          </div>
          <div style={{ marginTop: '12px' }}><PestanasTienda /></div>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          {/* Selector de Período en Cápsula */}
          <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '999px', padding: '4px 6px', display: 'flex', alignItems: 'center', gap: '4px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
            <div style={{ display: 'flex', gap: '2px' }}>
              {[
                { label: '7D', val: 7 },
                { label: '30D', val: 30 },
                { label: '90D', val: 90 },
                { label: '1A', val: 365 },
                { label: 'Todo', val: 0 }
              ].map(btn => (
                <button
                  key={btn.val}
                  className={`period-pill-btn ${diasPeriodo === btn.val && !fechaDesde && !fechaHasta ? 'active' : ''}`}
                  onClick={() => {
                    setDiasPeriodo(btn.val);
                    setFechaDesde('');
                    setFechaHasta('');
                  }}
                >
                  {btn.label}
                </button>
              ))}
            </div>

            <div style={{ height: '16px', width: '1px', background: 'var(--border)', margin: '0 4px' }}></div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingRight: '4px' }}>
              <input
                type="date"
                value={fechaDesde}
                style={{ width: '120px', fontSize: '11px', padding: '4px 8px', borderRadius: '999px', background: 'var(--bg3)', border: '1px solid var(--border2)' }}
                onChange={(e) => {
                  setFechaDesde(e.target.value);
                  setDiasPeriodo(-1);
                }}
              />
              <span style={{ fontSize: '11px', color: 'var(--text3)' }}>→</span>
              <input
                type="date"
                value={fechaHasta}
                style={{ width: '120px', fontSize: '11px', padding: '4px 8px', borderRadius: '999px', background: 'var(--bg3)', border: '1px solid var(--border2)' }}
                onChange={(e) => {
                  setFechaHasta(e.target.value);
                  setDiasPeriodo(-1);
                }}
              />
            </div>
          </div>

          <button className="btn btn-primary" onClick={onOpenNewOrder} style={{ boxShadow: '0 2px 8px var(--accentDim)' }}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M10 4v12M4 10h12" />
            </svg>
            Nuevo pedido
          </button>
        </div>
      </div>

      {/* KPI Cards de Pedidos */}
      <div className="grid5" style={{ marginBottom: '20px' }}>
        <div className="metric-card-modern">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Total Pedidos
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--bg3)', color: 'var(--text2)' }}>
              📋
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {stats.total}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Órdenes en período
          </div>
        </div>

        <div className="metric-card-modern info-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              En Producción
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--infoDim)', color: 'var(--info)' }}>
              ⚡
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--info)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {stats.prog}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Imprimiendo / armando
          </div>
        </div>

        <div className="metric-card-modern accent-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Completados
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--accentDim)', color: 'var(--accent)' }}>
              ✅
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--accent)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {stats.done}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Listos o entregados
          </div>
        </div>

        <div className="metric-card-modern accent-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Facturado
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--accentDim)', color: 'var(--accent)' }}>
              💵
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--accent)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {fmt(stats.fact)}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Ventas reconocidas
          </div>
        </div>

        <div className="metric-card-modern warn-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Por Cobrar
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--warnDim)', color: 'var(--warn)' }}>
              ⏳
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--warn)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {fmt(stats.pendGlobal)}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Saldo restante
          </div>
        </div>
      </div>


      {/* Sólo cuentan los tildados que se están viendo: al cambiar de pestaña o de período no se mueve nada oculto. */}
      <BarraMoverTienda
        pedidoIds={pedidosDelPeriodo.filter((p) => elegidos.has(p.id)).map((p) => p.id)}
        onListo={() => setElegidos(new Set())}
      />

      <div id="lista-pedidos">
        {!sortedPedidos.length ? (
          <div className="empty">
            {pedidos.length ? 'No hay pedidos en el período seleccionado.' : 'Todavía no hay pedidos.'}
          </div>
        ) : (
          <>
            {pedidosActivos.map((p, i) => renderPedidoCard(p, i + 1))}

            {pedidosCompletados.length > 0 && (
              <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: pedidosActivos.length ? '12px' : 0 }}>
                <div
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', cursor: 'pointer' }}
                  onClick={() => setCompletadosExpandido(v => !v)}
                >
                  <div style={{ fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ color: 'var(--text3)', fontFamily: 'var(--mono)' }}>{completadosExpandido ? '−' : '+'}</span>
                    Completados y cancelados
                  </div>
                  <span style={{ fontSize: '12px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>
                    {pedidosCompletados.length} pedido{pedidosCompletados.length !== 1 ? 's' : ''}
                  </span>
                </div>

                {completadosExpandido && (
                  <div style={{ padding: '0 12px 12px' }}>
                    {pedidosCompletados.map(p => renderPedidoCard(p))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {pedidoAConsumir !== null && pedidos.find((p) => p.id === pedidoAConsumir) && (
        <ModalConsumoPedido pedido={pedidos.find((p) => p.id === pedidoAConsumir)} onClose={() => setPedidoAConsumir(null)} />
      )}
    </div>
  );
}