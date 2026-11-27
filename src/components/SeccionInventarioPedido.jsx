import React, { useEffect, useRef, useState } from 'react';
import { useConfig, useBiblioteca } from '../context/contextos';
import { confirmar } from './Dialogos';
import { useMovimientosInventario } from '../hooks/useMovimientosInventario';
import { formatoCantidad } from '../utils/inventario';
import { consumosDelPedido, marcaSinDescuento, pedidoSinConsumo, ESTADOS_QUE_CONSUMEN } from '../utils/consumoPedido';
import ModalConsumoPedido from './modals/ModalConsumoPedido';
import TarjetaColapsable from './TarjetaColapsable';

// Bloque "Inventario" del detalle del pedido: lo que ya se descontó (con
// opción de deshacer), la marca de que se confirmó sin descontar, o el
// botón para descontarlo. Si el pedido pasa a
// completado o enviado y todavía no se descontó, abre solo la propuesta.

export default function SeccionInventarioPedido({ pedido }) {
  const { cfg } = useConfig();
  const { bibliotecaTodos: biblioteca } = useBiblioteca();
  const { movimientos, borrarMovimiento } = useMovimientosInventario();
  const [abierto, setAbierto] = useState(false);
  const estadoAnterior = useRef(pedido.estado);

  const consumos = consumosDelPedido(movimientos, pedido.id);
  const yaDescontado = consumos.length > 0;
  const sinDescuento = marcaSinDescuento(movimientos, pedido.id);
  // Sólo productos sin impresión (reventa): no hay filamento que descontar.
  const sinConsumo = !yaDescontado && !sinDescuento && pedidoSinConsumo(pedido, biblioteca);

  // Sólo al CAMBIAR a completado/enviado (no al abrir un pedido que ya lo estaba).
  useEffect(() => {
    const antes = estadoAnterior.current;
    estadoAnterior.current = pedido.estado;
    if (antes !== pedido.estado && ESTADOS_QUE_CONSUMEN.includes(pedido.estado) && !yaDescontado && !sinDescuento && !sinConsumo) setAbierto(true);
  }, [pedido.estado, yaDescontado, sinDescuento, sinConsumo]);

  if (!cfg.inventarioHabilitado) return null;

  const deshacer = async () => {
    if (!(await confirmar('Se borran los consumos de este pedido y el stock vuelve a como estaba. Después podés volver a descontarlo.', { titulo: 'Deshacer descuento', peligro: true }))) return;
    for (const m of consumos) await borrarMovimiento(m.id);
  };

  const resumenCerrada = yaDescontado ? 'descontado' : sinDescuento ? 'sin descuento' : sinConsumo ? 'no consume' : 'sin descontar';

  return (
    <>
      <TarjetaColapsable compacta conservar clave="pedido.inventario" titulo="Inventario" resumen={resumenCerrada}>
      {yaDescontado ? (
        <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', flexWrap: 'wrap', fontSize: '13px' }}>
          <div style={{ flex: 1, minWidth: '200px' }}>
            <span className="badge badge-ok">descontado</span>{' '}
            {consumos.map((m) => `${formatoCantidad(-m.cantidad, /filamento\|/.test(m.clave) ? 'g' : 'u')} ${m.nombre}`).join(' · ')}
          </div>
          <button className="btn btn-sm" onClick={deshacer}>Deshacer</button>
        </div>
      ) : sinDescuento ? (
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', fontSize: '13px', color: 'var(--text2)' }}>
          <span className="badge badge-pending">sin descuento</span>
          <span style={{ flex: 1, minWidth: '200px' }}>Se confirmó sin descontar nada del inventario{sinDescuento.creadoPor ? ` (${sinDescuento.creadoPor})` : ''}.</span>
          <button className="btn btn-sm" onClick={() => borrarMovimiento(sinDescuento.id)} title="Quita la marca para poder descontarlo">Deshacer</button>
        </div>
      ) : sinConsumo ? (
        <div style={{ fontSize: '13px', color: 'var(--text2)' }}>
          Este pedido no consume inventario: sólo tiene productos sin impresión.
        </div>
      ) : (
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', fontSize: '13px', color: 'var(--text2)' }}>
          Todavía no se descontó del inventario.
          <button className="btn btn-sm" onClick={() => setAbierto(true)}>Descontar del inventario</button>
        </div>
      )}
      </TarjetaColapsable>
      {/* El modal queda fuera de la tarjeta: se abre solo al confirmar el pedido, aunque la sección esté cerrada. */}
      {abierto && <ModalConsumoPedido pedido={pedido} onClose={() => setAbierto(false)} />}
    </>
  );
}
