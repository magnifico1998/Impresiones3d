import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { confirmar } from './Dialogos';
import { useBiblioteca, useConfig, useCuenta, useUi } from '../context/contextos';
import { borrarImagenDeFirebase } from '../utils/imageCompress';
import { generarListadoProductosPDF } from '../utils/listadoPDF';
import { ordenarCategorias } from '../utils/categoriaOrden';
import ModalOrdenCategorias from './modals/ModalOrdenCategorias';
import ModalArchivosGcode from './modals/ModalArchivosGcode';
import ModalProductoSinImpresion from './modals/ModalProductoSinImpresion';
import ModalImportarProductos from './modals/ModalImportarProductos';
import { esSinImpresion } from '../utils/productoSinImpresion';
import { escucharArchivosGcode } from '../utils/archivosGcode';
import { productosDeArchivo } from '../utils/archivosCompartidos';
import { useCapaModal } from './CapaModal';
import { formatoNumero } from '../utils/numeros';

import CampoNumero from './CampoNumero';
import { PestanasTienda } from './SelectorTienda';
/**
 * Recalcula costos de un producto manteniendo estructura física pero actualizando precios
 * - Filamentos: busca por nombre en cfg.filamentos actual
 * - kWh: usa cfg.kwh actual
 * - Mantenimiento: usa cfg.impresoras[x].mant actual
 * - Mano de obra: usa cfg.mo actual
 */
function recalcularProducto(prod, cfg) {
  const despPct = (prod.desperdicio ?? 5) / 100;
  const horas = prod.horas || 0;
  const horasTrab = prod.horasTrab || 0;
  const extras = prod.extras || 0;
  // Insumos que se tildaron al calcular el producto (guardados como monto
  // por ModalBibGuardar). Se arrastran tal cual, como los extras: no hay
  // forma de re-matchearlos contra cfg.insumos porque no se guarda cuáles
  // eran, sólo el total. Sin este término el recálculo "abarataba" el
  // producto al perder los insumos del costo. Productos guardados antes de
  // este campo no lo tienen: quedan en 0, igual que siempre.
  const costeIns = prod.costeIns || 0;

  // Watts y mantenimiento con cfg.impresoras[x] actualizado
  let watts = prod.watts || 0;
  let costeMant = 0;
  if (prod.impresoraNombre && cfg.impresoras) {
    const imp = cfg.impresoras.find(i => i.nombre === prod.impresoraNombre);
    if (imp) {
      if (imp.watts) watts = imp.watts;
      if (imp.mant) costeMant = imp.mant * horas;
    }
  }

  // Electricidad con cfg.kwh actualizado
  const kwh = cfg.kwh || 0;
  const costeElec = (watts / 1000) * horas * kwh;
  // Si no hay impresora o no está en cfg, usa el valor guardado
  if (costeMant === 0 && prod.costeMant) {
    costeMant = prod.costeMant / (prod.horas || 1) * horas;
  }

  // Mano de obra con cfg.mo actualizado
  const costeMO = (cfg.mo || 0) * horasTrab;

  // Filamentos - buscar precios actuales en cfg
  let costeFil = 0;
  let filInfo = [];
  let matDataActualizado = prod.matData ? [...prod.matData] : null;
  let precioRolloActualizado = prod.precioRollo || 0;

  if (prod.materiales?.length > 0 && prod.matData) {
    // Multi-material: matchear cada uno por tipo en cfg.filamentos
    matDataActualizado = prod.matData.map((md, i) => {
      const mat = prod.materiales[i];
      const tipo = mat?.type || '';
      
      // Buscar filamento en cfg por nombre
      const match = cfg.filamentos?.find(f =>
        f.nombre.toLowerCase().includes(tipo.toLowerCase()) ||
        tipo.toLowerCase().includes(f.nombre.toLowerCase().split(' ')[0])
      );
      
      const precioKg = match ? match.precio : (md.precioKg || 0);
      const g = md.totalG || 0;
      const costo = (g * (1 + despPct) / 1000) * precioKg;
      costeFil += costo;
      
      filInfo.push({
        tipo,
        g: g.toFixed(1),
        precioKg,
        matched: !!match,
        matchNombre: match?.nombre || 'no encontrado',
      });
      
      return { ...md, precioKg };
    });
  } else {
    // Material único
    const g = prod.gramos || 0;
    const label = prod.filDetalle?.[0]?.label || 'Filamento';
    
    // Intentar matchear por nombre en cfg
    const match = cfg.filamentos?.find(f =>
      f.nombre.toLowerCase().includes(label.toLowerCase()) ||
      label.toLowerCase().includes(f.nombre.toLowerCase().split(' ')[0])
    );
    
    precioRolloActualizado = match ? match.precio : (prod.precioRollo || 0);
    costeFil = (g * (1 + despPct) / 1000) * precioRolloActualizado;
    
    filInfo.push({
      tipo: label,
      g: g.toFixed(1),
      precioKg: precioRolloActualizado,
      matched: !!match,
      matchNombre: match?.nombre || 'no encontrado',
    });
  }

  const costePorUnidad = costeFil + costeElec + costeMant + costeMO + costeIns + extras;
  const costoUnitario = costePorUnidad;

  // Margen efectivo con el nuevo costo pero manteniendo el precio de venta anterior
  const precioVentaAnterior = prod.precioSugUnitario * (prod.cantidad || 1);
  const margenEfectivo = costoUnitario > 0 
    ? ((precioVentaAnterior / (prod.cantidad || 1) - costoUnitario) / costoUnitario) * 100
    : 0;

  return {
    costoUnitario,
    precioSugUnitario: prod.precioSugUnitario, // NO se modifica el precio de venta
    margenNuevo: margenEfectivo, // Margen calculado con nuevo costo
    // Datos que se actualizan
    precioKwh: kwh,
    watts,
    moHora: cfg.mo || 0,
    matData: matDataActualizado,
    precioRollo: matDataActualizado ? prod.precioRollo : precioRolloActualizado,
    // Desglose para UI y persistencia
    _desglose: {
      costeFil,
      costeElec,
      costeMant,
      costeMO,
      costeIns,
      extras,
      filInfo,
      allMatched: filInfo.every(f => f.matched),
      margenAnterior: prod.margen ?? 30,
      margenNuevo: margenEfectivo,
    },
  };
}

/**
 * Modal de confirmación: muestra antes/después y permite seleccionar qué actualizar
 */
function ModalRecalcular({ items, onConfirm, onClose }) {
  const capaModal = useCapaModal({ onClose });
  const { fmt } = useConfig();
  const [selectedIds, setSelectedIds] = useState(new Set(items.map(it => it.prod.id)));

  const handleToggleAll = (v) =>
    setSelectedIds(v ? new Set(items.map(it => it.prod.id)) : new Set());

  const handleToggle = (id) => {
    setSelectedIds(prev => {
      const s = new Set(prev);
      s.has(id) ? s.delete(id) : s.add(id);
      return s;
    });
  };

  const handleConfirm = () => {
    if (selectedIds.size === 0) return;
    onConfirm(selectedIds, items);
  };

  const someUnmatched = items.some(it => !it.nuevos._desglose.allMatched);

  return (
    <div
      className="modal-overlay open"
      style={{ zIndex: 200 }}
      {...capaModal}
    >
      <div
        className="modal modal-wide"
        style={{ maxWidth: '900px', maxHeight: '85vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
      >
        {/* Header */}
        <div className="modal-header">
          <div className="modal-title">↺ Recalcular costos de productos</div>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        {/* Info banner */}
        <div style={{ padding: '10px 16px', background: 'var(--bg3)', borderBottom: '1px solid var(--border)', fontSize: '12px', color: 'var(--text2)' }}>
          Se mantienen los datos físicos (gramos, horas, watts, etc.) y se actualizan los precios desde la configuración actual.
        </div>

        {someUnmatched && (
          <div style={{ padding: '10px 16px', background: 'rgba(234,179,8,.08)', borderBottom: '1px solid rgba(234,179,8,.2)', fontSize: '12px', color: 'var(--text2)' }}>
            ⚠ Algunos filamentos no se encontraron en la configuración — se mantiene el precio anterior.
          </div>
        )}

        {/* Tabla scrolleable */}
        <div style={{ overflowY: 'auto', flex: 1, padding: '0 4px' }}>
          <table style={{ width: '100%', fontSize: '11px', borderCollapse: 'collapse' }}>
            <thead style={{ position: 'sticky', top: 0, background: 'var(--bg2)', zIndex: 1 }}>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th style={{ width: '32px', padding: '8px' }}>
                  <input
                    type="checkbox"
                    checked={selectedIds.size === items.length}
                    onChange={(e) => handleToggleAll(e.target.checked)}
                  />
                </th>
                <th style={{ textAlign: 'left', padding: '8px', fontWeight: 600 }}>Producto</th>
                <th style={{ textAlign: 'right', padding: '8px', fontWeight: 600 }}>Costo actual</th>
                <th style={{ textAlign: 'right', padding: '8px', fontWeight: 600 }}>Costo nuevo</th>
                <th style={{ textAlign: 'right', padding: '8px', fontWeight: 600 }}>Diferencia</th>
                <th style={{ textAlign: 'right', padding: '8px', fontWeight: 600 }}>Margen</th>
                <th style={{ textAlign: 'left', padding: '8px', fontWeight: 600 }}>Filamento</th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ prod, nuevos }) => {
                const costoAntes = prod.costoUnitario * (prod.cantidad || 1);
                const costoNuevo = nuevos.costoUnitario * (prod.cantidad || 1);
                const diff = costoNuevo - costoAntes;
                const pctDiff = costoAntes > 0 ? (diff / costoAntes * 100) : 0;
                const checked = selectedIds.has(prod.id);
                const bg = nuevos._desglose.allMatched ? 'transparent' : 'rgba(234,179,8,.04)';

                const margenAnterior = nuevos._desglose.margenAnterior;
                const margenNuevo = nuevos.margenNuevo;
                const margenDiff = margenNuevo - margenAnterior;

                return (
                  <tr
                    key={prod.id}
                    onClick={() => handleToggle(prod.id)}
                    style={{
                      cursor: 'pointer',
                      background: bg,
                      borderBottom: '1px solid var(--border)',
                      opacity: checked ? 1 : 0.6,
                    }}
                  >
                    <td style={{ padding: '8px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggle(prod.id)}
                      />
                    </td>
                    <td style={{ padding: '8px', fontWeight: 500, maxWidth: '200px' }}>
                      <div>{prod.nombre}</div>
                      <div style={{ fontSize: '9px', color: 'var(--text3)', fontFamily: 'var(--mono)', marginTop: '2px' }}>
                        {prod.cat || 'General'}{prod.subcat ? ` / ${prod.subcat}` : ''}{prod.subcat && prod.subsubcat ? ` / ${prod.subsubcat}` : ''} · {formatoNumero(prod.horas, 1)}h
                      </div>
                    </td>
                    <td style={{ padding: '8px', fontFamily: 'var(--mono)', textAlign: 'right', color: 'var(--text2)' }}>
                      {fmt(costoAntes)}
                    </td>
                    <td style={{ padding: '8px', fontFamily: 'var(--mono)', textAlign: 'right', fontWeight: 600 }}>
                      {fmt(costoNuevo)}
                    </td>
                    <td style={{
                      padding: '8px',
                      fontFamily: 'var(--mono)',
                      textAlign: 'right',
                      fontWeight: 600,
                      color: diff > 0 ? 'var(--danger)' : diff < 0 ? 'var(--accent)' : 'var(--text3)',
                    }}>
                      <div>{diff > 0 ? '+' : ''}{fmt(diff)}</div>
                      <div style={{ fontSize: '9px', color: 'var(--text3)' }}>({pctDiff > 0 ? '+' : ''}{formatoNumero(pctDiff, 1)}%)</div>
                    </td>
                    <td style={{
                      padding: '8px',
                      fontFamily: 'var(--mono)',
                      textAlign: 'right',
                      fontWeight: 600,
                    }}>
                      <div style={{ color: margenNuevo >= margenAnterior ? 'var(--accent)' : 'var(--danger)' }}>
                        {formatoNumero(margenNuevo, 1)}%
                      </div>
                      <div style={{
                        fontSize: '9px',
                        color: margenDiff > 0 ? 'var(--accent)' : margenDiff < 0 ? 'var(--danger)' : 'var(--text3)',
                        fontWeight: 500,
                      }}>
                        {margenDiff > 0 ? '+' : ''}{formatoNumero(margenDiff, 1)}pp
                      </div>
                    </td>
                    <td style={{ padding: '8px', fontSize: '9px' }}>
                      {nuevos._desglose.filInfo.map((f, i) => (
                        <div key={i} style={{ color: f.matched ? 'var(--accent)' : 'var(--warn)', fontFamily: 'var(--mono)' }}>
                          {f.matched ? '✓' : '⚠'} {f.matchNombre} @ ${formatoNumero(f.precioKg)}/kg
                        </div>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', padding: '12px 16px', borderTop: '1px solid var(--border)' }}>
          <button className="btn btn-sm" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn btn-primary btn-sm"
            disabled={selectedIds.size === 0}
            onClick={handleConfirm}
          >
            ↺ Actualizar {selectedIds.size} producto{selectedIds.size !== 1 ? 's' : ''}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Componente principal BibliotecaPage
 */
export default function BibliotecaPage({ onLoadInCalculator, onOpenEditCat, onOpenArmarPedido, onOpenPresupuesto }) {
  const { biblioteca, removeProducto, updateProductosBulk } = useBiblioteca();
  const { cfg, empresaDe, tiendaCatalogo, fmt } = useConfig();
  const { showToast } = useUi();
  const { suscripcion, isAdmin, cuentaId } = useCuenta();
  // Igual que la Calculadora: armar un presupuesto no escribe nada en
  // Firestore, así que en modo lectura no queda bloqueado solo -- hay que
  // deshabilitar el botón a mano. Se excluye a los admins (mismo criterio
  // que el resto de los bloqueos por modo lectura).
  const presupuestoBloqueado = suscripcion?.estado === 'lectura' && !isAdmin;

  const [q, setQ] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [filterSubcat, setFilterSubcat] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [viewMode, setViewMode] = useState('grid');
  const [sortMode, setSortMode] = useState('nombreAsc');
  const [recalcModal, setRecalcModal] = useState(null);
  const [adjustModal, setAdjustModal] = useState(null);
  const [ordenCatModalOpen, setOrdenCatModalOpen] = useState(false);
  // Producto sin impresión (reventa): { id } al editar su costo y precio, {} al crear uno nuevo, null cerrado.
  const [sinImpresionModal, setSinImpresionModal] = useState(null);
  // Carga masiva de productos sin impresión desde un ZIP (CSV + fotos).
  const [importarProductosModal, setImportarProductosModal] = useState(false);

  // Archivos G-code de los productos (utils/archivosGcode.js): cuántos tiene
  // cada uno, para el botón de la tarjeta, y el producto abierto en el modal.
  const [archivosGcode, setArchivosGcode] = useState([]);
  const [productoGcode, setProductoGcode] = useState(null);
  useEffect(() => (cuentaId ? escucharArchivosGcode(cuentaId, setArchivosGcode) : undefined), [cuentaId]);
  const gcodePorProducto = useMemo(() => {
    const m = {};
    archivosGcode.forEach((a) => { productosDeArchivo(a).forEach((id) => { m[id] = (m[id] || 0) + 1; }); });
    return m;
  }, [archivosGcode]);

  // Categorías colapsadas por defecto: con muchos productos, agrupar y
  // colapsar por categoría ordena la vista. Se abren a demanda.
  const [catsExpandidas, setCatsExpandidas] = useState(() => new Set());
  // Mismo criterio para subcategorías, pero clave "cat::subcat" porque el
  // mismo nombre de subcategoría puede repetirse en categorías distintas.
  const [subcatsExpandidas, setSubcatsExpandidas] = useState(() => new Set());

  const uniqueCats = useMemo(
    () => ordenarCategorias(
      Array.from(new Set(biblioteca.map(b => b.cat).filter(Boolean))),
      cfg?.categoriaOrden
    ),
    [biblioteca, cfg?.categoriaOrden]
  );

  // Subcategorías disponibles para filtrar: sólo las de la categoría
  // elegida en el filtro (sin categoría elegida, el filtro de subcategoría
  // no tiene sentido — se deshabilita).
  const uniqueSubcatsDeFilterCat = useMemo(
    () => filterCat
      ? Array.from(new Set(biblioteca.filter(b => b.cat === filterCat).map(b => b.subcat).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
      : [],
    [biblioteca, filterCat]
  );

  const toggleCategoriaExpandida = (cat) => {
    setCatsExpandidas(prev => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat); else next.add(cat);
      return next;
    });
  };

  const toggleSubcatExpandida = (key) => {
    setSubcatsExpandidas(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const filteredList = useMemo(() => {
    const query = q.toLowerCase().trim();
    return biblioteca.filter(p => {
      const matchQ = !query || p.nombre.toLowerCase().includes(query) || (p.cat && p.cat.toLowerCase().includes(query)) || (p.desc && p.desc.toLowerCase().includes(query));
      const matchCat = !filterCat || p.cat === filterCat;
      const matchSubcat = !filterSubcat || p.subcat === filterSubcat;
      return matchQ && matchCat && matchSubcat;
    });
  }, [biblioteca, q, filterCat, filterSubcat]);

  const sortedList = useMemo(() => {
    const rows = [...filteredList];
    rows.sort((a, b) => sortMode === 'nombreDesc'
      ? b.nombre.localeCompare(a.nombre, 'es', { sensitivity: 'base' })
      : a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
    return rows;
  }, [filteredList, sortMode]);

  // Agrupa la lista ya filtrada/ordenada por categoría, respetando el
  // orden de uniqueCats (definido por el usuario en "Ordenar categorías").
  const gruposPorCategoria = useMemo(() => {
    const porCat = new Map();
    sortedList.forEach(p => {
      const cat = p.cat || 'General';
      if (!porCat.has(cat)) porCat.set(cat, []);
      porCat.get(cat).push(p);
    });
    const ordenados = [];
    uniqueCats.forEach(cat => {
      if (porCat.has(cat)) {
        ordenados.push([cat, porCat.get(cat)]);
        porCat.delete(cat);
      }
    });
    porCat.forEach((items, cat) => ordenados.push([cat, items]));
    return ordenados;
  }, [sortedList, uniqueCats]);

  // Buscando o filtrando por una categoría puntual, se expande todo para
  // no obligar a un clic extra sobre resultados que el usuario ya pidió ver.
  const forzarExpandidas = q.trim() !== '' || filterCat !== '' || filterSubcat !== '';

  const handleSelectToggle = (id) => {
    setSelectedIds(prev => {
      const s = new Set(prev);
      s.has(id) ? s.delete(id) : s.add(id);
      return s;
    });
  };

  const handleClearSelection = () => setSelectedIds(new Set());

  const handleDelete = async (id, name) => {
    if (await confirmar(`Se elimina "${name}" y sus imágenes. Esta acción no se puede deshacer.`, { titulo: '¿Eliminar de la biblioteca?', textoConfirmar: 'Eliminar', peligro: true })) {
      const prod = biblioteca.find(p => p.id === id);
      const imagenesABorrar = prod?.imagenes?.length ? prod.imagenes : [prod?.imagen].filter(Boolean);
      for (const url of imagenesABorrar) {
        await borrarImagenDeFirebase(url);
      }

      removeProducto(id);
      setSelectedIds(prev => { const s = new Set(prev); s.delete(id); return s; });
      showToast('Producto eliminado de biblioteca.', 'info');
    }
  };

  // ── Recálculo ────────────────────────────────────────────────────────

  const handleRecalcSingle = useCallback((prod) => {
    // Recalcular en tiempo real con cfg actual
    const nuevos = recalcularProducto(prod, cfg);
    setRecalcModal([{ prod, nuevos }]);
  }, [cfg]);

  const handleRecalcAll = useCallback(() => {
    // Recalcular todos en tiempo real con cfg actual
    // Los productos sin impresión no se recalculan: no tienen insumos de impresión, su costo se cambia a mano.
    const items = sortedList.filter(prod => !esSinImpresion(prod)).map(prod => ({
      prod,
      nuevos: recalcularProducto(prod, cfg),
    }));
    if (!items.length) {
      showToast('No hay productos con impresión para actualizar. Los productos sin impresión se actualizan desde "Costo y precio".', 'info');
      return;
    }
    setRecalcModal(items);
  }, [sortedList, cfg, showToast]);

  const handleConfirmRecalc = useCallback((selectedSet, items) => {
    const toUpdate = items.filter(it => selectedSet.has(it.prod.id));
    if (!toUpdate.length) return;

    updateProductosBulk(selectedSet, (p) => {
      const hit = toUpdate.find(it => it.prod.id === p.id);
      if (!hit) return p;
      const n = hit.nuevos;
      // Calcular los costos desagregados para guardar
      const desglose = n._desglose;
      return {
        ...p,
        costoUnitario: n.costoUnitario,
        precioSugUnitario: n.precioSugUnitario,
        precioKwh: n.precioKwh,
        watts: n.watts,
        moHora: n.moHora,
        costeFil: desglose.costeFil,
        costeElec: desglose.costeElec,
        costeMant: desglose.costeMant,
        costeMO: desglose.costeMO,
        ...(n.matData ? { matData: n.matData } : {}),
        ...(n.precioRollo !== undefined ? { precioRollo: n.precioRollo } : {}),
        margen: n.margenNuevo,
        fechaRecalculo: new Date().toLocaleDateString('es-AR'),
      };
    });

    setRecalcModal(null);
    showToast(`✓ ${toUpdate.length} producto${toUpdate.length !== 1 ? 's' : ''} actualizado${toUpdate.length !== 1 ? 's' : ''}.`);
  }, [updateProductosBulk, showToast]);

  // ────────────────────────────────────────────────────────────────────

  return (
    <div className="page active">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span>Biblioteca de Productos</span>
            <span style={{ fontSize: '11px', fontWeight: 600, padding: '3px 10px', borderRadius: '20px', background: 'var(--accentDim)', color: 'var(--accent)', fontFamily: 'var(--mono)' }}>
              Catálogo
            </span>
          </div>
          <div className="page-sub" style={{ marginBottom: 0, marginTop: '4px' }}>
            Productos guardados para presupuestar sin importar el G-code cada vez.
          </div>
          <div style={{ marginTop: '12px' }}><PestanasTienda /></div>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={() => setImportarProductosModal(true)} title="Cargar varios productos sin impresión de una vez, con su stock y sus fotos, desde un ZIP">
            Cargar productos desde ZIP
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => setSinImpresionModal({})} title="Cargar un producto que vendés pero no imprimís: lleva costo de compra y precio, sin gramos ni horas">
            + Producto sin impresión
          </button>
        </div>
      </div>

      {/* Toolbar con filtros moderna */}
      <div className="filter-bar-modern" style={{ padding: '12px 18px', marginBottom: '16px' }}>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
          <div className="bib-search" style={{ flex: 1, minWidth: '200px' }}>
            <svg className="bib-search-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '14px', height: '14px' }}>
              <circle cx="9" cy="9" r="5" />
              <path d="M15 15l-3-3" />
            </svg>
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por nombre, material..."
              className="search-input-modern"
            />
          </div>
          <select
            value={filterCat}
            onChange={(e) => { setFilterCat(e.target.value); setFilterSubcat(''); }}
            style={{ width: '150px', fontSize: '12px', borderRadius: '999px', padding: '7px 12px' }}
          >
            <option value="">Todas las Categorías</option>
            {uniqueCats.map((c, i) => <option key={i} value={c}>{c}</option>)}
          </select>
          <select
            value={filterSubcat}
            onChange={(e) => setFilterSubcat(e.target.value)}
            disabled={!filterCat || uniqueSubcatsDeFilterCat.length === 0}
            style={{ width: '150px', fontSize: '12px', borderRadius: '999px', padding: '7px 12px' }}
          >
            <option value="">Subcategorías</option>
            {uniqueSubcatsDeFilterCat.map((s, i) => <option key={i} value={s}>{s}</option>)}
          </select>
          {uniqueCats.length > 1 && (
            <button
              className="btn btn-sm"
              style={{ whiteSpace: 'nowrap' }}
              onClick={() => setOrdenCatModalOpen(true)}
              title="Definir el orden de las categorías (arrastrar)"
            >
              ⠿ Ordenar categorías
            </button>
          )}
          <select value={sortMode} onChange={(e) => setSortMode(e.target.value)} style={{ width: '140px', fontSize: '12px', borderRadius: '999px', padding: '7px 12px' }}>
            <option value="nombreAsc">Nombre A → Z</option>
            <option value="nombreDesc">Nombre Z → A</option>
          </select>
          <select value={viewMode} onChange={(e) => setViewMode(e.target.value)} style={{ width: '120px', fontSize: '12px', borderRadius: '999px', padding: '7px 12px' }}>
            <option value="grid">⊞ Cuadrícula</option>
            <option value="list">☰ Lista</option>
          </select>
          <span style={{ fontSize: '12px', color: 'var(--text3)', fontFamily: 'var(--mono)', whiteSpace: 'nowrap', padding: '0 4px' }}>
            {sortedList.length} prod.
          </span>


          {/* Botón Recalcular todos */}
          {sortedList.length > 0 && (
            <button
              className="btn btn-sm"
              style={{ whiteSpace: 'nowrap', borderColor: 'var(--accent)', color: 'var(--accent)' }}
              onClick={handleRecalcAll}
              title="Recalcular costos con precios actuales de la configuración"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '13px', height: '13px' }}>
                <path d="M4 4v5h5M16 16v-5h-5M4.93 9A8 8 0 1 1 4 12" />
              </svg>
              Actualizar precios ({sortedList.filter(p => !esSinImpresion(p)).length})
            </button>
          )}
          {sortedList.length > 0 && (
            <button
              className="btn btn-sm"
              style={{ whiteSpace: 'nowrap', borderColor: '#5A7B9E', color: '#5A7B9E' }}
              onClick={() => generarListadoProductosPDF(sortedList, empresaDe(tiendaCatalogo), cfg?.palette, cfg?.categoriaOrden)}
              title="Descargar listado de productos en PDF"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '13px', height: '13px' }}>
                <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z" />
                <path d="M14 3V1M6 3V1" />
                <path d="M6 7h8M6 11h8M6 15h4" />
              </svg>
              Descargar PDF
            </button>
          )}
          {sortedList.length > 0 && (
            <button
              className="btn btn-sm"
              style={{ whiteSpace: 'nowrap' }}
              onClick={() => setAdjustModal(sortedList.map(prod => ({ prod })))}
              title="Modificar precio de venta (por % o montos fijos)"
            >
              Modificar precio Venta
            </button>
          )}
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div
          className="card bib-selected"
          style={{
            padding: '10px 16px',
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            position: 'sticky',
            bottom: '12px',
            zIndex: 30,
            borderColor: 'var(--accent)',
            background: 'var(--bg2)',
            boxShadow: 'var(--shadow)',
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 500, flex: 1, color: 'var(--accent)' }}>
            🛒 {selectedIds.size} producto{selectedIds.size > 1 ? 's' : ''} seleccionado{selectedIds.size > 1 ? 's' : ''}
          </span>
          <button className="btn btn-sm" onClick={handleClearSelection}>Cancelar</button>
          <button
            className="btn btn-sm"
            disabled={presupuestoBloqueado}
            title={presupuestoBloqueado ? 'No disponible en modo lectura' : undefined}
            onClick={() => onOpenPresupuesto(selectedIds)}
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '13px', height: '13px' }}>
              <path d="M5 2h7l3 3v12a1 1 0 01-1 1H5a1 1 0 01-1-1V3a1 1 0 011-1z" />
              <path d="M12 2v3h3M7 11h6M7 14h4" />
            </svg>
            Presupuesto
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => onOpenArmarPedido(selectedIds)}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '13px', height: '13px' }}>
              <path d="M10 4v12M4 10h12" />
            </svg>
            Crear pedido
          </button>
        </div>
      )}

      {/* Lista de productos agrupada por categoría, colapsable */}
      {!sortedList.length ? (
        <div className="empty">No hay productos registrados en la Biblioteca.</div>
      ) : (
        gruposPorCategoria.map(([cat, items]) => {
          const expandida = forzarExpandidas || catsExpandidas.has(cat);
          return (
            <div key={cat} className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: '10px' }}>
              <div
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', cursor: 'pointer' }}
                onClick={() => toggleCategoriaExpandida(cat)}
              >
                <div style={{ fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ color: 'var(--text3)', fontFamily: 'var(--mono)' }}>{expandida ? '−' : '+'}</span>
                  {cat}
                </div>
                <span style={{ fontSize: '12px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>
                  {items.length} producto{items.length !== 1 ? 's' : ''}
                </span>
              </div>

              {expandida && (() => {
                // Sub-agrupa por subcategoría dentro de esta categoría. Los
                // productos sin subcategoría van sueltos, sin subheader; el
                // subheader sólo se muestra si hay variedad (evita mostrar
                // un único subgrupo redundante cuando todos comparten la
                // misma subcategoría o ninguno la usa).
                const bySubcat = new Map();
                items.forEach(p => {
                  const sc = p.subcat || '';
                  if (!bySubcat.has(sc)) bySubcat.set(sc, []);
                  bySubcat.get(sc).push(p);
                });
                const subcatKeys = Array.from(bySubcat.keys()).sort((a, b) => {
                  if (!a) return -1;
                  if (!b) return 1;
                  return a.localeCompare(b, 'es', { sensitivity: 'base' });
                });
                const hayVariedad = bySubcat.size > 1;

                const renderProducto = (p) => {
                    const isChecked = selectedIds.has(p.id);
                    return (
                      <div
                        key={p.id}
                        className={`card ${isChecked ? 'bib-selected' : ''}`}
                        style={{
                          marginBottom: 0,
                          display: 'flex',
                          flexDirection: viewMode === 'grid' ? 'column' : 'row',
                          gap: '10px',
                          borderColor: isChecked ? 'var(--accent)' : 'var(--border)',
                          transition: 'all 0.15s',
                          alignItems: viewMode === 'grid' ? 'stretch' : 'center',
                          padding: viewMode === 'list' ? '12px 14px' : undefined,
                        }}
                      >
                        {/* Checkbox + nombre */}
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            style={{ marginTop: '3px', cursor: 'pointer', accentColor: 'var(--accent)' }}
                            onChange={() => handleSelectToggle(p.id)}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {p.nombre}
                            </div>
                            {p.desc && (
                              <div style={{ fontSize: '12px', color: 'var(--text2)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {p.desc}
                              </div>
                            )}
                          </div>
                        </div>

                        {p.imagen && (
                          <div style={{ width: viewMode === 'grid' ? '100%' : '84px', height: viewMode === 'grid' ? '140px' : '84px', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border)', background: 'var(--bg3)', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <img src={p.imagen} alt={p.nombre} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'center', display: 'block' }} />
                          </div>
                        )}

                        {/* Chips informativos */}
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '11px', background: 'var(--bg3)', border: '1px solid var(--border)', padding: '2px 8px', borderRadius: '20px', fontFamily: 'var(--mono)' }}>
                            {p.cat || 'General'}
                          </span>
                          {p.subcat && (
                            <span style={{ fontSize: '11px', background: 'var(--bg3)', border: '1px solid var(--border)', padding: '2px 8px', borderRadius: '20px', fontFamily: 'var(--mono)' }}>
                              {p.subcat}
                            </span>
                          )}
                          {p.subcat && p.subsubcat && (
                            <span style={{ fontSize: '11px', background: 'var(--bg3)', border: '1px solid var(--border)', padding: '2px 8px', borderRadius: '20px', fontFamily: 'var(--mono)' }}>
                              {p.subsubcat}
                            </span>
                          )}
                          {esSinImpresion(p) ? (
                            <span style={{ fontSize: '11px', background: 'var(--infoDim)', color: 'var(--info)', padding: '2px 8px', borderRadius: '20px', fontFamily: 'var(--mono)' }} title="Producto sin impresión: no se recalcula con Actualizar precios">
                              Reventa
                            </span>
                          ) : (
                            <span style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)', paddingTop: '2px' }}>
                              ⏱ {p.horas ? formatoNumero(p.horas, 1) + 'h' : '—'}
                            </span>
                          )}
                          <span style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)', paddingTop: '2px' }}>
                            💲 {fmt(p.precioSugUnitario || p.costoUnitario || 0)}
                          </span>
                          {p.impresoraNombre && (
                            <span style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)', paddingTop: '2px' }}>
                              🖨 {p.impresoraNombre}
                            </span>
                          )}
                          {p.fechaRecalculo && (
                            <span style={{ fontSize: '10px', color: 'var(--accent)', fontFamily: 'var(--mono)', paddingTop: '2px' }} title={`Actualizado ${p.fechaRecalculo}`}>
                              ↺ {p.fechaRecalculo}
                            </span>
                          )}
                        </div>

                        {/* Costo/Precio */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg3)', padding: '8px 12px', borderRadius: '6px', fontSize: '12px' }}>
                          <span style={{ color: 'var(--text3)', fontFamily: 'var(--mono)' }}>Costo: {fmt(p.costoUnitario * p.cantidad)}</span>
                          <span style={{ fontWeight: 700, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>
                            Venta: {fmt(p.precioSugUnitario * p.cantidad)}
                          </span>
                        </div>

                        {/* Botones de acción */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: 'auto', paddingTop: '4px' }}>
                          {esSinImpresion(p) ? (
                            <button
                              className="btn btn-sm"
                              style={{ flex: '1 1 auto', justifyContent: 'center' }}
                              title="Cambiar el costo de compra y el precio de venta"
                              onClick={() => setSinImpresionModal({ id: p.id })}
                            >
                              Costo y precio
                            </button>
                          ) : (
                            <>
                              <button
                                className="btn btn-sm"
                                style={{ flex: '1 1 auto', justifyContent: 'center' }}
                                onClick={() => onLoadInCalculator(p.id)}
                              >
                                Calcular u.
                              </button>
                              <button
                                className="btn btn-sm"
                                style={{ color: 'var(--accent)', borderColor: 'var(--accent)' }}
                                title="Recalcular este producto"
                                onClick={() => handleRecalcSingle(p)}
                              >
                                ↺
                              </button>
                            </>
                          )}
                          <button className="btn btn-sm" onClick={() => onOpenEditCat(p.id)}>
                            Editar
                          </button>
                          {!esSinImpresion(p) && (
                            <button
                              className="btn btn-sm"
                              title="Archivos G-code de este producto"
                              onClick={() => setProductoGcode(p)}
                              style={gcodePorProducto[String(p.id)] ? { color: 'var(--accent)', borderColor: 'var(--accent)' } : undefined}
                            >
                              📄{gcodePorProducto[String(p.id)] ? ` ${gcodePorProducto[String(p.id)]}` : ''}
                            </button>
                          )}
                          <button
                            className="btn btn-sm"
                            title="Ajustar precio"
                            onClick={() => setAdjustModal([{ prod: p }])}
                            style={{ color: 'var(--text)', borderColor: 'transparent' }}
                          >
                            %
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={() => handleDelete(p.id, p.nombre)}>
                            ✕
                          </button>
                        </div>
                      </div>
                    );
                };

                return (
                  <div
                    style={{
                      padding: '0 14px 14px',
                      ...(viewMode === 'grid'
                        ? { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px' }
                        : { display: 'flex', flexDirection: 'column', gap: '12px' })
                    }}
                  >
                    {subcatKeys.flatMap(sc => {
                      if (sc === '' || !hayVariedad) {
                        return bySubcat.get(sc).map(renderProducto);
                      }
                      const key = `${cat}::${sc}`;
                      const subExpandida = forzarExpandidas || subcatsExpandidas.has(key);
                      const subItems = bySubcat.get(sc);
                      return [
                        <button
                          key={`h-${sc}`}
                          onClick={() => toggleSubcatExpandida(key)}
                          style={{
                            gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                            width: '100%', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left',
                            padding: '6px 2px', marginTop: '4px'
                          }}
                        >
                          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.3px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontFamily: 'var(--mono)' }}>{subExpandida ? '−' : '+'}</span>
                            {sc}
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>
                            {subItems.length} producto{subItems.length !== 1 ? 's' : ''}
                          </span>
                        </button>,
                        ...(subExpandida ? subItems.map(renderProducto) : [])
                      ];
                    })}
                  </div>
                );
              })()}
            </div>
          );
        })
      )}

      {/* Modal de recálculo */}
      {recalcModal && (
        <ModalRecalcular
          items={recalcModal}
          onConfirm={handleConfirmRecalc}
          onClose={() => setRecalcModal(null)}
        />
      )}

      {/* Modal de ajuste de precio */}
      {adjustModal && (
        <ModalAjustarPrecio
          items={adjustModal}
          onConfirm={(selectedSet, items, mode, value) => {
            const toUpdate = items.filter(it => selectedSet.has(it.prod.id));
            if (!toUpdate.length) return;
            updateProductosBulk(selectedSet, (p) => {
              const old = Number(p.precioSugUnitario || p.costoUnitario || 0);
              const nuevo = mode === 'percent'
                ? old * (1 + Number(value) / 100)
                : old + Number(value);
              return { ...p, precioSugUnitario: nuevo };
            });
            setAdjustModal(null);
            showToast(`✓ ${toUpdate.length} producto${toUpdate.length !== 1 ? 's' : ''} ajustado${toUpdate.length !== 1 ? 's' : ''}.`);
          }}
          onClose={() => setAdjustModal(null)}
        />
      )}

      {sinImpresionModal && (
        <ModalProductoSinImpresion isOpen productoId={sinImpresionModal.id ?? null} onClose={() => setSinImpresionModal(null)} />
      )}

      {importarProductosModal && <ModalImportarProductos onClose={() => setImportarProductosModal(false)} />}

      {productoGcode && (
        <ModalArchivosGcode producto={productoGcode} archivos={archivosGcode} onClose={() => setProductoGcode(null)} />
      )}

      {/* Modal de orden de categorías */}
      <ModalOrdenCategorias
        isOpen={ordenCatModalOpen}
        onClose={() => setOrdenCatModalOpen(false)}
      />
    </div>
  );
}

function ModalAjustarPrecio({ items, onConfirm, onClose }) {
  const capaModal = useCapaModal({ onClose });
  const { fmt } = useConfig();
  const [selectedIds, setSelectedIds] = useState(new Set(items.map(it => it.prod.id)));
  const [mode, setMode] = useState('percent');
  const [value, setValue] = useState('10');

  const handleToggleAll = (v) => setSelectedIds(v ? new Set(items.map(it => it.prod.id)) : new Set());
  const handleToggle = (id) => setSelectedIds(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s; });

  const computeNew = (old) => {
    const num = Number(value) || 0;
    if (mode === 'percent') return old * (1 + num / 100);
    return old + num;
  };

  const handleConfirm = () => onConfirm(selectedIds, items, mode, value);

  return (
    <div className="modal-overlay open" style={{ zIndex: 210 }} {...capaModal}>
      <div className="modal modal-wide" style={{ width: 'min(1600px, 98vw)', maxHeight: '85vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div className="modal-header">
          <div className="modal-title">✎ Ajustar precio de venta</div>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border)', display: 'flex', gap: '12px', alignItems: 'center' }}>
          <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input type="radio" checked={mode === 'percent'} onChange={() => setMode('percent')} /> Porcentaje
          </label>
          <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input type="radio" checked={mode === 'fixed'} onChange={() => setMode('fixed')} /> Monto fijo
          </label>
          <CampoNumero value={value} onChange={(e) => setValue(e.target.value)} style={{ width: '120px', marginLeft: 'auto' }} />
          <div style={{ fontSize: '12px', color: 'var(--text3)' }}>Preview</div>
        </div>

        <div style={{ overflowY: 'auto', overflowX: 'auto', flex: 1, padding: '0 4px' }}>
          <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse', whiteSpace: 'nowrap' }}>
            <thead style={{ position: 'sticky', top: 0, background: 'var(--bg2)', zIndex: 1 }}>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th style={{ width: '32px', padding: '8px' }}>
                  <input type="checkbox" checked={selectedIds.size === items.length} onChange={(e) => handleToggleAll(e.target.checked)} />
                </th>
                <th style={{ textAlign: 'left', padding: '8px', fontWeight: 600 }}>Producto</th>
                <th style={{ textAlign: 'right', padding: '8px', fontWeight: 600 }}>Precio actual</th>
                <th style={{ textAlign: 'right', padding: '8px', fontWeight: 600, whiteSpace: 'nowrap' }}>Precio nuevo</th>
                <th style={{ textAlign: 'right', padding: '8px', fontWeight: 600, whiteSpace: 'nowrap' }}>Margen</th>
                <th style={{ textAlign: 'right', padding: '8px', fontWeight: 600, whiteSpace: 'nowrap' }}>Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ prod }) => {
                const old = Number(prod.precioSugUnitario || prod.costoUnitario || 0);
                const nuevo = computeNew(old);
                const diff = nuevo - old;
                const cost = Number(prod.costoUnitario || 0);
                const margenOld = cost > 0 ? ((old - cost) / cost) * 100 : 0;
                const margenNew = cost > 0 ? ((nuevo - cost) / cost) * 100 : 0;
                const checked = selectedIds.has(prod.id);
                return (
                  <tr key={prod.id} onClick={() => handleToggle(prod.id)} style={{ cursor: 'pointer', borderBottom: '1px solid var(--border)', opacity: checked ? 1 : 0.6 }}>
                    <td style={{ padding: '8px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={checked} onChange={() => handleToggle(prod.id)} />
                    </td>
                    <td style={{ padding: '8px', fontWeight: 500 }}>{prod.nombre}</td>
                    <td style={{ padding: '8px', textAlign: 'right', fontFamily: 'var(--mono)' }}>{fmt(old)}</td>
                    <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700 }}>{fmt(nuevo)}</td>
                    <td style={{ padding: '8px', textAlign: 'right', fontFamily: 'var(--mono)', whiteSpace: 'nowrap' }}>
                      <div style={{ fontSize: '12px', fontWeight: 600, color: margenNew >= margenOld ? 'var(--accent)' : 'var(--danger)' }}>{formatoNumero(margenOld, 1)}% → {formatoNumero(margenNew, 1)}%</div>
                    </td>
                    <td style={{ padding: '8px', textAlign: 'right', fontFamily: 'var(--mono)', color: diff > 0 ? 'var(--danger)' : 'var(--accent)', whiteSpace: 'nowrap' }}>{diff >= 0 ? '+' : ''}{fmt(diff)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', padding: '12px 16px', borderTop: '1px solid var(--border)' }}>
          <button className="btn btn-sm" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary btn-sm" disabled={selectedIds.size === 0} onClick={handleConfirm}>Aplicar</button>
        </div>
      </div>
    </div>
  );
}
