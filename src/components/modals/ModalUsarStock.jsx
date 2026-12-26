import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useUi } from '../../context/contextos';
import { useCapaModal } from '../CapaModal';
import { alcanzaElStock, opcionesDeToma } from '../../utils/usoStock';
import { textoStock } from '../../utils/stock';
import CampoNumero from '../CampoNumero';

// Usar productos en stock para una pieza de un pedido: por cada versión (color) se elige cuántas unidades se toman.
// Esas unidades salen del stock del producto y quedan hechas en el pedido; como ya se fabricaron, no vuelven a
// descontar insumos (utils/usoStock.js). Por defecto propone tomar todo lo que haya del color de cada versión.
//   onConfirmar(tomas): tomas = [{ versionId, color, colorSecundario, unidades }]
export default function ModalUsarStock({ pieza, producto, onConfirmar, onClose }) {
  const { showToast } = useUi();
  const capaModal = useCapaModal({ onClose, activo: true });
  const opciones = useMemo(() => opcionesDeToma(producto.stock, pieza), [producto.stock, pieza]);
  const [unidades, setUnidades] = useState(() => Object.fromEntries(opciones.map((o) => [o.version.id, o.propuesta])));

  const limite = (o) => Math.min(o.pendiente, o.disponible);
  const cambiar = (o, valor) => setUnidades((prev) => ({ ...prev, [o.version.id]: Math.max(0, Math.min(limite(o), parseInt(valor, 10) || 0)) }));
  const tomas = opciones
    .map((o) => ({ versionId: o.version.id, color: o.version.color, colorSecundario: o.version.colorSecundario, unidades: unidades[o.version.id] || 0 }))
    .filter((t) => t.unidades > 0);
  const total = tomas.reduce((s, t) => s + t.unidades, 0);

  const confirmar = () => {
    // Dos versiones del mismo color comparten el mismo stock: entre las dos no pueden pasarse de lo que hay.
    if (!alcanzaElStock(producto.stock, tomas)) {
      showToast('No alcanza el stock para tomar tantas unidades de ese color.', 'error');
      return;
    }
    onConfirmar(tomas);
  };

  const nombreVersion = (v) => [v.color, v.colorSecundario].filter(Boolean).join(' + ') || 'Sin color';

  return createPortal(
    <div className="modal-overlay open centrado" {...capaModal} style={{ zIndex: 130 }}>
      <div className="modal" style={{ maxWidth: '600px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">Usar stock · {pieza.nombre}</div>
        <div className="modal-sub" style={{ fontSize: '12px', color: 'var(--text3)' }}>
          Stock de este producto: {textoStock(producto.stock) || 'sin stock'}. Las unidades que tomes salen del stock y quedan
          hechas en el pedido, sin descontar insumos otra vez (ya se descontaron al fabricarlas).
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table" style={{ fontSize: '12px' }}>
            <thead>
              <tr>
                <th>Versión</th>
                <th style={{ textAlign: 'right' }}>Faltan hacer</th>
                <th style={{ textAlign: 'right' }}>En stock</th>
                <th style={{ width: '90px' }}>Tomar</th>
              </tr>
            </thead>
            <tbody>
              {opciones.map((o) => (
                <tr key={o.version.id}>
                  <td>{o.version.cantidad} u. · {nombreVersion(o.version)}</td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--mono)' }}>{o.pendiente}</td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--mono)', color: o.disponible ? 'var(--text)' : 'var(--text3)' }}>{o.disponible}</td>
                  <td>
                    {limite(o) > 0
                      ? <CampoNumero min="0" max={limite(o)} value={unidades[o.version.id] ?? 0} onChange={(e) => cambiar(o, e.target.value)} />
                      : <span style={{ fontSize: '11px', color: 'var(--text3)' }}>{o.pendiente === 0 ? 'ya está hecha' : 'sin stock de este color'}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={!total} onClick={confirmar}>
            {total ? `Tomar ${total} del stock` : 'Elegí cuántas tomar'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
