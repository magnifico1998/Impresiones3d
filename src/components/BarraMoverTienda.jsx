import React, { useState } from 'react';
import { useClientes, useConfig, useCuenta, usePedidos, usePresupuestos, useUi } from '../context/contextos';
import { confirmar } from './Dialogos';
import { planearDocumentos } from '../utils/moverATienda';
import { ejecutarMovimiento } from '../context/accionesTiendas';
import { tiendaDe } from '../utils/tiendas';

// Barra que aparece al tildar pedidos o presupuestos en sus listas: los pasa a la otra tienda, con sus clientes
// (regla en utils/moverATienda.js → planearDocumentos). No se dibuja sin nada elegido o con una sola tienda.
const cuantos = (n, singular) => `${n} ${singular}${n === 1 ? '' : 's'}`;

export default function BarraMoverTienda({ pedidoIds = [], presupuestoIds = [], onListo }) {
  const { tiendas, hayVariasTiendas, getNewId } = useConfig();
  const { cuentaId } = useCuenta();
  const { showToast } = useUi();
  const { pedidosTodos } = usePedidos();
  const { presupuestosTodos } = usePresupuestos();
  const { clientesTodos } = useClientes();
  const [moviendo, setMoviendo] = useState(false);

  const total = pedidoIds.length + presupuestoIds.length;
  if (!hayVariasTiendas || !total) return null;

  const elegidos = [
    ...pedidosTodos.filter((p) => pedidoIds.includes(p.id)),
    ...presupuestosTodos.filter((p) => presupuestoIds.includes(p.id))
  ];
  // Sólo se ofrece una tienda si algo de lo elegido todavía no está en ella.
  const destinos = tiendas.filter((t) => elegidos.some((d) => tiendaDe(d) !== t.id));

  const mover = async (destino) => {
    const plan = planearDocumentos({
      pedidoIds, presupuestoIds, destino: destino.id,
      pedidos: pedidosTodos, presupuestos: presupuestosTodos, clientes: clientesTodos
    });
    const { clientes } = plan;
    const detalle = [
      `Pasan a "${destino.nombre}": ${cuantos(plan.pedidos.aMover.length, 'pedido')} y ${cuantos(plan.presupuestos.aMover.length, 'presupuesto')}.`,
      `Clientes: ${clientes.aMover.length} se mueven, ${clientes.aCopiar.length} se copian (les queda algo en la otra tienda) y ${clientes.yaEnDestino.length} ya estaban.`
    ].join(' ');
    if (!(await confirmar(detalle, { titulo: '¿Mover a la otra tienda?', textoConfirmar: 'Mover' }))) return;
    setMoviendo(true);
    try {
      await ejecutarMovimiento({ cuentaId, plan, destino: destino.id, getNewId });
      showToast(`✓ Se movió a "${destino.nombre}".`);
      onListo();
    } catch (e) {
      console.error('Error al mover a otra tienda:', e);
      showToast('⚠ No se pudo mover. Revisá lo que quedó en cada tienda y repetilo para lo que falte.', 'error', 9000);
    } finally {
      setMoviendo(false);
    }
  };

  return (
    <div
      className="card"
      style={{ position: 'sticky', top: '8px', zIndex: 20, display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '10px 14px', marginBottom: '12px', borderColor: 'var(--accent)' }}
    >
      <strong style={{ fontSize: '13px' }}>{cuantos(total, 'elegido')}</strong>
      {destinos.map((t) => (
        <button key={t.id} className="btn btn-primary btn-sm" disabled={moviendo} onClick={() => mover(t)}>
          {moviendo ? 'Moviendo...' : `Mover a ${t.nombre}`}
        </button>
      ))}
      <button className="btn btn-sm" disabled={moviendo} onClick={onListo}>Quitar la selección</button>
    </div>
  );
}
