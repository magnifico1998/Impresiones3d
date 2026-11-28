import React, { useState, useMemo } from 'react';
import { usePresupuestos, usePedidos, useBiblioteca, useConfig, useClientes, useUi, useCuenta } from '../context/contextos';
import { confirmar } from './Dialogos';
import { fechaLocalHoy } from '../utils/fechaCompletado';
import { generarPdfPresupuesto } from '../utils/presupuestoPDF';
import { piezaDesdeBiblioteca, piezaDesdeCalculadora, piezaLibre } from '../utils/piezaPedido';
import { ESTADOS_PRESUPUESTO, ESTADOS_ABIERTOS } from '../utils/estadosPresupuesto';
import { borrarImagenDeFirebase } from '../utils/imageCompress';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../firebase';
import { resumenDeProductos } from '../utils/resumenPresupuesto';
import { PestanasTienda } from './SelectorTienda';
import BarraMoverTienda from './BarraMoverTienda';
import { tiendaDe } from '../utils/tiendas';

// Presupuestos guardados (users/{uid}/presupuestos), separados de los
// pedidos: un presupuesto todavía no es una venta. Ciclo:
//   creado -> enviado (aguardando respuesta) -> aprobado | rechazado
// Aprobar crea el pedido (con las mismas reglas y límites del plan que
// cualquier otro, ver addPedido en AppContext.jsx) y lo deja vinculado en
// pedidoId. Un presupuesto aprobado ya no se edita ni se borra: su pedido
// es la fuente de verdad desde ahí.
const ABIERTOS = ESTADOS_ABIERTOS;

const fechaVisible = (yyyyMmDd) => (yyyyMmDd ? yyyyMmDd.split('-').reverse().join('/') : '');

// Fuera del componente a propósito: react-hooks/purity marca cualquier
// Date.now() dentro de él, aunque sólo corra al hacer clic (no en el render).
const ahoraMs = () => Date.now();

export default function PresupuestosPage({ onOpenNuevo, onOpenEditar, onVerPedido }) {
  const { presupuestos, updatePresupuesto, removePresupuesto } = usePresupuestos();
  const { addPedido, pedidosTodos: pedidos } = usePedidos();
  const { bibliotecaTodos: biblioteca } = useBiblioteca();
  const { cfg, getNewId, empresaDe, fmt, hayVariasTiendas } = useConfig();
  // Presupuestos tildados para pasarlos a otra tienda (sólo con dos tiendas).
  const [elegidos, setElegidos] = useState(() => new Set());
  const alternarElegido = (id) => setElegidos((prev) => {
    const sig = new Set(prev);
    if (sig.has(id)) sig.delete(id); else sig.add(id);
    return sig;
  });
  const { clientesTodos: clientes, addCliente } = useClientes();
  const { showToast } = useUi();
  const { cuentaId } = useCuenta();

  const [filtroEstado, setFiltroEstado] = useState('abiertos');
  const [busqueda, setBusqueda] = useState('');
  const [aprobandoId, setAprobandoId] = useState(null);

  const stats = useMemo(() => ({
    total: presupuestos.length,
    aguardando: presupuestos.filter(p => p.estado === 'enviado').length,
    aprobados: presupuestos.filter(p => p.estado === 'aprobado').length,
    montoAprobado: presupuestos.filter(p => p.estado === 'aprobado').reduce((s, p) => s + (p.total || 0), 0)
  }), [presupuestos]);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return presupuestos
      .filter(p => filtroEstado === 'todos'
        || (filtroEstado === 'abiertos' ? ABIERTOS.includes(p.estado) : p.estado === filtroEstado))
      .filter(p => !q || (p.cliente || '').toLowerCase().includes(q) || String(p.numero).includes(q))
      .sort((a, b) => (b.numero || 0) - (a.numero || 0));
  }, [presupuestos, filtroEstado, busqueda]);

  const cambiarEstado = async (p, estado) => {
    const ok = await updatePresupuesto(p.id, (actual) => ({ ...actual, estado, [`${estado}Ts`]: ahoraMs() }));
    if (ok) showToast(`Presupuesto N° ${p.numero}: ${ESTADOS_PRESUPUESTO[estado].texto.toLowerCase()}.`);
  };

  const construirPieza = (it) => {
    const base = { id: getNewId(), nombre: it.nombre, cantidad: it.cantidad, precioUnitario: it.precioUnitario };
    const prod = it.prodId != null ? biblioteca.find(b => b.id === it.prodId) : null;
    if (prod) return piezaDesdeBiblioteca(prod, base, cfg);
    if (it.calc) return piezaDesdeCalculadora(it.calc, base);
    return piezaLibre(base);
  };

  const aprobar = async (p) => {
    const ok = await confirmar(
      `Se va a crear un pedido para ${p.cliente} por ${fmt(p.total || 0)} con los productos del presupuesto. El presupuesto queda aprobado y ya no se puede editar.`,
      { titulo: `¿Aprobar el presupuesto N° ${p.numero}?`, textoConfirmar: 'Aprobar y crear pedido' }
    );
    if (!ok) return;

    setAprobandoId(p.id);
    const pedidoId = getNewId();
    const clienteTrim = (p.cliente || '').trim();
    const creado = await addPedido({
      id: pedidoId,
      cliente: clienteTrim || 'Sin nombre',
      desc: `Presupuesto N° ${p.numero}`,
      estado: 'pendiente',
      fechaPedido: fechaLocalHoy(),
      fechaEntrega: '',
      notaGeneral: p.notas || '',
      piezas: (p.items || []).map(construirPieza),
      precioVenta: p.total || 0,
      envio: 0,
      insumos: [],
      presupuestoId: p.id,
      // El pedido nace en la tienda del presupuesto.
      tiendaId: tiendaDe(p),
      creado: new Date().toLocaleDateString('es-AR'),
      creadoTs: ahoraMs()
    });
    if (!creado) {
      setAprobandoId(null);
      return; // addPedido ya mostró el motivo (límite del plan, modo lectura, red)
    }

    await updatePresupuesto(p.id, (actual) => ({ ...actual, estado: 'aprobado', aprobadoTs: ahoraMs(), pedidoId }));
    setAprobandoId(null);

    // Mismo criterio que ModalArmarPedido.jsx: si el cliente no existe, se da
    // de alta con los datos de contacto del presupuesto.
    const existeCliente = clienteTrim && clientes.some(c => tiendaDe(c) === tiendaDe(p) && c.nombre.trim().toLowerCase() === clienteTrim.toLowerCase());
    if (clienteTrim && !existeCliente) {
      addCliente({
        id: getNewId(),
        nombre: clienteTrim,
        calle: '',
        altura: '',
        loc: '',
        cp: '',
        tel: p.telefono || '',
        email: p.email || '',
        tiendaId: tiendaDe(p),
        fechaAlta: new Date().toLocaleDateString('es-AR'),
        fechaAltaTs: ahoraMs()
      });
    }

    showToast(`✓ Presupuesto N° ${p.numero} aprobado: se creó el pedido.`);
    onVerPedido(pedidoId);
  };

  const eliminar = async (p) => {
    if (!(await confirmar(`Se borra el presupuesto N° ${p.numero} de ${p.cliente}. No se puede deshacer.`, { titulo: '¿Eliminar el presupuesto?', textoConfirmar: 'Eliminar', peligro: true }))) return;
    await removePresupuesto(p.id);
    // Las imágenes adjuntas no quedan huérfanas en Storage, pero sólo se borran si el presupuesto
    // de verdad se eliminó (removePresupuesto avisa del error pero no lo devuelve).
    try {
      const sigue = await getDocFromServer(doc(db, 'users', cuentaId, 'presupuestos', String(p.id)));
      if (!sigue.exists()) for (const a of p.adjuntos || []) borrarImagenDeFirebase(a.url);
    } catch { /* sin conexión: las imágenes quedan, no se pierde nada */ }
  };

  const bajarPdf = (p) => generarPdfPresupuesto({
    empresa: empresaDe(tiendaDe(p)), fmt,
    numero: p.numero,
    fecha: fechaVisible(p.fecha),
    cliente: p.cliente, telefono: p.telefono, email: p.email, notas: p.notas,
    items: p.items || [],
    adjuntos: p.adjuntos || [], adjuntosPorHoja: p.adjuntosPorHoja
  }).then(() => showToast('PDF generado correctamente'));

  const existePedido = (id) => pedidos.some(pd => pd.id === id);

  return (
    <div className="page active">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span>Presupuestos</span>
            <span style={{ fontSize: '11px', fontWeight: 600, padding: '3px 10px', borderRadius: '20px', background: 'var(--accentDim)', color: 'var(--accent)', fontFamily: 'var(--mono)' }}>
              Cotizaciones
            </span>
          </div>
          <div className="page-sub" style={{ marginBottom: 0, marginTop: '4px' }}>
            Seguí cada presupuesto hasta que lo aprueben: al aprobarlo se crea el pedido.
          </div>
        </div>
        <button className="btn btn-primary" onClick={onOpenNuevo} style={{ boxShadow: '0 2px 8px var(--accentDim)' }}>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M10 4v12M4 10h12" />
          </svg>
          Nuevo presupuesto
        </button>
      </div>

      <PestanasTienda />

      <div className="grid4" style={{ marginBottom: '20px' }}>
        <div className="metric-card-modern">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Total
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--bg3)', color: 'var(--text2)' }}>
              📄
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {stats.total}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Cotizaciones creadas
          </div>
        </div>

        <div className="metric-card-modern warn-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              En Espera
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--warnDim)', color: 'var(--warn)' }}>
              ⏳
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--warn)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {stats.aguardando}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Aguardando respuesta
          </div>
        </div>

        <div className="metric-card-modern accent-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Aprobados
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--accentDim)', color: 'var(--accent)' }}>
              🎉
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--accent)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {stats.aprobados}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Convertidos a pedidos
          </div>
        </div>

        <div className="metric-card-modern accent-top">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Monto Aprobado
            </span>
            <div className="metric-icon-wrap" style={{ background: 'var(--accentDim)', color: 'var(--accent)' }}>
              💵
            </div>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--accent)', fontFamily: 'var(--display)', marginTop: '2px' }}>
            {fmt(stats.montoAprobado)}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginTop: '4px' }}>
            Total cerrado
          </div>
        </div>
      </div>

      <div className="filter-bar-modern">
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', width: '100%' }}>
          <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} style={{ width: 'auto', borderRadius: '999px', padding: '7px 14px' }} aria-label="Filtrar por estado">
            <option value="abiertos">Abiertos (creados y aguardando respuesta)</option>
            <option value="todos">Todos</option>
            {Object.entries(ESTADOS_PRESUPUESTO).map(([id, e]) => <option key={id} value={id}>{e.texto}</option>)}
          </select>
          <div className="bib-search" style={{ flex: '1 1 200px', minWidth: '180px' }}>
            <svg className="bib-search-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '14px', height: '14px' }}>
              <circle cx="9" cy="9" r="5" />
              <path d="M15 15l-3-3" />
            </svg>
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por cliente o N°..."
              aria-label="Buscar presupuesto"
              className="search-input-modern"
            />
          </div>
        </div>
      </div>


      {/* Sólo cuentan los tildados que se están viendo: al cambiar de pestaña o de filtro no se mueve nada oculto. */}
      <BarraMoverTienda
        presupuestoIds={visibles.filter((p) => elegidos.has(p.id)).map((p) => p.id)}
        onListo={() => setElegidos(new Set())}
      />

      {!visibles.length ? (
        <div className="empty">
          {presupuestos.length
            ? 'No hay presupuestos con este filtro.'
            : 'Todavía no hay presupuestos. Creá uno con "Nuevo presupuesto" o desde la Calculadora o la Biblioteca.'}
        </div>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="data-table tabla-presupuestos">
            <thead>
              <tr>
                {hayVariasTiendas && (
                  <th style={{ width: '32px' }}>
                    <input
                      type="checkbox"
                      checked={visibles.every((p) => elegidos.has(p.id))}
                      onChange={(e) => setElegidos(new Set(e.target.checked ? visibles.map((p) => p.id) : []))}
                      title="Elegir todos los que se ven"
                      aria-label="Elegir todos los presupuestos que se ven"
                    />
                  </th>
                )}
                <th>N°</th>
                <th>Fecha</th>
                <th>Cliente</th>
                <th style={{ textAlign: 'right' }}>Total</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map(p => {
                const est = ESTADOS_PRESUPUESTO[p.estado] || ESTADOS_PRESUPUESTO.creado;
                const abierto = ABIERTOS.includes(p.estado);
                return (
                  <tr key={p.id}>
                    {hayVariasTiendas && (
                      <td>
                        <input type="checkbox" checked={elegidos.has(p.id)} onChange={() => alternarElegido(p.id)}
                          aria-label={`Elegir el presupuesto N° ${p.numero} para mover a otra tienda`} />
                      </td>
                    )}
                    <td style={{ fontFamily: 'var(--mono)' }}>{p.numero}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{fechaVisible(p.fecha)}</td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{p.cliente}</div>
                      <div
                        title={resumenDeProductos(p)}
                        style={{ fontSize: '11px', color: 'var(--text3)', maxWidth: '420px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {resumenDeProductos(p)}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--mono)', fontWeight: 600, whiteSpace: 'nowrap' }}>{fmt(p.total || 0)}</td>
                    <td><span className={`badge ${est.badge}`}>{est.texto}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {abierto && (
                          <button className="btn btn-primary btn-sm" disabled={aprobandoId === p.id} onClick={() => aprobar(p)}>
                            {aprobandoId === p.id ? 'Creando pedido…' : 'Aprobar'}
                          </button>
                        )}
                        {p.estado === 'creado' && (
                          <button className="btn btn-sm" onClick={() => cambiarEstado(p, 'enviado')}>Marcar enviado</button>
                        )}
                        {abierto && <button className="btn btn-sm" onClick={() => onOpenEditar(p)}>Editar</button>}
                        {abierto && <button className="btn btn-sm" onClick={() => cambiarEstado(p, 'rechazado')}>Rechazar</button>}
                        {p.estado === 'rechazado' && (
                          <button className="btn btn-sm" onClick={() => cambiarEstado(p, 'enviado')}>Reabrir</button>
                        )}
                        {p.estado === 'aprobado' && p.pedidoId != null && existePedido(p.pedidoId) && (
                          <button className="btn btn-sm" onClick={() => onVerPedido(p.pedidoId)}>Ver pedido</button>
                        )}
                        <button className="btn btn-sm" onClick={() => bajarPdf(p)}>PDF</button>
                        {p.estado !== 'aprobado' && (
                          <button className="btn btn-danger btn-sm" onClick={() => eliminar(p)}>Eliminar</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
