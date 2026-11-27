import React, { useState, useEffect } from 'react';
import { useClientes, usePedidos, useConfig, useUi } from '../../context/contextos';
import { CONDICIONES_IVA } from '../../utils/facturacion';
import { useCapaModal } from '../CapaModal';
import { SelectorTienda } from '../SelectorTienda';
import { tiendaDe, tiendaParaAlta } from '../../utils/tiendas';

export default function ModalCliente({ isOpen, onClose, editId }) {
  const capaModal = useCapaModal({ onClose, activo: isOpen });
  const { clientesTodos: clientes, addCliente, updateCliente } = useClientes();
  const { updatePedidosBulk } = usePedidos();
  const { getNewId, cfg, tiendaVista } = useConfig();
  // Tienda del cliente: la de la pestaña activa al crearlo; al editar no se cambia.
  const [tiendaSel, setTiendaSel] = useState(tiendaParaAlta(tiendaVista));
  const { showToast } = useUi();
  const nombreMetodo = (m) => (typeof m === 'string' ? m : m?.nombre) || '';
  const metodos = (cfg.metodosEnvio || []).map(nombreMetodo).filter(Boolean);

  const [form, setForm] = useState({
    nombre: '',
    tel: '',
    email: '',
    sinNotificaciones: false,
    documento: '',
    condicionIva: '5',
    prov: '',
    loc: '',
    cp: '',
    calle: '',
    altura: '',
    piso: '',
    depto: '',
    metodoEnvio: '',
    notas: ''
  });

  useEffect(() => {
    if (isOpen) {
      if (editId !== null) {
        const c = clientes.find(x => x.id === editId);
        if (c) {
          setTiendaSel(tiendaDe(c));
          setForm({
            nombre: c.nombre || '',
            tel: c.tel || '',
            email: c.email || '',
            sinNotificaciones: !!c.sinNotificaciones,
            documento: c.documento || '',
            condicionIva: c.condicionIva || '5',
            prov: c.prov || '',
            loc: c.loc || '',
            cp: c.cp || '',
            calle: c.calle || '',
            altura: c.altura || '',
            piso: c.piso || '',
            depto: c.depto || '',
            metodoEnvio: c.metodoEnvio || '',
            notas: c.notas || ''
          });
        }
      } else {
        setTiendaSel(tiendaParaAlta(tiendaVista));
        setForm({
          nombre: '',
          tel: '',
          email: '',
          sinNotificaciones: false,
          documento: '',
          condicionIva: '5',
          prov: '',
          loc: '',
          cp: '',
          calle: '',
          altura: '',
          piso: '',
          depto: '',
          metodoEnvio: '',
          notas: ''
        });
      }
    }
    // A propósito sin `clientes` en las dependencias: sólo debe reinicializar
    // el formulario al abrir el modal o cambiar qué cliente se edita, no en
    // cada cambio de `clientes` por sincronización en tiempo real — si no, se
    // pisaría lo que el usuario ya esté escribiendo a mitad de edición.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editId]);

  const handleChange = (e) => {
    const { id, value } = e.target;
    setForm(prev => ({ ...prev, [id]: value }));
  };

  const handleSave = () => {
    const nombreTrimmed = form.nombre.trim();
    if (!nombreTrimmed) {
      showToast('El nombre es obligatorio', 'error');
      return;
    }

    const d = {
      nombre: nombreTrimmed,
      tel: form.tel,
      email: form.email,
      sinNotificaciones: !!form.sinNotificaciones,
      documento: form.documento,
      condicionIva: form.condicionIva,
      prov: form.prov,
      loc: form.loc,
      cp: form.cp,
      calle: form.calle,
      altura: form.altura,
      piso: form.piso,
      depto: form.depto,
      metodoEnvio: form.metodoEnvio,
      notas: form.notas
    };

    if (editId !== null) {
      // Edit mode
      const targetCliente = clientes.find(x => x.id === editId);
      if (!targetCliente) return;

      const oldName = targetCliente.nombre;
      
      // Update client list
      updateCliente(editId, d);

      // Update client name in all their orders if name changed
      if (oldName !== nombreTrimmed) {
        updatePedidosBulk(
          // Sólo los pedidos de la misma tienda: los clientes son de cada tienda.
          (p) => tiendaDe(p) === tiendaDe(targetCliente) && p.cliente.trim().toLowerCase() === oldName.trim().toLowerCase(),
          (p) => ({ ...p, cliente: nombreTrimmed })
        );
      }
      showToast('Cliente actualizado con éxito');
    } else {
      // Create mode
      const newClient = {
        id: getNewId(),
        ...d,
        tiendaId: tiendaSel,
        fechaAlta: new Date().toLocaleDateString('es-AR'),
        fechaAltaTs: Date.now()
      };
      addCliente(newClient);
      showToast('Cliente guardado con éxito');
    }

    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay open" {...capaModal}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">
          {editId !== null ? 'Editar cliente' : 'Nuevo cliente'}
        </div>
        <SelectorTienda value={tiendaSel} onChange={setTiendaSel} disabled={editId !== null} />
        <div className="grid2">
          <div>
            <label className="fl">Nombre completo</label>
            <input type="text" id="nombre" value={form.nombre} onChange={handleChange} />
          </div>
          <div>
            <label className="fl">Teléfono</label>
            <input type="text" id="tel" value={form.tel} onChange={handleChange} />
          </div>
          <div>
            <label className="fl">Email</label>
            <input type="text" id="email" value={form.email} onChange={handleChange} />
            {/* Vale para todos los avisos al cliente (hoy: "pedido listo"), salvo las facturas de ARCA. */}
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', marginTop: '6px' }}>
              <input type="checkbox" checked={!!form.sinNotificaciones} onChange={(e) => setForm(prev => ({ ...prev, sinNotificaciones: e.target.checked }))} />
              No enviarle notificaciones por mail
            </label>
          </div>
          <div>
            <label className="fl">N° de documento</label>
            <input type="text" id="documento" value={form.documento} onChange={handleChange} />
          </div>
          <div>
            {/* Para facturarle: con CUIT (11 dígitos) se informa esta condición; con DNI o sin documento, siempre consumidor final. */}
            <label className="fl">Condición frente al IVA</label>
            <select id="condicionIva" value={form.condicionIva} onChange={handleChange}>
              {CONDICIONES_IVA.map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}
            </select>
          </div>
          <div>
            <label className="fl">Provincia</label>
            <input type="text" id="prov" value={form.prov} onChange={handleChange} />
          </div>
          <div>
            <label className="fl">Localidad</label>
            <input type="text" id="loc" value={form.loc} onChange={handleChange} />
          </div>
          <div>
            <label className="fl">Código Postal</label>
            <input type="text" id="cp" value={form.cp} onChange={handleChange} />
          </div>
          <div>
            <label className="fl">Calle</label>
            <input type="text" id="calle" value={form.calle} onChange={handleChange} />
          </div>
          <div>
            <label className="fl">Altura</label>
            <input type="text" id="altura" value={form.altura} onChange={handleChange} />
          </div>
          <div>
            <label className="fl">Piso</label>
            <input type="text" id="piso" value={form.piso} onChange={handleChange} />
          </div>
          <div>
            <label className="fl">Depto</label>
            <input type="text" id="depto" value={form.depto} onChange={handleChange} />
          </div>
          <div>
            {/* Solo informativo: se ve en la ficha del cliente (ModalClienteDetalle). */}
            <label className="fl">Método de envío favorito</label>
            <select id="metodoEnvio" value={form.metodoEnvio} onChange={handleChange}>
              <option value="">— Sin favorito —</option>
              {metodos.map((m) => <option key={m} value={m}>{m}</option>)}
              {form.metodoEnvio && !metodos.includes(form.metodoEnvio) && (
                <option value={form.metodoEnvio}>{form.metodoEnvio} (ya no está en Configuración)</option>
              )}
            </select>
          </div>
        </div>
        <div>
          <label className="fl">Notas (ej: entre calles, portón rojo, etc.)</label>
          <textarea id="notas" rows={3} value={form.notas} onChange={handleChange} style={{ width: '100%', resize: 'vertical' }} />
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleSave}>Guardar cliente</button>
        </div>
      </div>
    </div>
  );
}
