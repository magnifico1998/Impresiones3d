import React, { useState, useEffect, useRef } from 'react';
import { confirmar } from '../Dialogos';
import { usePedidos, useBiblioteca, useConfig, useUi, useClientes } from '../../context/contextos';
import { fechaLocalHoy } from '../../utils/fechaCompletado';
import { piezaDesdeBiblioteca } from '../../utils/piezaPedido';
import { useCapaModal } from '../CapaModal';
import CampoMoneda from '../CampoMoneda';
import { descontarStock, repartirConStock, stockTotal, textoStock } from '../../utils/stock';
import { estadoSegunAvance } from '../../utils/usoStock';
import { confirmarPedidoNuevoDeCliente } from '../../utils/unirPedidos';
import { tiendaDe } from '../../utils/tiendas';
import { combinacionElegida } from '../../utils/combinacionesColor';
import OpcionesCombinaciones from '../OpcionesCombinaciones';

import CampoNumero from '../CampoNumero';
export default function ModalArmarPedido({ isOpen, onClose, selectedProdIds, fixedOrderId, onClearSelection, onViewOrder, onAgregadoAPedido }) {
  const capaModal = useCapaModal({ onClose, activo: isOpen });
  const { pedidos, addPedido, updatePedido } = usePedidos();
  const { bibliotecaTodos: biblioteca, updateProducto } = useBiblioteca();
  const { cfg, getNewId, fmt } = useConfig();
  const { showToast, setActivePage } = useUi();
  const { clientesTodos, addCliente } = useClientes();

  const [armarPedidoItems, setArmarPedidoItems] = useState([]);
  const [destino, setDestino] = useState('nuevo');
  const [cliente, setCliente] = useState('');
  const [desc, setDesc] = useState('');
  const [fechaPedido, setFechaPedido] = useState('');
  const [fechaEntrega, setFechaEntrega] = useState('');
  const [envio, setEnvio] = useState('');
  const [montoFinal, setMontoFinal] = useState('');
  const [montoFinalTocado, setMontoFinalTocado] = useState(false);

  const activePedidos = pedidos.filter(p => p.estado !== 'cancelado' && p.estado !== 'completado');

  // El formulario se arma UNA sola vez, cuando el modal pasa de cerrado a
  // abierto — nunca mientras sigue abierto. `selectedProdIds` cambia de
  // referencia cada vez que se quita un producto de la lista (la ✕ de cada
  // card avisa al padre con onClearSelection), y si este efecto corriera de
  // nuevo en ese momento pisaría los colores/versiones, cantidades y
  // precios ya ajustados en los productos restantes, más el cliente,
  // descripción y fechas tipeados. Por eso se detecta la transición con un
  // ref en vez de reaccionar a cada cambio del Set. (App.jsx cierra el
  // modal cuando la selección queda vacía, así la próxima apertura vuelve
  // a pasar por acá con isOpen false -> true.)
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const recienAbierto = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!recienAbierto) return;

    if (selectedProdIds && selectedProdIds.size > 0) {
      const items = Array.from(selectedProdIds).map(id => {
        const prod = biblioteca.find(p => p.id === id);
        if (!prod) return null;
        const cantidad = prod.cantidad || 1;
        return {
          prodId: id,
          nombre: prod.nombre,
          cantidad,
          precioEstimado: prod.precioSugUnitario || prod.costoUnitario || 0,
          versiones: [{ id: Date.now() + Math.random(), cantidad, color: '', colorSecundario: '', comentario: '' }]
        };
      }).filter(Boolean);

      setArmarPedidoItems(items);
      setDestino(fixedOrderId ? fixedOrderId.toString() : 'nuevo');
      setCliente('');
      setDesc('');
      setFechaPedido(fechaLocalHoy());
      setFechaEntrega('');
      setEnvio('');
      setMontoFinalTocado(false);
    }
    // A propósito sin `biblioteca` ni `selectedProdIds` como disparadores
    // reales (el guard de arriba ignora todo salvo la apertura del modal),
    // por el mismo motivo del comentario de arriba.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedProdIds, fixedOrderId]);

  // Recalculate estimated total when items change
  const totalEstimado = armarPedidoItems.reduce((s, it) => s + (it.cantidad * it.precioEstimado), 0);

  // Set montoFinal automatically unless it has been manually customized by user
  useEffect(() => {
    if (!montoFinalTocado) {
      setMontoFinal(Math.round(totalEstimado).toString());
    }
  }, [totalEstimado, montoFinalTocado]);

  if (!isOpen || !selectedProdIds || selectedProdIds.size === 0) return null;


  const badgeText = (e) =>
    ({
      pendiente: 'Pendiente',
      progreso: 'En progreso',
      listo: 'Listo p/ entregar',
      completado: 'Completado',
      cancelado: 'Cancelado'
    }[e] || e);

  // Change quantity
  const handleQtyChange = (idx, value) => {
    const qty = Math.max(1, parseInt(value) || 1);
    setArmarPedidoItems(prev => prev.map((item, i) => {
      if (i === idx) {
        // Si hay una sola versión, actualizamos su cantidad conservando color/comentario.
        // Si ya hay varias versiones con colores asignados, no las pisamos: el chequeo
        // de "versiones incompletas" en handleConfirm avisará si dejan de sumar el total.
        let versiones = item.versiones || [];
        if (versiones.length <= 1) {
          versiones = [{ ...(versiones[0] || { id: Date.now() + Math.random(), color: '', colorSecundario: '', comentario: '' }), cantidad: qty }];
        }
        return { ...item, cantidad: qty, versiones };
      }
      return item;
    }));
  };

  // Change unit price estimation
  const handlePriceChange = (idx, value) => {
    const val = parseFloat(value) || 0;
    setArmarPedidoItems(prev => prev.map((item, i) => i === idx ? { ...item, precioEstimado: val } : item));
  };

  // Delete item from order compiler list
  const handleRemoveItem = (idx, prodId) => {
    setArmarPedidoItems(prev => prev.filter((_, i) => i !== idx));
    if (onClearSelection) {
      // Toggle off in selected parent IDs
      const nextSet = new Set(selectedProdIds);
      nextSet.delete(prodId);
      onClearSelection(nextSet);
    }
  };

  // Version actions inside the compiler modal
  const handleAddVersion = (idx) => {
    setArmarPedidoItems(prev => prev.map((item, i) => {
      if (i === idx) {
        const sumAsignado = item.versiones.reduce((s, v) => s + v.cantidad, 0);
        const left = item.cantidad - sumAsignado;
        if (left <= 0) return item;
        return {
          ...item,
          versiones: [...item.versiones, { id: Date.now() + Math.random(), cantidad: left, color: '', colorSecundario: '', comentario: '' }]
        };
      }
      return item;
    }));
  };

  const handleRemoveVersion = (idx, verId) => {
    setArmarPedidoItems(prev => prev.map((item, i) => {
      if (i === idx) {
        return {
          ...item,
          versiones: item.versiones.filter(v => v.id !== verId)
        };
      }
      return item;
    }));
  };

  const handleVersionFieldChange = (idx, verId, field, value) => {
    setArmarPedidoItems(prev => prev.map((item, i) => {
      if (i === idx) {
        const versiones = item.versiones.map(v => {
          if (v.id === verId) {
            // El min=1 del input no impide tipear 0 o borrar el campo: se
            // clampa acá para que ninguna versión quede en 0 unidades.
            const val = field === 'cantidad' ? Math.max(1, parseInt(value) || 1) : value;
            // Una combinación predefinida carga los dos colores a la vez.
            const combo = field === 'color' ? combinacionElegida(value, cfg.combinacionesColores) : null;
            if (combo) return { ...v, ...combo };
            return { ...v, [field]: val };
          }
          return v;
        });
        return { ...item, versiones };
      }
      return item;
    }));
  };

  // Lo que hay en stock del producto para las versiones (colores) de este ítem, si se eligió tomarlo.
  const repartoDeStock = (it) => (it.usarStock ? repartirConStock(biblioteca.find(p => p.id === it.prodId)?.stock, it.versiones || []) : null);

  const construirPiezaDesdeBibParaPedido = (it) => {
    const prod = biblioteca.find(p => p.id === it.prodId) || {};
    const pieza = piezaDesdeBiblioteca(prod, {
      id: getNewId(),
      nombre: it.nombre,
      cantidad: it.cantidad,
      precioUnitario: it.precioEstimado,
      versiones: it.versiones || []
    }, cfg);
    const reparto = repartoDeStock(it);
    if (!reparto) return pieza;
    // Lo que sale de stock ya está hecho (y sus insumos ya se descontaron al fabricarlo): ver utils/usoStock.js.
    const versiones = pieza.versiones.map((v, i) => ({ ...v, deStock: reparto[i].deStock, realizados: reparto[i].deStock }));
    const elaborados = versiones.reduce((s, v) => s + v.realizados, 0);
    return { ...pieza, versiones, elaborados, completada: elaborados >= pieza.cantidad };
  };

  // Marca/desmarca "tomar del stock" de un ítem.
  const handleUsarStock = (idx, usar) => setArmarPedidoItems(prev => prev.map((item, i) => (i === idx ? { ...item, usarStock: usar } : item)));

  const handleConfirm = async () => {
    if (!armarPedidoItems.length) {
      showToast('No hay productos para agregar.', 'error');
      return;
    }

    // Sin el filtro por cantidad > 1 que había antes: un producto de 1
    // unidad con versiones que suman 0 o 2 está igual de desbalanceado.
    const incompletas = armarPedidoItems.filter(it =>
      it.versiones.reduce((s, v) => s + v.cantidad, 0) !== it.cantidad
    );
    
    if (incompletas.length) {
      if (!(await confirmar('Hay productos con versiones sin asignar completamente (color/comentario).', { titulo: '¿Crear el pedido igual?', textoConfirmar: 'Crear igual' }))) {
        return;
      }
    }

    const finalPriceVal = parseFloat(montoFinal) || 0;
    const shippingVal = parseFloat(envio) || 0;
    const nuevasPiezas = armarPedidoItems.map(construirPiezaDesdeBibParaPedido);
    // Stock que hay que bajar de los productos una vez guardado el pedido.
    const descuentosStock = armarPedidoItems
      .map((it) => ({ prodId: it.prodId, nombre: it.nombre, reparto: repartoDeStock(it) }))
      .filter((d) => d.reparto && d.reparto.some((v) => v.deStock > 0));
    const bajarStock = async () => {
      for (const d of descuentosStock) {
        try {
          await updateProducto(d.prodId, (p) => ({ ...p, stock: descontarStock(p.stock, d.reparto) }));
        } catch {
          showToast(`El pedido se armó, pero no se pudo bajar el stock de ${d.nombre}. Ajustalo en Productos en stock.`, 'error', 9000);
        }
      }
    };

    let pedidoDestinoId = null;

    if (destino === 'nuevo') {
      // El pedido nuevo es de la tienda de los productos que se arman (si vinieran de las dos, la del primero).
      const tiendaPedido = tiendaDe(biblioteca.find(p => p.id === armarPedidoItems[0]?.prodId));
      const clienteTrim = cliente.trim();
      const cName = clienteTrim || 'Sin nombre';
      const orderDesc = desc.trim();
      // Si el cliente ya tiene un pedido abierto se avisa (se puede elegir sumarlo a ese en "Pedido destino", o unirlos después).
      if (clienteTrim && !(await confirmarPedidoNuevoDeCliente({ pedidos, cliente: cName, confirmar, fmt }))) return;
      const newIdVal = getNewId();

      const nuevo = {
        id: newIdVal,
        cliente: cName,
        desc: orderDesc,
        // Con unidades tomadas del stock el pedido ya trae avance (todo de stock = listo p/ entregar).
        estado: estadoSegunAvance(nuevasPiezas),
        fechaPedido: fechaPedido || fechaLocalHoy(),
        fechaEntrega: fechaEntrega || '',
        notaGeneral: '',
        piezas: nuevasPiezas,
        precioVenta: finalPriceVal,
        envio: shippingVal,
        insumos: [],
        tiendaId: tiendaPedido,
        creado: new Date().toLocaleDateString('es-AR'),
        creadoTs: Date.now()
      };

      // Si no se guardó (límite del plan, ya avisado, o error de la nube)
      // no se sigue: nada de cliente nuevo ni de "pedido armado".
      if (!(await addPedido(nuevo))) return;
      pedidoDestinoId = newIdVal;
      await bajarStock();

      // Mismo criterio que ModalPedido.jsx / ModalAgregarPieza.jsx: si el
      // cliente no existe todavía, se da de alta automáticamente (datos de
      // contacto vacíos, para completar después desde Clientes).
      const existeCliente = clienteTrim && clientesTodos.some(c => tiendaDe(c) === tiendaPedido && c.nombre.trim().toLowerCase() === clienteTrim.toLowerCase());
      if (clienteTrim && !existeCliente) {
        addCliente({
          id: getNewId(),
          tiendaId: tiendaPedido,
          nombre: clienteTrim,
          calle: '',
          altura: '',
          loc: '',
          cp: '',
          tel: '',
          email: '',
          fechaAlta: new Date().toLocaleDateString('es-AR'),
          fechaAltaTs: Date.now()
        });
        showToast('Cliente nuevo creado automáticamente. Completá sus datos en la sección Clientes.', 'info');
      }
    } else {
      const targetId = parseInt(destino, 10);
      // Se recuerda cómo estaba el pedido: si después, al verlo, se cierra sin guardar, se deshace.
      const antes = pedidos.find(p => p.id === targetId);
      if (antes) onAgregadoAPedido?.({ pedidoId: targetId, antes });
      updatePedido(targetId, (p) => ({
        ...p,
        piezas: [...p.piezas, ...nuevasPiezas],
        precioVenta: (p.precioVenta || 0) + finalPriceVal,
        envio: (parseFloat(p.envio) || 0) + shippingVal
      }));
      pedidoDestinoId = targetId;
      await bajarStock();
    }

    if (onClearSelection) {
      onClearSelection(new Set());
    }

    showToast('✓ Pedido armado con éxito.');
    onClose();

    // Navigate to Pedidos page and open detail
    setActivePage('pedidos');
    if (onViewOrder && pedidoDestinoId !== null) {
      setTimeout(() => {
        onViewOrder(pedidoDestinoId);
      }, 150);
    }
  };

  const fixedOrder = fixedOrderId ? pedidos.find(p => p.id === fixedOrderId) : null;

  return (
    <div className="modal-overlay open" {...capaModal}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">Armar pedido desde biblioteca</div>
        <div className="modal-sub">Revisá cantidades y precios estimados antes de crear el pedido.</div>

        <label className="fl">Pedido destino</label>
        {fixedOrder ? (
          <>
            <select disabled value={destino}>
              <option value={fixedOrderId}>{fixedOrder.cliente} — {fixedOrder.desc || 'Sin descripción'}</option>
            </select>
            <div style={{ fontSize: '11px', color: 'var(--accent)', fontFamily: 'var(--mono)', marginTop: '4px' }}>
              📦 Agregando productos al pedido de "{fixedOrder.cliente}" — {fixedOrder.desc || 'sin descripción'}
            </div>
          </>
        ) : (
          <select value={destino} onChange={(e) => setDestino(e.target.value)}>
            <option value="nuevo">+ Crear pedido nuevo</option>
            {activePedidos.map(p => (
              <option key={p.id} value={p.id}>
                {p.cliente} — {p.desc || 'Sin descripción'} [{badgeText(p.estado)}]
              </option>
            ))}
          </select>
        )}

        {destino === 'nuevo' && (
          <div style={{ marginTop: '4px' }}>
            <label className="fl">Cliente</label>
            <input 
              type="text" 
              value={cliente} 
              onChange={(e) => setCliente(e.target.value)} 
              placeholder="Nombre del cliente" 
            />
            
            <label className="fl">Descripción del proyecto</label>
            <input 
              type="text" 
              value={desc} 
              onChange={(e) => setDesc(e.target.value)} 
              placeholder="Ej: Pedido de figuras" 
            />
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label className="fl">Fecha del pedido</label>
                <input 
                  type="date" 
                  value={fechaPedido} 
                  onChange={(e) => setFechaPedido(e.target.value)} 
                />
              </div>
              <div>
                <label className="fl">Fecha max. entrega</label>
                <input 
                  type="date" 
                  value={fechaEntrega} 
                  onChange={(e) => setFechaEntrega(e.target.value)} 
                />
              </div>
            </div>
          </div>
        )}

        <div className="sep"></div>

        <div style={{ fontSize: '10px', fontFamily: 'var(--mono)', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '10px' }}>
          Productos seleccionados
        </div>

        <div style={{ maxHeight: '300px', overflowY: 'auto', paddingRight: '4px' }}>
          {!armarPedidoItems.length ? (
            <div className="empty">No hay productos seleccionados.</div>
          ) : (
            armarPedidoItems.map((it, idx) => {
              const subtotal = it.cantidad * it.precioEstimado;
              const asignado = it.versiones.reduce((s, v) => s + v.cantidad, 0);
              const restante = it.cantidad - asignado;
              const tieneVersiones = true;

              return (
                <div key={idx} className="card" style={{ marginBottom: '10px', padding: '14px 16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '8px' }}>
                    <div style={{ fontWeight: 600, fontSize: '13px' }}>{it.nombre}</div>
                    <button className="btn btn-ghost btn-sm" onClick={() => handleRemoveItem(idx, it.prodId)}>✕</button>
                  </div>
                  
                  <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr', gap: '8px', alignItems: 'end' }}>
                    <div>
                      <label className="fl" style={{ marginTop: 0 }}>Cant.</label>
                      <CampoNumero 
                        min="1" 
                        value={it.cantidad} 
                        onChange={(e) => handleQtyChange(idx, e.target.value)} 
                      />
                    </div>
                    <div>
                      <label className="fl" style={{ marginTop: 0 }}>Precio est. /u ($)</label>
                      <CampoMoneda sinSimbolo 
                        type="number" 
                        min="0" 
                        value={it.precioEstimado} 
                        onChange={(e) => handlePriceChange(idx, e.target.value)} 
                      />
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <label className="fl" style={{ marginTop: 0 }}>Subtotal</label>
                      <div style={{ fontFamily: 'var(--mono)', fontWeight: 600, padding: '8px 0' }}>{fmt(subtotal)}</div>
                    </div>
                  </div>

                  {/* Productos terminados en stock: se pueden tomar para este pedido, por color. */}
                  {(() => {
                    const prod = biblioteca.find(p => p.id === it.prodId);
                    if (!prod || !stockTotal(prod.stock)) return null;
                    const tomables = repartirConStock(prod.stock, it.versiones || []).reduce((s, v) => s + v.deStock, 0);
                    return (
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12px', margin: '8px 0 2px', cursor: 'pointer' }}>
                        <input type="checkbox" checked={!!it.usarStock} disabled={!tomables && !it.usarStock} onChange={(e) => handleUsarStock(idx, e.target.checked)} style={{ marginTop: '2px' }} />
                        <span>
                          📦 Tomar del stock: <b>{tomables}</b> de {it.cantidad} u. según los colores elegidos
                          <span style={{ color: 'var(--text3)' }}> · en stock: {textoStock(prod.stock)}</span>
                          {!tomables && <span style={{ color: 'var(--warn)' }}> · elegí un color que tenga stock</span>}
                        </span>
                      </label>
                    );
                  })()}

                  {/* Version breakdown inside compile card */}
                  {tieneVersiones && (
                    <div style={{ background: 'rgba(255,255,255,.03)', border: '1px dashed var(--border2)', borderRadius: '8px', padding: '10px', marginTop: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontSize: '11px', fontFamily: 'var(--mono)', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.5px' }}>
                          Versiones
                        </span>
                        <span style={{ fontSize: '11px', fontFamily: 'var(--mono)', color: restante === 0 ? 'var(--accent)' : 'var(--warn)' }}>
                          {restante === 0 ? '✓ Completo' : `Faltan asignar ${restante}`}
                        </span>
                      </div>
                      
                      {it.versiones.map(v => (
                        <div key={v.id} className="version-row" style={{ gridTemplateColumns: '56px 1fr 1fr 1fr 24px' }}>
                          <CampoNumero
                            min="1"
                            max={it.cantidad}
                            value={v.cantidad}
                            onChange={(e) => handleVersionFieldChange(idx, v.id, 'cantidad', e.target.value)}
                          />
                          <select
                            value={v.color || ''}
                            onChange={(e) => handleVersionFieldChange(idx, v.id, 'color', e.target.value)}
                          >
                            <option value="">Sin color</option>
                            {(cfg.colores || []).map((col, ci) => (
                              <option key={ci} value={col.nombre}>{col.nombre}</option>
                            ))}
                            <OpcionesCombinaciones combinaciones={cfg.combinacionesColores} />
                          </select>
                          <select
                            value={v.colorSecundario || ''}
                            onChange={(e) => handleVersionFieldChange(idx, v.id, 'colorSecundario', e.target.value)}
                          >
                            <option value="">Sin combinar</option>
                            {(cfg.colores || []).map((col, ci) => (
                              <option key={ci} value={col.nombre}>{col.nombre}</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Comentario..."
                            value={v.comentario || ''}
                            onChange={(e) => handleVersionFieldChange(idx, v.id, 'comentario', e.target.value)}
                          />
                          <button className="btn btn-danger btn-sm" style={{ padding: '2px 5px' }} onClick={() => handleRemoveVersion(idx, v.id)}>✕</button>
                        </div>
                      ))}

                      {restante > 0 && (
                        <button className="btn btn-sm" style={{ width: '100%' }} onClick={() => handleAddVersion(idx)}>
                          + Agregar versión (faltan {restante})
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="sep"></div>

        {/* Compile Totals summary */}
        <div className="total-section">
          <div className="cost-line strong">
            <span>Presupuesto estimado</span>
            <span>{fmt(totalEstimado)}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '12px' }}>
            <div>
              <label className="fl" style={{ marginTop: 0 }}>Monto final ($)</label>
              <CampoMoneda sinSimbolo 
                type="number" 
                value={montoFinal} 
                placeholder="0" 
                onChange={(e) => {
                  setMontoFinal(e.target.value);
                  setMontoFinalTocado(true);
                }} 
              />
            </div>
            <div>
              <label className="fl" style={{ marginTop: 0 }}>
                Envío ($) <span style={{ color: 'var(--text3)', textTransform: 'none' }}>opcional</span>
              </label>
              <CampoMoneda sinSimbolo 
                type="number" 
                value={envio} 
                placeholder="0" 
                onChange={(e) => setEnvio(e.target.value)} 
              />
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleConfirm}>Crear pedido</button>
        </div>
      </div>
    </div>
  );
}
