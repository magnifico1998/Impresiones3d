import React, { useState, useEffect, useRef, useMemo } from 'react';
import { usePedidos, useCompras, useCuenta, useConfig } from '../context/contextos';
import { db } from '../firebase';
import { doc, getDoc } from 'firebase/firestore';
import ModalContacto from './modals/ModalContacto';
import ModalCodigoPromocional from './modals/ModalCodigoPromocional';
import ModalSuscribirse from './modals/ModalSuscribirse';
import { fechaLocalHoy } from '../utils/fechaCompletado';
import { movimientosVenta, pendienteDePedido } from '../utils/finanzasPedido';
import { useFiltroPeriodo } from '../hooks/useFiltroPeriodo';
import { formatoNumero } from '../utils/numeros';
import SeccionesPersonalizables from './SeccionesPersonalizables';
import TarjetaColapsable from './TarjetaColapsable';
import { PestanasTienda } from './SelectorTienda';
import { VISTA_TODAS } from '../utils/tiendas';
import { agruparLiberacionesPorPlataforma, cargosDePedido, fechaCorta, montoALiberar, pendientesDeLiberar, plataformasConLiberaciones } from '../utils/plataformasVenta';

// Cuántos días faltan hasta un Timestamp de Firestore, redondeado para
// arriba (así "faltan 0 días" nunca se muestra como "ya venció" de
// prepo si todavía quedan un par de horas).
const diasHasta = (timestamp) => {
  if (!timestamp?.toDate) return null;
  const ms = timestamp.toDate().getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
};

// Abre "Completá tu perfil" (lo monta App.jsx): acceso al plan gratuito Boceto.
const abrirCompletarPerfil = () => window.dispatchEvent(new CustomEvent('abrir-completar-perfil'));

function CartelSuscripcion({ suscripcion, planContratado, onAbrirContacto, onAbrirPromo, onAbrirSuscribirse, contactoEnviado, esMiembro }) {
  if (!suscripcion) return null;
  const perfilCompleto = !!suscripcion.perfilCompleto;

  if (suscripcion.estado === 'activa') {
    const dias = diasHasta(suscripcion.cicloFin);
    return (
      <div className="card" style={{ background: 'var(--accentDim)', border: '1px solid var(--accent)', marginBottom: '16px' }}>
        <div style={{ fontSize: '13px', color: 'var(--text)' }}>
          ✓ Plan <strong>{planContratado?.nombre || '—'}</strong> activo
          {dias !== null ? ` — se renueva en ${dias} día${dias === 1 ? '' : 's'}` : ''}.
          {' '}Mirá el detalle de tu consumo en <strong>Mi emprendimiento</strong>.
        </div>
      </div>
    );
  }

  if (suscripcion.estado === 'trial') {
    const dias = diasHasta(suscripcion.trialFin);
    return (
      <div className="card" style={{ background: 'var(--infoDim)', border: '1px solid var(--info)', marginBottom: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ fontSize: '13px', color: 'var(--text)' }}>
            🕐 Te quedan <strong>{dias !== null ? `${dias} día${dias === 1 ? '' : 's'}` : 'unos días'} con todas las funciones</strong>.{' '}
            {perfilCompleto
              ? <>Tu perfil está completo: cuando termine la prueba seguís <strong>gratis con el plan Boceto</strong>, o podés contratar un plan para mantener todo.</>
              : <>Completá tu perfil y, cuando termine la prueba, seguís <strong>gratis con el plan Boceto</strong>.</>}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {!perfilCompleto && !esMiembro && (
              <button className="btn btn-primary" style={{ fontSize: '12px', padding: '6px 12px' }} onClick={abrirCompletarPerfil}>
                Completar perfil
              </button>
            )}
            <button
              className="btn"
              style={{ fontSize: '12px', padding: '6px 12px' }}
              onClick={onAbrirPromo}
              disabled={contactoEnviado === false}
              title={contactoEnviado === false ? 'Enviá primero el formulario de contacto para poder activar un código promocional.' : undefined}
            >
              🎟️ Activar código promocional
            </button>
            <button className="btn" style={{ fontSize: '12px', padding: '6px 12px' }} onClick={onAbrirContacto}>
              Contactar
            </button>
            {onAbrirSuscribirse && (
              <button className={`btn ${perfilCompleto ? 'btn-primary' : ''}`} style={{ fontSize: '12px', padding: '6px 12px' }} onClick={onAbrirSuscribirse}>
                Contratar plan
              </button>
            )}
          </div>
        </div>
        {contactoEnviado === false && (
          <div style={{ fontSize: '11px', color: 'var(--text2)', marginTop: '8px' }}>
            Para activar un código promocional primero tenés que enviar el formulario de contacto.
          </div>
        )}
      </div>
    );
  }

  if (suscripcion.estado === 'lectura') {
    const dias = diasHasta(suscripcion.fechaLimiteLectura);
    return (
      <div className="card" style={{ background: 'var(--dangerDim)', border: '1px solid var(--danger)', marginBottom: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ fontSize: '13px', color: 'var(--text)' }}>
            ⚠ Tu cuenta está en <strong>modo lectura</strong> por falta de pago
            {dias !== null ? ` — si no se regulariza en ${dias} día${dias === 1 ? '' : 's'}, se bloquea` : ', se bloquea si no se regulariza'}.
            {!esMiembro && <> Completá tu perfil y seguí usando Manager3D <strong>gratis con el plan Boceto</strong>.</>}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {!esMiembro && (
              <button className="btn btn-primary" style={{ fontSize: '12px', padding: '6px 12px' }} onClick={abrirCompletarPerfil}>
                Seguir gratis con Boceto
              </button>
            )}
            <button className="btn" style={{ fontSize: '12px', padding: '6px 12px' }} onClick={onAbrirContacto}>
              Contactar
            </button>
            {onAbrirSuscribirse && (
              <button className="btn" style={{ fontSize: '12px', padding: '6px 12px' }} onClick={onAbrirSuscribirse}>
                Pagar plan
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (suscripcion.estado === 'suspendida') {
    return (
      <div className="card" style={{ background: 'var(--dangerDim)', border: '1px solid var(--danger)', marginBottom: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ fontSize: '13px', color: 'var(--text)' }}>
            🔒 Tu suscripción está <strong>suspendida</strong>. No podés crear ni editar información hasta que se reactive. Contactate con el área comercial para regularizar tu situación.
          </div>
          <button className="btn btn-primary" style={{ fontSize: '12px', padding: '6px 12px' }} onClick={onAbrirContacto}>
            Solicitar reactivación
          </button>
        </div>
      </div>
    );
  }

  return null;
}

// Referencia fija: una lista vacía nueva en cada dibujado recalcularía todo el resumen.
const SIN_COMPRAS = [];

export default function ResumenPage() {
  const { pedidos } = usePedidos();
  const { compras: comprasCuenta } = useCompras();
  const { suscripcion, planContratado, cuentaId, esMiembro } = useCuenta();
  const { fmt, cfg, hayVariasTiendas, tiendaVista } = useConfig();
  // Las compras son de toda la cuenta (el stock y los insumos se comparten entre tiendas): no se pueden
  // repartir por tienda, así que se descuentan sólo en la vista "Todas".
  const comprasSeparadas = hayVariasTiendas && tiendaVista !== VISTA_TODAS;
  const compras = comprasSeparadas ? SIN_COMPRAS : comprasCuenta;
  const [modalContactoOpen, setModalContactoOpen] = useState(false);
  const [modalSuscribirseOpen, setModalSuscribirseOpen] = useState(false);
  const [modalPromoOpen, setModalPromoOpen] = useState(false);

  // Para poder activar un código promocional durante el trial, primero hay
  // que haber enviado el formulario de contacto (ver
  // functions/http/codigosPromocionales.js, que es quien realmente lo
  // exige) -- acá sólo se consulta una vez si ya existe, para deshabilitar
  // el botón con una explicación en vez de dejar que el usuario se entere
  // recién al tocar "Activar" y recibir el error de la función.
  const [contactoEnviado, setContactoEnviado] = useState(null);
  useEffect(() => {
    if (!cuentaId || suscripcion?.estado !== 'trial') return;
    getDoc(doc(db, 'solicitudesContacto', cuentaId))
      .then((snap) => setContactoEnviado(snap.exists()))
      .catch((e) => console.error('Error al verificar el formulario de contacto:', e));
  }, [cuentaId, suscripcion?.estado]);

  // Se persiste en localStorage para que el período elegido quede fijo al
  // salir y volver a "Resumen", hasta que se elija otro.
  const { diasPeriodo, setDiasPeriodo, fechaDesde, setFechaDesde, fechaHasta, setFechaHasta } =
    useFiltroPeriodo('filtroPeriodo.resumen', 7);

  const canvasRef = useRef(null);


  const parseFechaCreado = (str) => {
    if (!str) return null;
    const parts = str.split('/');
    if (parts.length === 3) return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    return null;
  };

  const getFechaVenta = (p) => {
    if (p.fechaCompletado) return p.fechaCompletado;
    if (p.fechaPedido) return p.fechaPedido;
    if (p.creado) return parseFechaCreado(p.creado);
    return null;
  };

  // Helper: compute net sale price after discount for an order (available component-wide)
  const precioNetoFor = (p) => {
    const descuentoMonto = parseFloat(p.descuentoMonto) || 0;
    const descuentoPct = Math.max(0, Math.min(100, parseFloat(p.descuentoPct) || 0));
    const descuentoTotal = descuentoMonto > 0
      ? descuentoMonto
      : ((p.precioVenta || 0) * (descuentoPct / 100));
    return Math.max(0, (p.precioVenta || 0) - descuentoTotal);
  };

  // Calculate Date Boundaries
  const periodDates = useMemo(() => {
    // "Hasta" cuando no hay fecha explícita tiene que ser el fin del día de
    // HOY (23:59:59), no el instante exacto actual: los pedidos/compras se
    // comparan anclados al mediodía (T12:00:00, ver getIsOrderInPeriod más
    // abajo), así que antes de mediodía "ahora" quedaba antes que ese
    // mediodía de hoy y todo lo cargado esa misma mañana se caía del
    // período por estar "en el futuro".
    const hasta = fechaHasta ? new Date(fechaHasta + 'T23:59:59') : new Date(fechaLocalHoy() + 'T23:59:59');
    let desde;
    if (fechaDesde) {
      desde = new Date(fechaDesde + 'T00:00:00');
    } else {
      if (diasPeriodo === 0) {
        // "Todo el período": antes arrancaba en new Date(0) (1/1/1970), lo
        // que corría toda la escala del gráfico décadas para atrás sin
        // datos reales ahí. Usa la fecha más vieja entre PEDIDOS y COMPRAS
        // -- no sólo pedidos: si "todo" dejara afuera compras viejas, la
        // rentabilidad/gastos del período quedarían mal (gastos reales que
        // no se están contando).
        const fechasVentas = pedidos
          .map(getFechaVenta)
          .filter(Boolean)
          .map(f => new Date(f + 'T00:00:00'))
          .filter(d => !isNaN(d));
        const fechasCompras = compras
          .map(c => c.fecha)
          .filter(Boolean)
          .map(f => new Date(f + 'T00:00:00'))
          .filter(d => !isNaN(d));
        const todasLasFechas = [...fechasVentas, ...fechasCompras];
        desde = todasLasFechas.length ? new Date(Math.min(...todasLasFechas.map(d => d.getTime()))) : new Date(hasta);
        desde.setHours(0, 0, 0, 0);
      } else {
        desde = new Date(hasta);
        desde.setDate(desde.getDate() - diasPeriodo);
        desde.setHours(0, 0, 0, 0);
      }
    }
    return { desde, hasta };
  }, [diasPeriodo, fechaDesde, fechaHasta, pedidos, compras]);

  // Filter orders and expenses by period
  const { filteredPedidos, completados, comprasPeriodo, totalVentas, totalCostos, totalCargos, gastos, ganancia, rentab, totalPendienteGlobal, movimientosVentaPeriodo } = useMemo(() => {
    const { desde, hasta } = periodDates;

    // Las fechas de movimiento (fechaAbonado / fechaCompletado) siempre se
    // guardan en formato YYYY-MM-DD (fechaLocalHoy o el <input type="date">),
    // a diferencia de fechaRef más abajo que también puede venir en dd/mm/aaaa.
    const fechaMovimientoEnRango = (fechaStr) => {
      if (!fechaStr) return false;
      const d = new Date(fechaStr + 'T12:00:00');
      return d >= desde && d <= hasta;
    };

    const getIsOrderInPeriod = (p) => {
      const fechaRef = (p.state === 'completado' || p.estado === 'completado' || p.estado === 'enviado') && p.fechaCompletado
        ? p.fechaCompletado
        : (p.fechaPedido || p.fecha || p.creado);
      if (!fechaRef) return true;

      let d;
      if (fechaRef.includes('-') && fechaRef.length === 10) {
        d = new Date(fechaRef + 'T12:00:00');
      } else {
        const parts = fechaRef.split('/');
        if (parts.length === 3) d = new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
        else return true;
      }
      return d >= desde && d <= hasta;
    };

    const fp = pedidos.filter(getIsOrderInPeriod);

    // Completados with sales price (neto: descuento aplicado). Esta lista
    // sigue usándose tal cual para Costos/Ganancia/Rentabilidad y para la
    // tabla de abajo -- no se tocó esa parte del cálculo.
    const comp = fp.filter(p => (p.estado === 'completado' || p.estado === 'listo' || p.estado === 'enviado') && (p.precioVenta || 0) > 0);

    // "Ventas" sale de los MOVIMIENTOS de cada pedido (ver
    // utils/finanzasPedido.js) en vez de una única fecha por pedido: lo
    // abonado cuenta en su fecha de abono, y el saldo de un pedido
    // enviado/completado cuenta en su fecha de completado. Por eso se
    // recorren TODOS los pedidos (no sólo `fp`, que filtra por la fecha de
    // REFERENCIA del pedido) y se filtra cada movimiento por su propia fecha
    // -- una seña cobrada este mes en un pedido que recién se completa el
    // mes que viene tiene que contar en el mes en que se cobró.
    const movimientos = pedidos.flatMap(movimientosVenta);
    const movPeriodo = movimientos.filter(m => fechaMovimientoEnRango(m.fecha));
    const v = movPeriodo.reduce((s, m) => s + m.monto, 0);

    // Cost calculation: por defecto solo electricidad + mano de obra (el
    // resto -filamento, insumos, mantenimiento- se asume cubierto por
    // "Gastos compras" más abajo). Con cfg.costoCompletoActivo, "Gastos"
    // suma el costo unitario completo del producto (pz.costoUnitario/total,
    // ya calculado en Calculadora/Biblioteca) y las compras dejan de
    // restarse en la rentabilidad (ver más abajo) para no duplicar.
    // OJO: no re-sumar pz.costeFil/costeMant/costeIns sueltos acá -- piezas
    // creadas desde Biblioteca o desde una solicitud web (construirPiezaDesdeBibParaPedido/
    // construirPiezaDesdeSolicitud) nunca setean esos campos individuales,
    // solo costoUnitario/total, así que sumarlos por separado subestima el costo.
    const c = comp.reduce((s, p) => {
      const cp = p.piezas.reduce((a, pz) => {
        const costeUnitario = cfg.costoCompletoActivo
          ? (pz.costoUnitario || pz.total || 0)
          : (pz.costeElec || 0) + (pz.costeMO || 0);
        return a + costeUnitario * pz.cantidad;
      }, 0);
      return s + cp;
    }, 0);

    // Expenses/purchases filtering
    const compPer = compras.filter(c => {
      if (!c.fecha) return true;
      const d = new Date(c.fecha + 'T12:00:00');
      return d >= desde && d <= hasta;
    });

    const g = compPer.reduce((s, c) => s + (c.total || c.precio || 0), 0);

    // Lo que cobran las plataformas (comisión, impuestos, envío a cargo) de los mismos pedidos que dan los costos.
    const cargos = comp.reduce((s, p) => s + cargosDePedido(p).total, 0);

    const gan = (cfg.costoCompletoActivo ? v - c : v - c - g) - cargos;
    const rent = v > 0 ? (gan / v * 100) : 0;

    const totalPend = pedidos.reduce((s, p) => s + pendienteDePedido(p), 0);

    return {
      filteredPedidos: fp,
      completados: comp,
      comprasPeriodo: compPer,
      totalVentas: v,
      totalCostos: c,
      totalCargos: cargos,
      gastos: g,
      ganancia: gan,
      rentab: rent,
      totalPendienteGlobal: totalPend,
      movimientosVentaPeriodo: movPeriodo
    };
  }, [pedidos, compras, periodDates, cfg.costoCompletoActivo]);

  // Dinero retenido por las plataformas: no depende del período elegido, es lo que falta que te acrediten hoy.
  const pendientesLiberacion = useMemo(() => pendientesDeLiberar(pedidos, fechaLocalHoy()), [pedidos]);
  const totalPorLiberar = pendientesLiberacion.reduce((s, p) => s + montoALiberar(p), 0);
  // Detalle por día y filtro por plataforma, para controlar día a día lo que cada plataforma tiene que acreditar.
  const [filtroLiberacion, setFiltroLiberacion] = useState('');
  const plataformasLiberacion = useMemo(() => plataformasConLiberaciones(pendientesLiberacion), [pendientesLiberacion]);
  // Si la plataforma elegida ya no tiene nada retenido (se liberó o se cambió), se vuelve a ver todo.
  const filtroActivo = plataformasLiberacion.includes(filtroLiberacion) ? filtroLiberacion : '';
  const gruposLiberacion = useMemo(() => agruparLiberacionesPorPlataforma(pendientesLiberacion, filtroActivo), [pendientesLiberacion, filtroActivo]);
  // Renglones abiertos del detalle ("Mercado Libre" = una plataforma, "Mercado Libre|2026-12-20" = un día de esa plataforma).
  const [liberacionesAbiertas, setLiberacionesAbiertas] = useState(() => new Set());
  const hayAbiertas = liberacionesAbiertas.size > 0;
  const alternarLiberacion = (clave) => setLiberacionesAbiertas((prev) => {
    const sig = new Set(prev);
    if (sig.has(clave)) sig.delete(clave); else sig.add(clave);
    return sig;
  });
  // Un renglón que se abre y cierra con clic o con el teclado.
  const filaPlegable = (clave) => ({
    role: 'button',
    tabIndex: 0,
    'aria-expanded': liberacionesAbiertas.has(clave),
    onClick: () => alternarLiberacion(clave),
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alternarLiberacion(clave); } }
  });
  const totalLiberacionFiltrado = gruposLiberacion.reduce((s, g) => s + g.total, 0);
  const pedidosLiberacionFiltrados = gruposLiberacion.reduce((s, g) => s + g.cantidad, 0);

  // Aggregate helpers for graph -- reciben la lista de MOVIMIENTOS de venta
  // del período ({ monto, fecha }, ver utils/finanzasPedido.js), no pedidos:
  // un mismo pedido puede aportar a dos fechas distintas (abono + saldo).
  const agruparPorDia = (movs, desde, hasta) => {
    const map = {};
    const cur = new Date(desde);
    while (cur <= hasta) {
      const k = cur.toISOString().slice(0, 10);
      map[k] = 0;
      cur.setDate(cur.getDate() + 1);
    }
    movs.forEach(m => {
      if (m.fecha && map[m.fecha] !== undefined) map[m.fecha] += m.monto;
    });
    return Object.entries(map).map(([k, val]) => ({ label: k.slice(8, 10) + '-' + k.slice(5, 7), ventas: val }));
  };

  const agruparPorSemana = (movs, desde, hasta) => {
    const semanas = [];
    const cur = new Date(desde);
    while (cur <= hasta) {
      const fin = new Date(cur);
      fin.setDate(fin.getDate() + 6);
      const k = cur.toISOString();
      semanas.push({ label: k.slice(8, 10) + '-' + k.slice(5, 7), desde: new Date(cur), hasta: fin <= hasta ? fin : hasta, ventas: 0 });
      cur.setDate(cur.getDate() + 7);
    }
    movs.forEach(m => {
      const f = m.fecha ? new Date(m.fecha + 'T12:00:00') : null;
      if (!f) return;
      const sem = semanas.find(s => f >= s.desde && f <= s.hasta);
      if (sem) sem.ventas += m.monto;
    });
    return semanas;
  };

  const agruparPorMes = (movs, desde, hasta) => {
    const map = {};
    const cur = new Date(desde.getFullYear(), desde.getMonth(), 1);
    while (cur <= hasta) {
      const k = cur.toISOString().slice(0, 7);
      map[k] = 0;
      cur.setMonth(cur.getMonth() + 1);
    }
    movs.forEach(m => {
      const mes = m.fecha ? m.fecha.slice(0, 7) : null;
      if (mes && map[mes] !== undefined) map[mes] += m.monto;
    });
    return Object.entries(map).map(([k, val]) => ({ label: k.slice(5) + '/' + k.slice(2, 4), ventas: val }));
  };

  // Canvas Drawing Graph effect
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!movimientosVentaPeriodo.length) {
      return;
    }

    const { desde, hasta } = periodDates;
    const diffDias = (hasta - desde) / (1000 * 60 * 60 * 24);
    const puntos = diffDias <= 31 ? agruparPorDia(movimientosVentaPeriodo, desde, hasta)
                 : diffDias <= 180 ? agruparPorSemana(movimientosVentaPeriodo, desde, hasta)
                 : agruparPorMes(movimientosVentaPeriodo, desde, hasta);

    let acum = 0;
    const labels = puntos.map(p => p.label);
    const dataAcum = puntos.map(p => { acum += p.ventas; return Math.round(acum); });
    const dataBars = puntos.map(p => Math.round(p.ventas));

    const ctx = canvas.getContext('2d');
    const W = canvas.parentElement.offsetWidth || 500;
    const H = 200;

    canvas.width = W * window.devicePixelRatio;
    canvas.height = H * window.devicePixelRatio;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

    const PAD = { top: 20, right: 20, bottom: 40, left: 70 };
    const gW = W - PAD.left - PAD.right;
    const gH = H - PAD.top - PAD.bottom;
    const maxAcum = Math.max(...dataAcum, 1);
    const n = labels.length;
    const barW = Math.max(4, (gW / n) * 0.5);

    ctx.clearRect(0, 0, W, H);

    // Colores en vivo de la paleta actual (incluye retoques de "Paleta
    // personalizada"): este canvas no puede usar var(--x) directo como el
    // resto del DOM, así que hay que leer el valor ya calculado de cada
    // variable CSS en el momento de dibujar -- por eso el efecto también
    // depende de cfg.palette/cfg.paletaCustom más abajo, para redibujar
    // apenas cambian.
    const raiz = getComputedStyle(document.documentElement);
    const leer = (nombre, fallback) => (raiz.getPropertyValue(nombre) || '').trim() || fallback;
    const cAccent = leer('--accent', '#6ee7b7');
    const cBorder = leer('--border', '#2a2f3e');
    const cText3 = leer('--text3', '#555d74');

    // Draw horizontal grid lines
    ctx.strokeStyle = cBorder;
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
      const y = PAD.top + gH - (gH / 4) * i;
      ctx.beginPath();
      ctx.moveTo(PAD.left, y);
      ctx.lineTo(PAD.left + gW, y);
      ctx.stroke();

      ctx.fillStyle = cText3;
      ctx.font = '10px Inter,sans-serif';
      ctx.textAlign = 'right';
      const val = Math.round(maxAcum / 4 * i);
      ctx.fillText(val >= 1000 ? '$' + (val / 1000).toFixed(0) + 'k' : '$' + val, PAD.left - 6, y + 3);
    }

    // Draw daily bars
    ctx.globalAlpha = 0.2;
    dataBars.forEach((v, i) => {
      const x = PAD.left + (gW / n) * (i + 0.5) - barW / 2;
      const bH = (v / maxAcum) * gH;
      const y = PAD.top + gH - bH;
      ctx.fillStyle = cAccent;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, bH, 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Draw cumulative line chart
    ctx.strokeStyle = cAccent;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    dataAcum.forEach((v, i) => {
      const x = PAD.left + (gW / n) * (i + 0.5);
      const y = PAD.top + gH - (v / maxAcum) * gH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Draw cumulative line dots
    dataAcum.forEach((v, i) => {
      const x = PAD.left + (gW / n) * (i + 0.5);
      const y = PAD.top + gH - (v / maxAcum) * gH;
      ctx.fillStyle = cAccent;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    });

    // Draw labels
    ctx.fillStyle = cText3;
    ctx.font = '10px Inter,sans-serif';
    ctx.textAlign = 'center';
    labels.forEach((lbl, i) => {
      if (n <= 12 || i % Math.ceil(n / 12) === 0) {
        const x = PAD.left + (gW / n) * (i + 0.5);
        ctx.fillText(lbl, x, H - 6);
      }
    });

    // Draw vertical title
    ctx.save();
    ctx.translate(12, PAD.top + gH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = cText3;
    ctx.font = '10px Inter,sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Acumulado', 0, 0);
    ctx.restore();
  }, [movimientosVentaPeriodo, periodDates, cfg?.palette, cfg?.paletaCustom]);

  // Listener para redibujar el canvas en caso de cambio de tamaño de pantalla
  useEffect(() => {
    const handleResize = () => {
      const canvas = canvasRef.current;
      if (!canvas || !movimientosVentaPeriodo.length) return;
      const W = canvas.parentElement.offsetWidth || 500;
      const H = 200;
      canvas.width = W * window.devicePixelRatio;
      canvas.height = H * window.devicePixelRatio;
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [movimientosVentaPeriodo]);


  // Printer utilization logic
  const printerHours = useMemo(() => {
    const mapa = {};
    filteredPedidos.forEach(p => {
      p.piezas.forEach(pz => {
        const nombre = pz.impresoraNombre || 'Sin asignar';
        const h = parseFloat(pz.horas * pz.cantidad) || 0;
        mapa[nombre] = (mapa[nombre] || 0) + h;
      });
    });

    const entries = Object.entries(mapa).sort((a, b) => b[1] - a[1]);
    const maxH = entries.length > 0 ? entries[0][1] : 0;

    return entries.map(([nombre, horas]) => {
      const pct = maxH > 0 ? (horas / maxH * 100).toFixed(1) : 0;
      const hh = Math.floor(horas);
      const mm = Math.round((horas - hh) * 60);
      const label = hh > 0 ? (mm > 0 ? `${hh}h ${mm}m` : `${hh}h`) : `${mm}m`;
      return { nombre, label, pct };
    });
  }, [filteredPedidos]);

  // Order sorted completed
  const sortedCompletados = useMemo(() => {
    return [...completados].sort((a, b) => {
      const fa = getFechaVenta(a) || '';
      const fb = getFechaVenta(b) || '';
      return fb.localeCompare(fa);
    });
  }, [completados]);

  // Lo que cobran las plataformas es un costo de producción (intangible): queda registrado una fila por concepto de
  // cada pedido (los mismos pedidos que dan los costos del período), en la sección "Plataformas de venta".
  const gastosPlataforma = useMemo(() => completados.flatMap((p) => {
    const cargos = cargosDePedido(p);
    const pedido = `pedido #${String(p.id).padStart(4, '0')} · ${p.cliente || 'Sin nombre'}`;
    return [['Costo de venta', cargos.venta], ['Impuestos', cargos.impuestos], ['Envío a cargo', cargos.envio]]
      .filter(([, monto]) => monto > 0)
      .map(([concepto, monto]) => ({
        id: `plat-${p.id}-${concepto}`, fecha: getFechaVenta(p) || '', concepto, pedido, plataforma: p.plataforma || '', total: monto
      }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }).sort((a, b) => b.fecha.localeCompare(a.fecha)), [completados]);

  // Sorted purchases
  const sortedCompras = useMemo(() => {
    return [...comprasPeriodo].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  }, [comprasPeriodo]);

  const catBadgeClass = (cat) =>
    ({
      Insumos: 'badge-pending',
      Equipos: 'badge-progress',
      Accesorios: 'badge-listo',
      Impuestos: 'badge-done',
      Otros: 'badge-cancelled'
    }[cat] || '');

  // Secciones que la persona puede acomodar u ocultar con "Personalizar pantalla".
  // El selector de período se puede mover pero no ocultar: de él depende todo lo demás.
  const secciones = [
    {
      id: 'periodo',
      titulo: 'Período y filtros',
      fija: true,
      nodo: (
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
        <div>
          <div className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span>Panel de Rendimiento</span>
            <span style={{ fontSize: '11px', fontWeight: 600, padding: '3px 10px', borderRadius: '20px', background: 'var(--accentDim)', color: 'var(--accent)', fontFamily: 'var(--mono)' }}>
              3D Insights
            </span>
          </div>
          <div className="page-sub" style={{ marginBottom: 0, marginTop: '4px' }}>
            Métricas clave de facturación, rentabilidad y actividad del taller.
          </div>
        </div>

        {/* Date period selector moderno */}
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '999px', padding: '4px 6px', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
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
      </div>
      )
    },
    {
      id: 'indicadores',
      titulo: 'Indicadores',
      nodo: (
<div className="grid6" style={{ marginBottom: '20px' }}>
        {/* Ventas */}
        <div className="metric-card-modern accent-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Ventas
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--accentDim)', color: 'var(--accent)' }}>
              📈
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--accent)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {fmt(totalVentas)}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Ingresos en el período
          </div>
        </div>

        {/* Costos */}
        <div className="metric-card-modern">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Costos Prod.
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--bg3)', color: 'var(--text2)' }}>
              ⚙️
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {fmt(totalCostos + totalCargos)}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            {totalCargos > 0 ? `Prod. ${fmt(totalCostos)} · plataformas ${fmt(totalCargos)}` : 'Mano obra / energía'}
          </div>
        </div>

        {/* Ganancia */}
        <div className="metric-card-modern accent-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Ganancia Neta
            </span>
            <div className="metric-icon-wrap" style={{ background: ganancia >= 0 ? 'var(--accentDim)' : 'var(--dangerDim)', color: ganancia >= 0 ? 'var(--accent)' : 'var(--danger)' }}>
              💰
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: ganancia >= 0 ? 'var(--accent)' : 'var(--danger)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {fmt(ganancia)}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            {totalCargos > 0 ? 'Después de cargos de plataformas' : 'Margen real obtenido'}
          </div>
        </div>

        {/* Gastos Compras */}
        <div className="metric-card-modern danger-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Compras/Insumos
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--dangerDim)', color: 'var(--danger)' }}>
              📦
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--danger)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {fmt(gastos)}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Filamentos y repuestos
          </div>
        </div>

        {/* Rentabilidad */}
        <div className="metric-card-modern info-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Rentabilidad
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--infoDim)', color: 'var(--info)' }}>
              🎯
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: rentab >= 0 ? 'var(--info)' : 'var(--danger)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {formatoNumero(rentab, 1)}%
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Retorno s/ ventas
          </div>
        </div>

        {/* Pendiente Global */}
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
            {fmt(totalPendienteGlobal)}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Saldos pendientes
          </div>
        </div>
      </div>
      )
    },
    // Dinero que las plataformas todavía no acreditaron (pedidos con fecha de liberación futura).
    ...(pendientesLiberacion.length || totalCargos > 0 ? [{
      id: 'plataformas',
      titulo: 'Plataformas de venta',
      nodo: (
<div className="card" style={{ marginBottom: '20px' }}>
        <div className="card-title">Plataformas de venta</div>
        <div className="grid3" style={{ marginBottom: '10px' }}>
          <div className="metric-card-modern">
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Cargos del período</span>
            <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--danger)', fontFamily: 'var(--display)', marginTop: '2px' }}>{fmt(totalCargos)}</div>
            <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>Costo de venta, impuestos y envío</div>
          </div>
          <div className="metric-card-modern warn-top">
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Por liberar</span>
            <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--warn)', fontFamily: 'var(--display)', marginTop: '2px' }}>{fmt(totalPorLiberar)}</div>
            <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>{pendientesLiberacion.length} pedido{pendientesLiberacion.length === 1 ? '' : 's'} con el dinero retenido</div>
          </div>
          <div className="metric-card-modern">
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Próxima liberación</span>
            <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text)', fontFamily: 'var(--display)', marginTop: '2px' }}>
              {pendientesLiberacion.length ? fechaCorta(pendientesLiberacion[0].fechaLiberacion) : '—'}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
              {pendientesLiberacion.length ? fmt(montoALiberar(pendientesLiberacion[0])) : 'Nada retenido'}
            </div>
          </div>
        </div>
        {pendientesLiberacion.length > 0 && (
          <TarjetaColapsable
            compacta
            abiertaInicial
            clave="resumen.liberaciones"
            titulo="Dinero retenido por liberar"
            resumen={`${pedidosLiberacionFiltrados} pedido${pedidosLiberacionFiltrados === 1 ? '' : 's'} · ${fmt(totalLiberacionFiltrado)}${filtroActivo ? ` · ${filtroActivo}` : ''}`}
          >
            {plataformasLiberacion.length > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <label htmlFor="filtro-liberacion" style={{ fontSize: '12px', color: 'var(--text3)' }}>Plataforma</label>
                <select id="filtro-liberacion" value={filtroActivo} onChange={(e) => setFiltroLiberacion(e.target.value)} style={{ width: 'auto', minWidth: '180px' }}>
                  <option value="">Todas ({fmt(totalPorLiberar)})</option>
                  {plataformasLiberacion.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            )}
            {/* Plataforma → día → cliente: todo plegado de entrada; se abre tocando cada renglón. */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '6px' }}>
              <button className="btn btn-sm" onClick={() => setLiberacionesAbiertas(hayAbiertas ? new Set() : new Set(gruposLiberacion.flatMap((g) => [g.plataforma, ...g.dias.map((d) => `${g.plataforma}|${d.fecha}`)])))}>
                {hayAbiertas ? 'Cerrar todo' : 'Abrir todo'}
              </button>
            </div>
            <div className="res-tabla-wrap">
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Plataforma · día · cliente</th>
                    <th style={{ textAlign: 'right' }}>A recibir</th>
                  </tr>
                </thead>
                <tbody>
                  {gruposLiberacion.map((g) => {
                    const platAbierta = liberacionesAbiertas.has(g.plataforma);
                    return (
                      <React.Fragment key={g.plataforma}>
                        <tr {...filaPlegable(g.plataforma)} style={{ background: 'var(--bg3)', cursor: 'pointer' }}>
                          <td style={{ fontWeight: 700 }}>
                            {platAbierta ? '▾' : '▸'} {g.plataforma}
                            <span style={{ fontWeight: 400, fontSize: '12px', color: 'var(--text3)', marginLeft: '8px' }}>
                              {g.cantidad} pedido{g.cantidad === 1 ? '' : 's'} · próxima liberación {fechaCorta(g.dias[0].fecha)}
                            </span>
                          </td>
                          <td style={{ fontFamily: 'var(--mono)', textAlign: 'right', color: 'var(--accent)', fontWeight: 700 }}>{fmt(g.total)}</td>
                        </tr>
                        {platAbierta && g.dias.map((d) => {
                          const claveDia = `${g.plataforma}|${d.fecha}`;
                          const diaAbierto = liberacionesAbiertas.has(claveDia);
                          return (
                            <React.Fragment key={claveDia}>
                              <tr {...filaPlegable(claveDia)} style={{ cursor: 'pointer' }}>
                                <td style={{ paddingLeft: '28px', fontWeight: 600 }}>
                                  {diaAbierto ? '▾' : '▸'}{' '}
                                  <span style={{ fontFamily: 'var(--mono)' }}>
                                    {new Date(`${d.fecha}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}
                                  </span>
                                  <span style={{ fontWeight: 400, fontSize: '12px', color: 'var(--text3)', marginLeft: '8px' }}>
                                    {d.cantidad} pedido{d.cantidad === 1 ? '' : 's'}
                                  </span>
                                </td>
                                <td style={{ fontFamily: 'var(--mono)', textAlign: 'right', fontWeight: 600 }}>{fmt(d.total)}</td>
                              </tr>
                              {diaAbierto && d.pedidos.map(({ pedido, monto }) => (
                                <tr key={pedido.id}>
                                  <td style={{ paddingLeft: '56px', color: 'var(--text2)' }}>
                                    {pedido.cliente || 'Sin nombre'}
                                    <span style={{ fontSize: '11px', color: 'var(--text3)', marginLeft: '8px', fontFamily: 'var(--mono)' }}>#{String(pedido.id).padStart(4, '0')}</span>
                                  </td>
                                  <td style={{ fontFamily: 'var(--mono)', textAlign: 'right' }}>{fmt(monto)}</td>
                                </tr>
                              ))}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </TarjetaColapsable>
        )}
        {gastosPlataforma.length > 0 && (
          <TarjetaColapsable
            compacta
            clave="resumen.cargosPlataformas"
            titulo="Cargos del período"
            resumen={`${gastosPlataforma.length} concepto${gastosPlataforma.length === 1 ? '' : 's'} · suman a Costos Prod.`}
          >
            <div className="res-tabla-wrap">
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Concepto</th>
                    <th>Plataforma</th>
                    <th>Pedido</th>
                    <th style={{ textAlign: 'right' }}>Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {gastosPlataforma.map((g) => (
                    <tr key={g.id}>
                      <td style={{ fontFamily: 'var(--mono)', color: 'var(--text3)', whiteSpace: 'nowrap' }}>{g.fecha || '—'}</td>
                      <td>{g.concepto}</td>
                      <td>{g.plataforma || '—'}</td>
                      <td style={{ color: 'var(--text2)' }}>{g.pedido}</td>
                      <td style={{ fontFamily: 'var(--mono)', textAlign: 'right', color: 'var(--danger)' }}>{fmt(g.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TarjetaColapsable>
        )}
      </div>
      )
    }] : []),
    {
      id: 'grafico',
      titulo: 'Ventas acumuladas y carga de impresoras',
      nodo: (
<div className="dashboard-main-grid" style={{ marginBottom: '20px', alignItems: 'stretch' }}>
        <div className="glow-card" style={{ padding: '22px', display: 'flex', flexDirection: 'column', minHeight: '310px' }}>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text)', fontFamily: 'var(--display)' }}>
                Curva de Ventas Acumuladas
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text3)' }}>
                Evolución de ingresos y cobros durante el rango seleccionado
              </div>
            </div>
            <span style={{ fontSize: '12px', color: 'var(--accent)', fontWeight: 600, background: 'var(--accentDim)', padding: '3px 8px', borderRadius: '8px' }}>
              ● Ventas
            </span>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '200px' }}>
            {!movimientosVentaPeriodo.length ? (
              <div style={{ color: 'var(--text3)', fontSize: '13px', fontFamily: 'var(--mono)', textAlign: 'center' }}>
                Sin movimientos registrados en este período.
              </div>
            ) : (
              <canvas ref={canvasRef} height="200" style={{ width: '100%', height: '200px', display: 'block' }}></canvas>
            )}
          </div>
        </div>
        
        <div className="glow-card" style={{ padding: '22px', display: 'flex', flexDirection: 'column', minHeight: '310px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text)', fontFamily: 'var(--display)' }}>
                Carga de Impresoras (Horas)
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text3)' }}>
                Distribución de tiempo de impresión por equipo
              </div>
            </div>
            <span style={{ fontSize: '16px' }}>🖨️</span>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: !printerHours.length ? 'center' : 'flex-start' }}>
            {!printerHours.length ? (
              <div className="empty" style={{ margin: 0, padding: '20px' }}>Sin horas de impresión computadas en el período.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {printerHours.map((imp, i) => (
                  <div key={i} className="printer-item-row" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--accent)' }}></span>
                        <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text)' }}>{imp.nombre}</span>
                      </div>
                      <span style={{ fontFamily: 'var(--mono)', fontWeight: 700, fontSize: '12px', color: 'var(--accent)' }}>
                        {imp.label}
                      </span>
                    </div>
                    <div style={{ height: '7px', background: 'var(--bg2)', borderRadius: '999px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                      <div style={{ height: '100%', width: `${imp.pct}%`, background: 'linear-gradient(90deg, var(--accent2), var(--accent))', borderRadius: '999px', transition: 'width 0.5s cubic-bezier(0.16, 1, 0.3, 1)' }}></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      )
    },
    {
      id: 'pedidosCompletados',
      titulo: 'Pedidos completados / listos para entregar',
      nodo: (
<div className="card">
        <div className="card-title">Pedidos completados / listos para entregar</div>
        {!sortedCompletados.length ? (
          <div className="empty">Sin pedidos completados en el período.</div>
        ) : (
          <div className="res-tabla-wrap">
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Descripción</th>
                  <th style={{ textAlign: 'center' }}>Piezas</th>
                  <th style={{ textAlign: 'right' }}>Precio final</th>
                  <th>Completado</th>
                  <th>Entrega</th>
                </tr>
              </thead>
              <tbody>
                {sortedCompletados.map(p => {
                  const fechaMostrar = p.fechaCompletado || p.fechaPedido || p.creado || '—';
                  return (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>{p.cliente}</td>
                      <td style={{ color: 'var(--text2)', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.desc || '—'}
                      </td>
                      <td style={{ fontFamily: 'var(--mono)', textAlign: 'center' }}>
                        {p.piezas.reduce((t, pz) => t + pz.cantidad, 0)}
                      </td>
                      <td style={{ fontFamily: 'var(--mono)', textAlign: 'right', color: 'var(--accent)', fontWeight: 600 }}>
                        {fmt(precioNetoFor(p))}
                      </td>
                      <td style={{ fontFamily: 'var(--mono)', color: p.fechaCompletado ? 'var(--accent)' : 'var(--text3)', whiteSpace: 'nowrap' }}>
                        {fechaMostrar}
                      </td>
                      <td style={{ fontFamily: 'var(--mono)', color: 'var(--text3)', whiteSpace: 'nowrap' }}>{p.fechaEntrega || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )
    },
    {
      id: 'compras',
      titulo: 'Compras del período',
      nodo: (
<div className="card">
        <div className="card-title">Compras del período</div>
        {!sortedCompras.length ? (
          <div className="empty">Sin compras en el período.</div>
        ) : (
          <div className="res-tabla-wrap">
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Descripción</th>
                  <th>Categoría</th>
                  <th>Proveedor</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {sortedCompras.map(c => (
                  <tr key={c.id}>
                    <td style={{ fontFamily: 'var(--mono)', color: 'var(--text3)' }}>{c.fecha || '—'}</td>
                    <td>{c.desc}</td>
                    <td>
                      <span className={`badge ${catBadgeClass(c.cat)}`}>
                        {c.cat || 'Otros'}
                      </span>
                    </td>
                    <td style={{ fontFamily: 'var(--mono)', color: 'var(--text2)' }}>{c.proveedor || '—'}</td>
                    <td style={{ fontFamily: 'var(--mono)', textAlign: 'right', color: 'var(--danger)' }}>
                      {fmt(c.total || c.precio)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )
    }
  ];

  return (
    <div className="page active">
      <CartelSuscripcion suscripcion={suscripcion} planContratado={planContratado} onAbrirContacto={() => setModalContactoOpen(true)} onAbrirPromo={() => setModalPromoOpen(true)} onAbrirSuscribirse={esMiembro ? null : () => setModalSuscribirseOpen(true)} contactoEnviado={contactoEnviado} esMiembro={esMiembro} />
      <SeccionesPersonalizables pantalla="resumen" secciones={secciones} encabezado={(
        <>
<div className="page-title">Resumen</div>
      <div className="page-sub">Análisis de ventas, rentabilidad y uso de impresoras por período.</div>
      <PestanasTienda />
      {comprasSeparadas && (
        <div className="page-sub" style={{ marginTop: '-6px' }}>
          Las compras son de toda la cuenta: acá sólo se descuentan los cargos de plataformas de esta tienda. Mirá la pestaña "Todas" para la rentabilidad completa.
        </div>
      )}
        </>
      )} />

      <ModalContacto
        isOpen={modalContactoOpen}
        onClose={() => {
          setModalContactoOpen(false);
          if (cuentaId && suscripcion?.estado === 'trial') {
            getDoc(doc(db, 'solicitudesContacto', cuentaId))
              .then((snap) => setContactoEnviado(snap.exists()))
              .catch((e) => console.error('Error al verificar el formulario de contacto:', e));
          }
        }}
      />
      <ModalCodigoPromocional isOpen={modalPromoOpen} onClose={() => setModalPromoOpen(false)} />
      <ModalSuscribirse isOpen={modalSuscribirseOpen} onClose={() => setModalSuscribirseOpen(false)} />
    </div>
  );
}
