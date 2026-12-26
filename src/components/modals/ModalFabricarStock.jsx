import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useConfig, useBiblioteca, useUi } from '../../context/contextos';
import { useCapaModal } from '../CapaModal';
import { normalizarStock, stockTotal } from '../../utils/stock';
import { colorPermitido, combinacionPermitida } from '../../utils/coloresProducto';
import { piezaDesdeBiblioteca } from '../../utils/piezaPedido';
import ModalConsumoPedido from './ModalConsumoPedido';
import CampoNumero from '../CampoNumero';

// Fabricar para stock: se elige cuántas unidades de cada color se hicieron (o se van a hacer) y, con el inventario
// prendido, se descuentan los insumos con el mismo paso que al completar un pedido (ModalConsumoPedido, con gramos
// estimados del producto). Recién al confirmar el descuento se suman las unidades al stock del producto; si el
// inventario no está prendido, se suman directo. Los productos sin impresión no pasan por acá (se cargan con
// "Editar stock"). Ver docs/reglas-de-negocio.md, "Fabricar para stock".
export default function ModalFabricarStock({ producto, onClose }) {
  const { cfg } = useConfig();
  const { updateProducto } = useBiblioteca();
  const { showToast } = useUi();
  const [descontando, setDescontando] = useState(false);
  const capaModal = useCapaModal({ onClose, activo: !!producto && !descontando });
  const [lineas, setLineas] = useState([{ color: '', colorSecundario: '', cantidad: 1 }]);
  const [guardando, setGuardando] = useState(false);
  if (!producto) return null;

  const colores = (cfg.colores || []).map((c) => c.nombre).filter(Boolean);
  const secundarios = (cfg.colores || []).filter((c) => c.secundario).map((c) => c.nombre);
  const combinaciones = cfg.combinacionesColores || [];
  const modo = producto.modoColorSecundario || (producto.permiteColorSecundario ? 'libre' : '');
  const hayColores = colores.length > 0 || combinaciones.length > 0;
  const inventario = !!cfg.inventarioHabilitado;

  const cambiar = (i, campo, valor) => setLineas((prev) => prev.map((l, j) => (j === i ? { ...l, [campo]: valor } : l)));
  const cambiarCombinacion = (i, idx) => {
    const c = combinaciones[Number(idx)];
    setLineas((prev) => prev.map((l, j) => (j === i ? { ...l, color: c?.color || '', colorSecundario: c?.colorSecundario || '' } : l)));
  };

  const validas = lineas.filter((l) => (Number(l.cantidad) || 0) > 0);
  const total = validas.reduce((s, l) => s + (Number(l.cantidad) || 0), 0);

  // Misma regla que cargar stock a mano: con colores en la cuenta, cada línea lleva el suyo.
  const revisar = () => {
    if (!validas.length) {
      showToast('Cargá cuántas unidades fabricaste.', 'error');
      return false;
    }
    if (hayColores && validas.some((l) => !String(l.color || '').trim())) {
      showToast('Elegí el color de cada línea: en el catálogo todos los productos llevan color.', 'error');
      return false;
    }
    return true;
  };

  // Suma lo fabricado al stock del producto (con lo que ya tenía).
  const sumarAlStock = async () => {
    try {
      await updateProducto(producto.id, (p) => ({
        ...p,
        stock: normalizarStock([...normalizarStock(p.stock), ...validas.map((l) => ({ ...l, cantidad: Number(l.cantidad) || 0 }))])
      }));
      showToast(`✓ Se sumaron ${total} unidad${total === 1 ? '' : 'es'} al stock de ${producto.nombre}.`);
      onClose();
      return true;
    } catch {
      // updateProducto ya avisó del error de guardado.
      showToast(inventario ? 'Los insumos ya se descontaron, pero no se pudo sumar al stock: cargalo con "Editar stock".' : 'No se pudo sumar al stock.', 'error', 9000);
      onClose();
      return false;
    }
  };

  const continuar = async () => {
    if (!revisar()) return;
    if (inventario) {
      setDescontando(true);
      return;
    }
    setGuardando(true);
    await sumarAlStock();
    setGuardando(false);
  };

  // La pieza que se fabrica, para estimar el consumo: el producto con la cantidad y los colores elegidos.
  const piezaAFabricar = () => ({
    id: 'stock',
    cliente: '',
    insumos: [],
    piezas: [piezaDesdeBiblioteca(producto, {
      id: 1, nombre: producto.nombre, cantidad: total, precioUnitario: 0,
      versiones: validas.map((l) => ({ cantidad: Number(l.cantidad) || 0, color: l.color, colorSecundario: l.colorSecundario, comentario: '' }))
    }, cfg)]
  });

  if (descontando) {
    return (
      <ModalConsumoPedido
        pedido={piezaAFabricar()}
        onClose={() => setDescontando(false)}
        produccion={{ nota: `Fabricación para stock · ${total} u. de ${producto.nombre}`, productoId: producto.id, onListo: sumarAlStock }}
      />
    );
  }

  return createPortal(
    <div className="modal-overlay open centrado" {...capaModal}>
      <div className="modal" style={{ maxWidth: '560px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">Fabricar para stock · {producto.nombre}</div>
        <div className="modal-sub" style={{ fontSize: '12px', color: 'var(--text3)' }}>
          Cuántas unidades de cada color fabricaste. Se suman al stock (hoy hay {stockTotal(producto.stock)}) y, con el inventario prendido,
          en el paso siguiente elegís de qué rollos e insumos se descuentan.
        </div>
        {!inventario && (
          <div style={{ fontSize: '12px', color: 'var(--warn)', margin: '4px 0 8px' }}>
            El inventario no está prendido (Configuración → Aplicación → "Llevar inventario"): las unidades se suman al stock sin descontar insumos.
          </div>
        )}
        {lineas.map((l, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: modo === 'libre' ? '1fr 1fr 80px auto' : '1fr 80px auto', gap: '6px', marginBottom: '6px', alignItems: 'center' }}>
            {modo === 'combinaciones' ? (
              <select
                value={String(combinaciones.findIndex((c) => c.color === l.color && c.colorSecundario === l.colorSecundario))}
                onChange={(e) => cambiarCombinacion(i, e.target.value)}
              >
                <option value="-1">Elegí una combinación…</option>
                {combinaciones.map((c, ci) => (combinacionPermitida(producto, c.color, c.colorSecundario) || (c.color === l.color && c.colorSecundario === l.colorSecundario)) && <option key={ci} value={ci}>{c.color} + {c.colorSecundario}</option>)}
              </select>
            ) : (
              <select value={l.color} onChange={(e) => cambiar(i, 'color', e.target.value)}>
                <option value="">Elegí un color…</option>
                {colores.map((c) => (colorPermitido(producto, c) || c === l.color) && <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            {modo === 'libre' && (
              <select value={l.colorSecundario || ''} onChange={(e) => cambiar(i, 'colorSecundario', e.target.value)}>
                <option value="">Sin combinar</option>
                {secundarios.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <CampoNumero min="0" value={l.cantidad} onChange={(e) => cambiar(i, 'cantidad', Math.max(0, parseInt(e.target.value, 10) || 0))} />
            <button className="btn btn-danger btn-sm" disabled={lineas.length === 1} onClick={() => setLineas((prev) => prev.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <button className="btn btn-sm" style={{ width: '100%' }} onClick={() => setLineas((prev) => [...prev, { color: '', colorSecundario: '', cantidad: 1 }])}>
          + Otro color
        </button>
        <div style={{ fontSize: '12px', color: 'var(--text2)', marginTop: '10px' }}>Total a fabricar: <b>{total}</b> unidad{total === 1 ? '' : 'es'}</div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={guardando || !total} onClick={continuar}>
            {guardando ? 'Guardando…' : inventario ? 'Siguiente: descontar insumos' : 'Sumar al stock'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
