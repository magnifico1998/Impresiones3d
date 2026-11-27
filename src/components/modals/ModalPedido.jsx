import React, { useState, useEffect, useMemo } from 'react';
import { ESTADOS_PEDIDO } from '../../utils/estadosPedido';
import { usePedidos, useClientes, useConfig, useUi } from '../../context/contextos';
import { calcularFechaCompletado, fechaLocalHoy } from '../../utils/fechaCompletado';
import { useCapaModal } from '../CapaModal';
import { confirmar } from '../Dialogos';
import { confirmarPedidoNuevoDeCliente } from '../../utils/unirPedidos';
import { SelectorTienda } from '../SelectorTienda';
import { tiendaDe, tiendaParaAlta } from '../../utils/tiendas';

export default function ModalPedido({ isOpen, onClose, editId, onSaved, datosIniciales }) {
  const capaModal = useCapaModal({ onClose, activo: isOpen });
  const { pedidos, pedidosTodos, addPedido, updatePedido } = usePedidos();
  const { clientesTodos, addCliente } = useClientes();
  const { getNewId, fmt, tiendaVista } = useConfig();
  const { showToast } = useUi();
  // Mientras se guarda un pedido nuevo: evita el doble clic en "Guardar".
  const [guardando, setGuardando] = useState(false);
  // Tienda del pedido: la de la pestaña activa al crearlo; al editar no se cambia.
  const [tiendaSel, setTiendaSel] = useState(tiendaParaAlta(tiendaVista));
  // Los clientes son de cada tienda: se sugieren y se buscan los de la tienda elegida.
  const clientes = useMemo(() => clientesTodos.filter(c => tiendaDe(c) === tiendaSel), [clientesTodos, tiendaSel]);

  const [form, setForm] = useState({
    cliente: '',
    desc: '',
    estado: 'pendiente',
    fechaPedido: '',
    fechaEntrega: '',
    notaGeneral: ''
  });

  useEffect(() => {
    if (isOpen) {
      if (editId !== null) {
        // datosIniciales llega cuando se entra desde "Editar" en el detalle
        // del pedido: es el borrador que ese modal acaba de persistir, más
        // fresco que `pedidos` (el listener de Firestore puede no haber
        // hecho eco todavía). Sin él, el formulario se armaba con los datos
        // viejos y al guardar los pisaba.
        const p = (datosIniciales && datosIniciales.id === editId)
          ? datosIniciales
          : pedidosTodos.find(x => x.id === editId);
        if (p) {
          setTiendaSel(tiendaDe(p));
          setForm({
            cliente: p.cliente || '',
            desc: p.desc || '',
            estado: p.estado || 'pendiente',
            fechaPedido: p.fechaPedido || p.fecha || '',
            fechaEntrega: p.fechaEntrega || '',
            notaGeneral: p.notaGeneral || ''
          });
        }
      } else {
        setTiendaSel(tiendaParaAlta(tiendaVista));
        setForm({
          cliente: '',
          desc: '',
          estado: 'pendiente',
          fechaPedido: fechaLocalHoy(),
          fechaEntrega: '',
          notaGeneral: ''
        });
      }
    }
    // A propósito sin `pedidos` en las dependencias: ver misma nota que en
    // ModalCliente.jsx — evita pisar el formulario (incluida la nota general,
    // que puede ser un texto largo) a mitad de edición. `datosIniciales` sí
    // está: sólo cambia al abrir/cerrar, nunca a mitad de edición.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editId, datosIniciales]);

  const handleChange = (e) => {
    const { id, value } = e.target;
    setForm(prev => ({ ...prev, [id]: value }));
  };

  const handleSave = async () => {
    if (guardando) return;
    const clienteInput = form.cliente.trim();
    const clienteName = clienteInput || 'Sin nombre';
    const clienteTrim = clienteInput;
    const d = {
      cliente: clienteName,
      desc: form.desc.trim(),
      estado: form.estado,
      fechaPedido: form.fechaPedido,
      fechaEntrega: form.fechaEntrega,
      notaGeneral: form.notaGeneral.trim()
    };

    let savedId;
    const existeCliente = clienteTrim && clientes.some(c => c.nombre.trim().toLowerCase() === clienteTrim.toLowerCase());

    if (editId !== null) {
      updatePedido(editId, (p) => {
        const fechaCompletado = calcularFechaCompletado(p.estado, p.fechaCompletado, form.estado);
        return { ...p, ...d, fechaCompletado };
      });
      savedId = editId;
      showToast('Pedido actualizado con éxito');
    } else {
      const newIdVal = getNewId();
      const nuevo = {
        id: newIdVal,
        piezas: [],
        precioVenta: 0,
        insumos: [],
        ...d,
        tiendaId: tiendaSel,
        creado: new Date().toLocaleDateString('es-AR'),
        creadoTs: Date.now(),
        fechaCompletado: calcularFechaCompletado(null, null, form.estado)
      };
      // Si el cliente ya tiene un pedido abierto se avisa (no se junta nada solo: se puede unir después).
      if (!(await confirmarPedidoNuevoDeCliente({ pedidos: pedidos.filter(p => tiendaDe(p) === tiendaSel), cliente: clienteName, confirmar, fmt }))) return;
      // addPedido devuelve false si no se guardó (límite del plan, que ya
      // avisa con su propio mensaje, o error de la nube). En ese caso el
      // formulario queda abierto con lo cargado y no se da de alta el
      // cliente: nada de "creado con éxito" para un pedido que no existe.
      setGuardando(true);
      const guardado = await addPedido(nuevo);
      setGuardando(false);
      if (!guardado) return;
      savedId = newIdVal;
      showToast('Pedido creado con éxito');
    }

    if (clienteTrim && !existeCliente) {
      const newClient = {
        id: getNewId(),
        nombre: clienteTrim,
        calle: '',
        altura: '',
        loc: '',
        cp: '',
        tel: '',
        email: '',
        fechaAlta: new Date().toLocaleDateString('es-AR'),
        fechaAltaTs: Date.now(),
        tiendaId: tiendaSel
      };
      addCliente(newClient);
      showToast('Cliente nuevo creado automáticamente. Completa sus datos en la sección Clientes.', 'info');
    }

    onClose();

    if (onSaved && savedId !== null) {
      onSaved(savedId);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay open" {...capaModal}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">
          {editId !== null ? 'Editar pedido' : 'Nuevo pedido'}
        </div>
        <div className="modal-sub">
          Completá los datos. Después podés agregarle piezas desde la calculadora.
        </div>

        <SelectorTienda value={tiendaSel} onChange={setTiendaSel} disabled={editId !== null} />

        <label className="fl">Cliente</label>
        <input
          type="text"
          id="cliente"
          value={form.cliente}
          onChange={handleChange}
          placeholder="Nombre del cliente"
          list="lista-nombres-clientes-modal"
        />
        <datalist id="lista-nombres-clientes-modal">
          {clientes.map(c => (
            <option key={c.id} value={c.nombre} />
          ))}
        </datalist>

        <label className="fl">Descripción del proyecto</label>
        <input
          type="text"
          id="desc"
          value={form.desc}
          onChange={handleChange}
          placeholder="Ej: Avión B2 XL completo"
        />

        <label className="fl">Estado</label>
        <select id="estado" value={form.estado} onChange={handleChange}>
          {ESTADOS_PEDIDO.map((e) => (
            <option key={e.id} value={e.id}>{e.icono} {e.nombre}</option>
          ))}
        </select>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div>
            <label className="fl">Fecha del pedido</label>
            <input
              type="date"
              id="fechaPedido"
              value={form.fechaPedido}
              onChange={handleChange}
            />
          </div>
          <div>
            <label className="fl">Fecha max. entrega</label>
            <input
              type="date"
              id="fechaEntrega"
              value={form.fechaEntrega}
              onChange={handleChange}
            />
          </div>
        </div>

        <label className="fl">Nota general del pedido</label>
        <textarea
          id="notaGeneral"
          value={form.notaGeneral}
          onChange={handleChange}
          placeholder="Ej: Envío por correo, abonó seña 50%, pagar con transferencia..."
          style={{
            width: '100%',
            background: 'var(--bg3)',
            border: '1px solid var(--border2)',
            borderRadius: 'var(--radius)',
            color: 'var(--text)',
            fontFamily: 'var(--sans)',
            fontSize: '13px',
            padding: '8px 10px',
            outline: 'none',
            resize: 'vertical',
            minHeight: '70px',
            transition: 'border-color .15s',
            lineHeight: '1.5'
          }}
        />

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={guardando} onClick={handleSave}>{guardando ? 'Guardando…' : 'Guardar pedido'}</button>
        </div>
      </div>
    </div>
  );
}
