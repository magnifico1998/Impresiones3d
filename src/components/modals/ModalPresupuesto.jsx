import React, { useState, useEffect, useRef } from 'react';
import { useBiblioteca, useClientes, useConfig, useUi, useCuenta, usePresupuestos } from '../../context/contextos';
import { fechaLocalHoy } from '../../utils/fechaCompletado';
import { generarPdfPresupuesto } from '../../utils/presupuestoPDF';
import { ESTADOS_PRESUPUESTO, ESTADOS_ABIERTOS } from '../../utils/estadosPresupuesto';
import { datosConsumoPieza } from '../../utils/piezaPedido';
import { useCapaModal } from '../CapaModal';
import CampoMoneda from '../CampoMoneda';
import AdjuntosPresupuesto from '../AdjuntosPresupuesto';
import { MAX_ADJUNTOS, adjuntoParaGuardar, porHojaDe } from '../../utils/adjuntosPresupuesto';
import { borrarImagenDeFirebase, subirImagenAFirebase } from '../../utils/imageCompress';

import CampoNumero from '../CampoNumero';
import TarjetaColapsable from '../TarjetaColapsable';
import SeccionesPersonalizables from '../SeccionesPersonalizables';
import { SelectorTienda } from '../SelectorTienda';
import { tiendaDe, tiendaParaAlta } from '../../utils/tiendas';
// Presupuesto para un potencial cliente. Se puede generar sólo el PDF (como
// siempre, sin guardar nada) o guardarlo en la sección Presupuestos, desde
// donde se sigue su estado y, si lo aprueban, se convierte en pedido (ver
// PresupuestosPage.jsx). No toca `clientes` ni `pedidos` hasta aprobarse.
//
// Cada línea guarda de dónde salió (prodId de Biblioteca, o una copia del
// cálculo de la Calculadora en `calc`) para que el pedido que se crea al
// aprobar conserve costos y datos de impresión (ver utils/piezaPedido.js).
// Las líneas libres no tienen costos.
//
// `presupuestoEditar`: un presupuesto ya guardado para editar (sólo en
// estado creado/enviado; PresupuestosPage no ofrece editar los cerrados).
//
// Destino: cuando el modal llega con productos (desde la Calculadora o la
// Biblioteca) se puede elegir entre un presupuesto nuevo o uno existente
// todavía abierto -- mismo concepto que "Pedido destino" en
// ModalAgregarPieza.jsx. Elegir uno existente carga sus datos y le suma los
// productos que se traían; guardar actualiza ese presupuesto.

// Copia del resultado de la Calculadora con sólo lo que hace falta para
// armar la pieza del pedido. Firestore rechaza valores undefined, por eso
// cada campo cae a un valor definido.
const copiaCalculo = (pz) => ({
  nombreArchivo: pz.nombreArchivo ?? null,
  gcodeArchivos: pz.gcodeArchivos ?? null,
  costeFil: pz.costeFil ?? 0,
  filDetalle: pz.filDetalle ?? [],
  costeElec: pz.costeElec ?? 0,
  costeMant: pz.costeMant ?? 0,
  costeMO: pz.costeMO ?? 0,
  horas: pz.horas ?? 0,
  impresoraNombre: pz.impresoraNombre ?? null,
  total: pz.total ?? 0,
  // Gramos y materiales: al aprobar, la pieza del pedido los necesita para
  // descontar el inventario.
  ...datosConsumoPieza(pz)
});

const nuevoIdLinea = () => Date.now() + Math.random();

export default function ModalPresupuesto({ isOpen, onClose, selectedProdIds, presupuestoActual, presupuestoEditar }) {
  const capaModal = useCapaModal({ onClose, activo: isOpen });
  const { bibliotecaTodos } = useBiblioteca();
  const { clientesTodos } = useClientes();
  const { empresaDe, fmt, getNewId, tiendaVista } = useConfig();
  const { showToast } = useUi();
  const { cuentaId } = useCuenta();
  const { presupuestosTodos, addPresupuesto, updatePresupuesto, siguienteNumeroPresupuesto } = usePresupuestos();
  // Tienda del presupuesto nuevo: la de la pestaña activa (o la de los productos con que se abrió).
  const [tiendaSel, setTiendaSel] = useState(tiendaParaAlta(tiendaVista));

  // 'nuevo' o el id (como string) de un presupuesto abierto existente.
  const [destinoId, setDestinoId] = useState('nuevo');
  // Productos con los que se abrió el modal (Calculadora/Biblioteca), para
  // volver a armar la lista al cambiar de destino.
  const [itemsOrigen, setItemsOrigen] = useState([]);

  const [items, setItems] = useState([]);
  const [nombreCliente, setNombreCliente] = useState('');
  const [telefono, setTelefono] = useState('');
  const [email, setEmail] = useState('');
  const [notas, setNotas] = useState('');
  const [guardando, setGuardando] = useState(false);
  // Imágenes adjuntas (anexo del PDF) y cuántas entran por hoja.
  const [adjuntos, setAdjuntos] = useState([]);
  const [adjuntosPorHoja, setAdjuntosPorHoja] = useState(1);
  // Selector de productos de la Biblioteca dentro del modal (a diferencia
  // del pedido, que manda a la Biblioteca a seleccionar: acá se perdería lo
  // ya cargado en el formulario).
  const [selectorBibAbierto, setSelectorBibAbierto] = useState(false);
  const [busquedaBib, setBusquedaBib] = useState('');

  // Mismo criterio que ModalArmarPedido.jsx: el formulario se arma UNA
  // sola vez en la transición cerrado -> abierto, nunca mientras sigue
  // abierto (si no, cualquier cambio de referencia en selectedProdIds
  // pisaría precios/cantidades ya editados a mano).
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const recienAbierto = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!recienAbierto) return;

    setSelectorBibAbierto(false);
    setBusquedaBib('');
    setDestinoId('nuevo');
    setItemsOrigen([]);
    setTiendaSel(tiendaParaAlta(tiendaVista));

    if (presupuestoEditar) {
      setTiendaSel(tiendaDe(presupuestoEditar));
      setItems((presupuestoEditar.items || []).map(it => ({ ...it, id: it.id ?? nuevoIdLinea() })));
      setNombreCliente(presupuestoEditar.cliente || '');
      setTelefono(presupuestoEditar.telefono || '');
      setEmail(presupuestoEditar.email || '');
      setNotas(presupuestoEditar.notas || '');
      setAdjuntos((presupuestoEditar.adjuntos || []).map((a) => ({ ...a })));
      setAdjuntosPorHoja(porHojaDe(presupuestoEditar.adjuntosPorHoja));
      return;
    }

    let itemsIniciales = [];
    if (selectedProdIds && selectedProdIds.size > 0) {
      itemsIniciales = Array.from(selectedProdIds).map(id => {
        const prod = bibliotecaTodos.find(p => p.id === id);
        if (!prod) return null;
        setTiendaSel(tiendaDe(prod));
        return {
          id: nuevoIdLinea(),
          nombre: prod.nombre,
          cantidad: prod.cantidad || 1,
          precioUnitario: prod.precioSugUnitario || prod.costoUnitario || 0,
          prodId: prod.id
        };
      }).filter(Boolean);
    } else if (presupuestoActual) {
      itemsIniciales = [{
        id: nuevoIdLinea(),
        nombre: presupuestoActual.nombreArchivo || 'Producto',
        cantidad: presupuestoActual.cantidad || 1,
        precioUnitario: presupuestoActual.precio || 0,
        calc: copiaCalculo(presupuestoActual)
      }];
    }

    setItems(itemsIniciales);
    setItemsOrigen(itemsIniciales);
    setNombreCliente('');
    setTelefono('');
    setEmail('');
    setNotas('');
    setAdjuntos([]);
    setAdjuntosPorHoja(1);
    // A propósito sin `biblioteca`/`selectedProdIds`/`presupuestoActual`
    // como disparadores reales -- mismo motivo que ModalArmarPedido.jsx.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  // Un presupuesto nuevo puede sumarse a uno abierto, pero sólo de la misma tienda.
  const presupuestos = presupuestosTodos.filter(p => tiendaDe(p) === tiendaSel);
  const presupuestosAbiertos = presupuestos
    .filter(p => ESTADOS_ABIERTOS.includes(p.estado))
    .sort((a, b) => (b.numero || 0) - (a.numero || 0));
  const destinoExistente = destinoId !== 'nuevo' ? presupuestos.find(p => String(p.id) === destinoId) : null;
  // Presupuesto guardado sobre el que se trabaja: el que se abrió para
  // editar, o el existente elegido como destino. null = presupuesto nuevo.
  const objetivo = presupuestoEditar || destinoExistente;
  const editando = !!objetivo;
  const mostrarDestino = !presupuestoEditar && itemsOrigen.length > 0;
  // Tienda a la que pertenece lo que se está armando: la del presupuesto si ya existe, o la elegida.
  const tiendaDoc = objetivo ? tiendaDe(objetivo) : tiendaSel;
  const biblioteca = bibliotecaTodos.filter(p => tiendaDe(p) === tiendaDoc);
  const clientes = clientesTodos.filter(c => tiendaDe(c) === tiendaDoc);

  const handleCambiarDestino = (valor) => {
    setDestinoId(valor);
    const existente = valor !== 'nuevo' ? presupuestos.find(p => String(p.id) === valor) : null;
    if (!existente) {
      setItems(itemsOrigen);
      setNombreCliente('');
      setTelefono('');
      setEmail('');
      setNotas('');
      setAdjuntos((prev) => prev.filter((a) => a.dataUrl)); // quedan las que todavía no se guardaron
      setAdjuntosPorHoja(1);
      return;
    }
    setItems([
      ...(existente.items || []).map(it => ({ ...it, id: it.id ?? nuevoIdLinea() })),
      ...itemsOrigen.map(it => ({ ...it, id: nuevoIdLinea() }))
    ]);
    setNombreCliente(existente.cliente || '');
    setTelefono(existente.telefono || '');
    setEmail(existente.email || '');
    setNotas(existente.notas || '');
    setAdjuntos((prev) => [...(existente.adjuntos || []).map((a) => ({ ...a })), ...prev.filter((a) => a.dataUrl)].slice(0, MAX_ADJUNTOS));
    setAdjuntosPorHoja(porHojaDe(existente.adjuntosPorHoja));
  };

  const handleItemChange = (id, campo, valor) => {
    setItems(prev => prev.map(it => it.id === id
      ? { ...it, [campo]: campo === 'nombre' ? valor : Math.max(0, parseFloat(valor) || 0) }
      : it));
  };

  const handleRemoveItem = (id) => {
    setItems(prev => prev.filter(it => it.id !== id));
  };

  const handleAddItemLibre = () => {
    setItems(prev => [...prev, { id: nuevoIdLinea(), nombre: '', cantidad: 1, precioUnitario: 0 }]);
  };

  // Mismo precio y cantidad iniciales que al armar un presupuesto
  // seleccionando productos en la Biblioteca (ver useEffect de arriba).
  // Si el producto ya está en la lista, suma una unidad en vez de duplicarlo.
  const handleAddDesdeBiblioteca = (prod) => {
    setItems(prev => {
      const existente = prev.find(it => it.prodId === prod.id);
      if (existente) {
        return prev.map(it => it === existente ? { ...it, cantidad: it.cantidad + 1 } : it);
      }
      return [...prev, {
        id: nuevoIdLinea(),
        nombre: prod.nombre,
        cantidad: prod.cantidad || 1,
        precioUnitario: prod.precioSugUnitario || prod.costoUnitario || 0,
        prodId: prod.id
      }];
    });
    showToast(`"${prod.nombre}" agregado al presupuesto.`, 'success', 1500);
  };

  const qBib = busquedaBib.trim().toLowerCase();
  const productosBib = biblioteca
    .filter(p => !qBib || (p.nombre || '').toLowerCase().includes(qBib) || (p.cat || '').toLowerCase().includes(qBib))
    .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));

  const total = items.reduce((s, it) => s + it.cantidad * it.precioUnitario, 0);

  const validar = () => {
    if (!nombreCliente.trim()) {
      showToast('Ingresá el nombre del interesado.', 'error');
      return false;
    }
    if (!items.length || !items.some(it => it.cantidad > 0)) {
      showToast('Agregá al menos un producto con cantidad mayor a 0.', 'error');
      return false;
    }
    return true;
  };

  // Líneas tal como se guardan: sin claves undefined (Firestore las rechaza)
  // y sin las de cantidad 0.
  const itemsParaGuardar = () => items
    .filter(it => it.cantidad > 0)
    .map(it => {
      const linea = { id: it.id, nombre: it.nombre.trim() || 'Producto', cantidad: it.cantidad, precioUnitario: it.precioUnitario };
      if (it.prodId != null) linea.prodId = it.prodId;
      if (it.calc) linea.calc = it.calc;
      return linea;
    });

  const bajarPdf = (numero, fecha, lineas, adjuntosPdf = adjuntos) => generarPdfPresupuesto({
    empresa: empresaDe(tiendaDoc), fmt, numero, fecha,
    cliente: nombreCliente.trim(), telefono: telefono.trim(), email: email.trim(), notas: notas.trim(),
    items: lineas, adjuntos: adjuntosPdf, adjuntosPorHoja
  }).then(() => showToast('PDF generado correctamente'));

  const handleSoloPdf = () => {
    if (!validar()) return;
    bajarPdf(null, new Date().toLocaleDateString('es-AR'), itemsParaGuardar());
    onClose();
  };

  const handleGuardar = async (conPdf) => {
    if (!validar()) return;
    setGuardando(true);
    const lineas = itemsParaGuardar();

    // Las imágenes nuevas se suben a Storage recién al guardar (con "Sólo PDF" no se sube nada).
    let adjuntosGuardados;
    const subidas = [];
    try {
      adjuntosGuardados = [];
      for (const a of adjuntos) {
        if (a.dataUrl) {
          const url = await subirImagenAFirebase(a.dataUrl, { userId: cuentaId, fileName: `presupuesto-${a.id}.jpg`, folder: 'presupuestos' });
          subidas.push(url);
          adjuntosGuardados.push(adjuntoParaGuardar({ ...a, url }));
        } else {
          adjuntosGuardados.push(adjuntoParaGuardar(a));
        }
      }
    } catch (err) {
      subidas.forEach((u) => borrarImagenDeFirebase(u));
      setGuardando(false);
      showToast(err.message || 'No se pudieron subir las imágenes.', 'error');
      return;
    }
    const datos = {
      adjuntos: adjuntosGuardados,
      adjuntosPorHoja,
      cliente: nombreCliente.trim(),
      telefono: telefono.trim(),
      email: email.trim(),
      notas: notas.trim(),
      items: lineas,
      total: lineas.reduce((s, it) => s + it.cantidad * it.precioUnitario, 0)
    };

    let ok, numero, fecha;
    if (editando) {
      // Pudo aprobarse o rechazarse en otra pestaña mientras el modal
      // estaba abierto: un presupuesto cerrado ya no recibe cambios.
      if (!ESTADOS_ABIERTOS.includes(objetivo.estado)) {
        setGuardando(false);
        showToast(`El presupuesto N° ${objetivo.numero} ya está ${ESTADOS_PRESUPUESTO[objetivo.estado]?.texto.toLowerCase() || 'cerrado'} y no se puede modificar.`, 'error');
        return;
      }
      numero = objetivo.numero;
      fecha = objetivo.fecha;
      ok = await updatePresupuesto(objetivo.id, (p) => ({ ...p, ...datos, actualizadoTs: Date.now() }));
    } else {
      numero = siguienteNumeroPresupuesto();
      fecha = fechaLocalHoy();
      ok = await addPresupuesto({
        id: getNewId(),
        numero,
        fecha,
        creadoTs: Date.now(),
        estado: 'creado',
        pedidoId: null,
        tiendaId: tiendaSel,
        ...datos
      });
    }
    setGuardando(false);
    if (!ok) {
      // No se guardó: las imágenes que recién se subieron no quedan huérfanas (al reintentar se vuelven a subir).
      subidas.forEach((u) => borrarImagenDeFirebase(u));
      return;
    }

    showToast(editando ? `✓ Presupuesto N° ${numero} actualizado.` : `✓ Presupuesto N° ${numero} guardado en Presupuestos.`);
    // Imágenes que se quitaron de un presupuesto ya guardado: se borran de Storage.
    if (editando) (objetivo.adjuntos || []).filter((a) => !adjuntosGuardados.some((g) => g.url === a.url)).forEach((a) => borrarImagenDeFirebase(a.url));
    if (conPdf) bajarPdf(numero, fecha.split('-').reverse().join('/'), lineas, adjuntosGuardados);
    onClose();
  };

  const tileResumen = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 };
  const rotuloResumen = { fontSize: '10px', fontFamily: 'var(--mono)', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.5px' };

  return (
    <div className="modal-overlay open" {...capaModal}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">
          {presupuestoEditar ? `Presupuesto N° ${presupuestoEditar.numero}` : destinoExistente ? `Agregar al presupuesto N° ${destinoExistente.numero}` : 'Nuevo presupuesto'}
        </div>
        <div className="modal-sub">
          {presupuestoEditar
            ? 'Editá los datos del presupuesto guardado.'
            : destinoExistente
              ? 'Los productos nuevos se sumaron al final de la lista. Revisá y guardá.'
              : 'Guardalo para seguirlo en Presupuestos y convertirlo en pedido si lo aprueban, o generá sólo el PDF.'}
        </div>

        {mostrarDestino && (
          <>
            <label className="fl" style={{ marginTop: 0 }}>Presupuesto destino</label>
            <select value={destinoId} onChange={(e) => handleCambiarDestino(e.target.value)}>
              <option value="nuevo">+ Crear presupuesto nuevo</option>
              {presupuestosAbiertos.map(p => (
                <option key={p.id} value={String(p.id)}>
                  N° {p.numero} — {p.cliente} — {fmt(p.total || 0)} [{ESTADOS_PRESUPUESTO[p.estado].texto}]
                </option>
              ))}
            </select>
            <div className="sep"></div>
          </>
        )}

        <SeccionesPersonalizables
          pantalla="presupuesto"
          encabezado={(
            <>
        {/* Resumen rápido: lo principal a la vista con las secciones cerradas.
            Las secciones se abren de a una y recuerdan en este navegador si
            quedaron abiertas. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px 16px', padding: '12px 14px', marginBottom: '12px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--radius2)' }}>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Interesado</span>
            <span style={{ fontSize: '14px', fontWeight: 600, overflowWrap: 'anywhere', color: nombreCliente.trim() ? 'var(--text)' : 'var(--danger)' }}>
              {nombreCliente.trim() || 'Falta el nombre'}
            </span>
          </div>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Productos</span>
            <span style={{ fontSize: '14px', fontWeight: 600, fontFamily: 'var(--mono)' }}>{items.length}</span>
          </div>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Total</span>
            <span style={{ fontSize: '16px', fontWeight: 700, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>{fmt(total)}</span>
          </div>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Imágenes</span>
            <span style={{ fontSize: '14px', fontWeight: 600, fontFamily: 'var(--mono)' }}>{adjuntos.length}/{MAX_ADJUNTOS}</span>
          </div>
        </div>

            </>
          )}
          secciones={[
            {
              id: 'datos',
              titulo: 'Datos del interesado',
              fija: true,
              nodo: (
                <>
        <TarjetaColapsable compacta conservar abiertaInicial clave="presupuesto.datos" titulo="Datos del interesado" resumen={[telefono, email].filter(Boolean).join(' · ') || 'sin contacto'}>
        {!editando && <SelectorTienda value={tiendaSel} onChange={setTiendaSel} />}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
          <div>
            <label className="fl" style={{ marginTop: 0 }}>Nombre del interesado *</label>
            <input type="text" list="presupuesto-clientes" value={nombreCliente} onChange={(e) => setNombreCliente(e.target.value)} placeholder="Nombre y apellido" />
            <datalist id="presupuesto-clientes">
              {clientes.map(c => <option key={c.id} value={c.nombre} />)}
            </datalist>
          </div>
          <div>
            <label className="fl" style={{ marginTop: 0 }}>Teléfono</label>
            <input type="text" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Opcional" />
          </div>
          <div>
            <label className="fl" style={{ marginTop: 0 }}>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Opcional" />
          </div>
        </div>
        </TarjetaColapsable>
                </>
              )
            },
            {
              id: 'notas',
              titulo: 'Notas (se muestran en el PDF)',
              nodo: (
                <>
        <TarjetaColapsable compacta conservar clave="presupuesto.notas" titulo="Notas (se muestran en el PDF)" resumen={notas.trim() ? 'con notas' : 'sin notas'}>
        <textarea rows={5} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Opcional" style={{ resize: 'vertical' }} />
        </TarjetaColapsable>
                </>
              )
            },
            {
              id: 'productos',
              titulo: 'Productos del presupuesto',
              fija: true,
              nodo: (
                <>
        <TarjetaColapsable compacta conservar abiertaInicial clave="presupuesto.productos" titulo="Productos del presupuesto" resumen={`${items.length} · ${fmt(total)}`}>
        <div style={{ maxHeight: '280px', overflowY: 'auto', paddingRight: '4px' }}>
          {!items.length ? (
            <div className="empty">Todavía no hay productos. Agregalos desde la Biblioteca o con "+ Línea libre".</div>
          ) : (
            <>
              <div className="ocultar-movil" style={{ display: 'grid', gridTemplateColumns: '1fr 64px 100px 90px 24px', gap: '6px', fontSize: '10px', color: 'var(--text3)', fontFamily: 'var(--mono)', marginBottom: '4px' }}>
                <span>Producto</span>
                <span>Cant.</span>
                <span>Precio unit.</span>
                <span style={{ textAlign: 'right' }}>Subtotal</span>
                <span></span>
              </div>
              {items.map(it => (
                <div key={it.id} style={{ display: 'grid', gridTemplateColumns: '1fr 64px 100px 90px 24px', gap: '6px', marginBottom: '6px', alignItems: 'center' }}>
                  <input type="text" value={it.nombre} placeholder="Nombre del producto" onChange={(e) => handleItemChange(it.id, 'nombre', e.target.value)} />
                  <CampoNumero min="0" value={it.cantidad} onChange={(e) => handleItemChange(it.id, 'cantidad', e.target.value)} />
                  <CampoMoneda sinSimbolo type="number" min="0" value={it.precioUnitario} onChange={(e) => handleItemChange(it.id, 'precioUnitario', e.target.value)} />
                  <div style={{ fontFamily: 'var(--mono)', fontWeight: 600, textAlign: 'right' }}>{fmt(it.cantidad * it.precioUnitario)}</div>
                  <button className="btn btn-danger btn-sm" style={{ padding: '2px 5px' }} aria-label="Quitar línea" onClick={() => handleRemoveItem(it.id)}>✕</button>
                </div>
              ))}
            </>
          )}
        </div>

        <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
          <button
            className={`btn btn-sm ${selectorBibAbierto ? 'btn-primary' : ''}`}
            style={{ flex: 1 }}
            aria-expanded={selectorBibAbierto}
            onClick={() => setSelectorBibAbierto(v => !v)}
          >
            + Desde biblioteca
          </button>
          <button className="btn btn-sm" style={{ flex: 1 }} onClick={handleAddItemLibre}>
            + Línea libre
          </button>
        </div>

        {selectorBibAbierto && (
          <div style={{ marginTop: '10px', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '10px' }}>
            <div className="bib-search" style={{ marginBottom: '8px' }}>
              <svg className="bib-search-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '14px', height: '14px' }}>
                <circle cx="9" cy="9" r="5" />
                <path d="M15 15l-3-3" />
              </svg>
              <input
                type="text"
                value={busquedaBib}
                onChange={(e) => setBusquedaBib(e.target.value)}
                placeholder="Buscar en la biblioteca por nombre o categoría..."
                aria-label="Buscar producto de la biblioteca"
                style={{ fontSize: '13px' }}
              />
            </div>
            <div style={{ maxHeight: '200px', overflowY: 'auto' }}>
              {!biblioteca.length ? (
                <div className="empty" style={{ padding: '16px' }}>Tu biblioteca está vacía.</div>
              ) : !productosBib.length ? (
                <div className="empty" style={{ padding: '16px' }}>Ningún producto coincide con la búsqueda.</div>
              ) : productosBib.map(prod => (
                <div key={prod.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 4px', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '13px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{prod.nombre}</div>
                    {prod.cat && <div style={{ fontSize: '11px', color: 'var(--text3)' }}>{prod.cat}{prod.subcat ? ` · ${prod.subcat}` : ''}</div>}
                  </div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', whiteSpace: 'nowrap' }}>
                    {fmt(prod.precioSugUnitario || prod.costoUnitario || 0)}
                  </div>
                  <button className="btn btn-sm" onClick={() => handleAddDesdeBiblioteca(prod)}>Agregar</button>
                </div>
              ))}
            </div>
          </div>
        )}
        </TarjetaColapsable>
                </>
              )
            },
            {
              id: 'adjuntos',
              titulo: 'Imágenes adjuntas',
              nodo: (
                <>
        <TarjetaColapsable compacta conservar clave="presupuesto.adjuntos" titulo="Imágenes adjuntas" resumen={adjuntos.length ? `${adjuntos.length}/${MAX_ADJUNTOS}` : 'ninguna'}>
          <AdjuntosPresupuesto adjuntos={adjuntos} setAdjuntos={setAdjuntos} porHoja={adjuntosPorHoja} setPorHoja={setAdjuntosPorHoja} showToast={showToast} />
        </TarjetaColapsable>
                </>
              )
            }
          ]}
        />

        <div className="total-section">
          <div className="cost-line strong">
            <span>Total del presupuesto</span>
            <span>{fmt(total)}</span>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancelar</button>
          {!editando && <button className="btn" onClick={handleSoloPdf} disabled={guardando}>Sólo PDF</button>}
          <button className="btn" onClick={() => handleGuardar(false)} disabled={guardando}>
            {editando ? 'Guardar cambios' : 'Guardar'}
          </button>
          <button className="btn btn-primary" onClick={() => handleGuardar(true)} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar y generar PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}
