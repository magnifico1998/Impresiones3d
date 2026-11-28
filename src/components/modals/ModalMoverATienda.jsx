import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBiblioteca, useClientes, useConfig, useCuenta, usePedidos, usePresupuestos, useUi } from '../../context/contextos';
import { useCapaModal } from '../CapaModal';
import { confirmar } from '../Dialogos';
import { planearMovimiento } from '../../utils/moverATienda';
import { ejecutarMovimiento } from '../../context/accionesTiendas';
import { stockTotal } from '../../utils/stock';
import { tiendaDe } from '../../utils/tiendas';

// Herramienta para quien ya tenía datos y suma una segunda tienda (o quiere reacomodar): mueve productos de la biblioteca
// de una tienda a la otra, con su stock y su catálogo, y arrastra los pedidos, presupuestos y clientes que dependen de
// ellos. Si un pedido o presupuesto lleva productos de las dos tiendas, se decide acá dónde queda. La regla completa
// está en utils/moverATienda.js y en docs/reglas-de-negocio.md ("Varias tiendas").
export default function ModalMoverATienda({ onClose }) {
  const { tiendas, getNewId } = useConfig();
  const { cuentaId } = useCuenta();
  const { showToast } = useUi();
  const { bibliotecaTodos } = useBiblioteca();
  const { pedidosTodos } = usePedidos();
  const { presupuestosTodos } = usePresupuestos();
  const { clientesTodos } = useClientes();

  const [origen, setOrigen] = useState(tiendas[0].id);
  const [elegidos, setElegidos] = useState(() => new Set());
  const [busqueda, setBusqueda] = useState('');
  const [decisiones, setDecisiones] = useState({ pedidos: {}, presupuestos: {} });
  const [moviendo, setMoviendo] = useState(false);
  const capaModal = useCapaModal({ onClose, activo: true, bloqueado: moviendo });

  const destino = tiendas.find((t) => t.id !== origen) || tiendas[1];
  const nombreDe = (id) => tiendas.find((t) => t.id === id)?.nombre || id;

  const delOrigen = useMemo(() => bibliotecaTodos.filter((p) => tiendaDe(p) === origen), [bibliotecaTodos, origen]);
  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return delOrigen
      .filter((p) => !q || (p.nombre || '').toLowerCase().includes(q) || (p.cat || '').toLowerCase().includes(q))
      .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
  }, [delOrigen, busqueda]);

  const plan = useMemo(() => planearMovimiento({
    productosIds: elegidos, origen, destino: destino.id, decisiones,
    biblioteca: bibliotecaTodos, pedidos: pedidosTodos, presupuestos: presupuestosTodos, clientes: clientesTodos
  }), [elegidos, origen, destino.id, decisiones, bibliotecaTodos, pedidosTodos, presupuestosTodos, clientesTodos]);

  const cambiarOrigen = (id) => {
    setOrigen(id);
    setElegidos(new Set());
    setDecisiones({ pedidos: {}, presupuestos: {} });
  };
  const alternar = (id) => setElegidos((prev) => {
    const sig = new Set(prev);
    if (sig.has(id)) sig.delete(id); else sig.add(id);
    return sig;
  });
  const todosVisibles = visibles.length > 0 && visibles.every((p) => elegidos.has(p.id));
  const alternarVisibles = () => setElegidos((prev) => {
    const sig = new Set(prev);
    visibles.forEach((p) => (todosVisibles ? sig.delete(p.id) : sig.add(p.id)));
    return sig;
  });
  const decidir = (tipo, id, valor) => setDecisiones((prev) => ({ ...prev, [tipo]: { ...prev[tipo], [id]: valor } }));

  const numeroPedido = (id) => `#${String(id).padStart(4, '0')}`;
  // Sin elegir productos también puede haber qué mover: pedidos que quedaron atrás en un movimiento anterior.
  const hayQueMover = plan.productos.length + plan.pedidos.aMover.length + plan.presupuestos.aMover.length > 0;
  const mixtos = plan.pedidos.mixtos.length + plan.presupuestos.mixtos.length;
  const puedeMover = hayQueMover && plan.pendientes === 0 && !moviendo;

  const mover = async () => {
    const detalle = [
      `${plan.productos.length} producto${plan.productos.length === 1 ? '' : 's'} (con su stock y su catálogo)`,
      `${plan.pedidos.aMover.length} pedido${plan.pedidos.aMover.length === 1 ? '' : 's'}`,
      `${plan.presupuestos.aMover.length} presupuesto${plan.presupuestos.aMover.length === 1 ? '' : 's'}`,
      `${plan.clientes.aMover.length} cliente${plan.clientes.aMover.length === 1 ? '' : 's'} (y ${plan.clientes.aCopiar.length} copiado${plan.clientes.aCopiar.length === 1 ? '' : 's'})`
    ].join(', ');
    if (!(await confirmar(`Pasan de "${nombreDe(origen)}" a "${destino.nombre}": ${detalle}.`, { titulo: '¿Mover a la otra tienda?', textoConfirmar: 'Mover' }))) return;
    setMoviendo(true);
    try {
      await ejecutarMovimiento({ cuentaId, plan, origen, destino: destino.id, getNewId });
      showToast(`✓ Se movió todo a "${destino.nombre}".`, 'success', 5000);
      onClose();
    } catch (e) {
      console.error('Error al mover a otra tienda:', e);
      showToast('⚠ No se pudo terminar el movimiento. Revisá lo que quedó en cada tienda y repetilo para lo que falte.', 'error', 9000);
      setMoviendo(false);
    }
  };

  const tarjeta = { border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '10px 12px', marginBottom: '8px', fontSize: '12px' };
  const bloqueMixto = (tipo, titulo, item) => (
    <div key={`${tipo}-${item.id}`} style={tarjeta}>
      <div style={{ fontWeight: 600 }}>{titulo}{item.cliente ? ` · ${item.cliente}` : ''}</div>
      <div style={{ color: 'var(--text2)', margin: '4px 0' }}>
        Lleva <b>{item.mueven.join(', ')}</b> (de {destino.nombre}) y <b>{item.quedan.join(', ')}</b> (de {nombreDe(origen)}).
      </div>
      <label style={{ marginRight: '14px' }}>
        <input type="radio" name={`${tipo}-${item.id}`} onChange={() => decidir(tipo, item.id, 'origen')}
          checked={decisiones[tipo][item.id] === 'origen' || (!item.obligatorio && !decisiones[tipo][item.id])} />{' '}
        Queda en {nombreDe(origen)}
      </label>
      <label>
        <input type="radio" name={`${tipo}-${item.id}`} checked={decisiones[tipo][item.id] === 'destino'} onChange={() => decidir(tipo, item.id, 'destino')} />{' '}
        Pasa a {destino.nombre}
      </label>
    </div>
  );

  return createPortal(
    <div className="modal-overlay open" {...capaModal} style={{ zIndex: 120, padding: '20px 16px' }}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()} style={{ margin: 'auto', maxWidth: '760px' }}>
        <div className="modal-title">Mover a otra tienda</div>
        <div className="modal-sub">
          Elegí los productos que pasan de una tienda a la otra. Van con su stock y su catálogo, y se llevan los pedidos,
          presupuestos y clientes que dependen de ellos. Si algún pedido tiene productos de las dos tiendas, vas a decidir
          dónde queda.
        </div>

        <label className="fl">Mover productos de</label>
        <select value={origen} onChange={(e) => cambiarOrigen(e.target.value)} disabled={moviendo}>
          {tiendas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
        <div style={{ fontSize: '12px', color: 'var(--text3)', margin: '4px 0 10px' }}>
          Destino: <b style={{ color: 'var(--text)' }}>{destino.nombre}</b>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '6px' }}>
          <input type="text" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por nombre o categoría..." style={{ flex: 1, minWidth: '200px' }} />
          <button className="btn btn-sm" onClick={alternarVisibles} disabled={!visibles.length || moviendo}>
            {todosVisibles ? 'Quitar la selección' : 'Elegir todos los que se ven'}
          </button>
        </div>
        <div style={{ maxHeight: '240px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)', marginBottom: '12px' }}>
          {!visibles.length ? (
            <div className="empty" style={{ padding: '16px' }}>{delOrigen.length ? 'Ningún producto coincide.' : `"${nombreDe(origen)}" no tiene productos en la biblioteca.`}</div>
          ) : visibles.map((p) => (
            <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '7px 12px', borderBottom: '1px solid var(--border)', fontSize: '13px', cursor: 'pointer' }}>
              <input type="checkbox" checked={elegidos.has(p.id)} onChange={() => alternar(p.id)} disabled={moviendo} />
              <span style={{ flex: 1 }}>{p.nombre}{p.cat ? <span style={{ color: 'var(--text3)' }}> · {p.cat}</span> : null}</span>
              {stockTotal(p.stock) > 0 && <span style={{ fontSize: '11px', color: 'var(--text3)' }}>stock {stockTotal(p.stock)}</span>}
              {p.pub && <span style={{ fontSize: '11px', color: 'var(--accent)' }}>publicado</span>}
            </label>
          ))}
        </div>

        {(hayQueMover || mixtos > 0) && (
          <div style={{ ...tarjeta, background: 'var(--bg3)' }}>
            <div style={{ fontWeight: 600, marginBottom: '4px' }}>Qué se va a mover a "{destino.nombre}"</div>
            <div>{plan.productos.length} producto{plan.productos.length === 1 ? '' : 's'}, con su stock y su copia del catálogo web.</div>
            <div>{plan.pedidos.aMover.length} pedido{plan.pedidos.aMover.length === 1 ? '' : 's'} y {plan.presupuestos.aMover.length} presupuesto{plan.presupuestos.aMover.length === 1 ? '' : 's'}: los que llevan sólo productos de "{destino.nombre}" (los elegidos o los que ya pasaste antes){mixtos ? ', más los que decidas abajo' : ''}.</div>
            {plan.pedidos.aMover.length + plan.presupuestos.aMover.length > 0 && (
              <details style={{ margin: '4px 0' }}>
                <summary style={{ cursor: 'pointer' }}>Ver cuáles</summary>
                <div style={{ maxHeight: '160px', overflowY: 'auto', color: 'var(--text2)', marginTop: '4px' }}>
                  {plan.pedidos.aMover.map((m) => <div key={m.id}>Pedido {numeroPedido(m.id)} · {m.cliente || 'Sin nombre'}: {m.mueven.join(', ')}</div>)}
                  {plan.presupuestos.aMover.map((m) => <div key={m.id}>Presupuesto N° {m.doc.numero ?? m.id} · {m.cliente || 'Sin nombre'}: {m.mueven.join(', ')}</div>)}
                </div>
              </details>
            )}
            <div>
              {plan.clientes.aMover.length} cliente{plan.clientes.aMover.length === 1 ? '' : 's'} se mueven con sus pedidos
              {plan.clientes.aCopiar.length > 0 && <>; {plan.clientes.aCopiar.length} se copian (les quedan pedidos o presupuestos en {nombreDe(origen)}, así que figuran en las dos tiendas)</>}
              {plan.clientes.yaEnDestino.length > 0 && <>; {plan.clientes.yaEnDestino.length} ya existen en {destino.nombre} y no se duplican</>}.
            </div>
          </div>
        )}

        {mixtos > 0 && (
          <>
            <div style={{ fontWeight: 600, fontSize: '13px', margin: '10px 0 6px', color: plan.pendientes ? 'var(--warn)' : 'var(--text)' }}>
              Con productos de las dos tiendas: elegí dónde queda cada uno{plan.pendientes ? ` (${plan.pendientes} sin decidir)` : ''}
            </div>
            {plan.pedidos.mixtos.map((m) => bloqueMixto('pedidos', `Pedido ${numeroPedido(m.id)}`, m))}
            {plan.presupuestos.mixtos.map((m) => bloqueMixto('presupuestos', `Presupuesto N° ${m.doc.numero ?? m.id}`, m))}
          </>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' }}>
          <button className="btn" onClick={onClose} disabled={moviendo}>Cancelar</button>
          <button className="btn btn-primary" onClick={mover} disabled={!puedeMover}>
            {moviendo ? 'Moviendo...' : 'Mover'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
