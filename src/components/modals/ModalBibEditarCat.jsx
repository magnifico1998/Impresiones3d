import React, { useState, useEffect, useRef } from 'react';
import { confirmar } from '../Dialogos';
import { useBiblioteca, useUi, useCuenta, useConfig } from '../../context/contextos';
import { comprimirImagen, subirImagenAFirebase, borrarImagenDeFirebase } from '../../utils/imageCompress';
import { useCapaModal } from '../CapaModal';
import BotonSubirImagenes from '../BotonSubirImagenes';
import CampoMoneda from '../CampoMoneda';
import ModalArchivosGcode from './ModalArchivosGcode';
import { escucharArchivosGcode } from '../../utils/archivosGcode';
import { esDeProducto } from '../../utils/archivosCompartidos';
import { fotoDeColor, normalizarFotosColor, ponerFotoColor } from '../../utils/fotosColor';
import { estaMarcado, marcarColor } from '../../utils/coloresProducto';

export default function ModalBibEditarCat({ isOpen, onClose, editId }) {
  const capaModal = useCapaModal({ onClose, activo: isOpen });
  const { biblioteca, updateProducto } = useBiblioteca();
  const { showToast } = useUi();
  const { cuentaId } = useCuenta();
  const { fmt, cfg } = useConfig();
  // Archivos G-code / .3mf del producto: se gestionan en ModalArchivosGcode
  // (los mismos que el botón 📄 de la tarjeta de la Biblioteca).
  const [archivosGcode, setArchivosGcode] = useState([]);
  const [gcodeAbierto, setGcodeAbierto] = useState(false);
  useEffect(() => {
    if (!isOpen || !cuentaId) return undefined;
    return escucharArchivosGcode(cuentaId, setArchivosGcode);
  }, [isOpen, cuentaId]);
  useEffect(() => {
    if (!isOpen) setGcodeAbierto(false);
  }, [isOpen]);
  const [categoria, setCategoria] = useState('');
  const [subcategoria, setSubcategoria] = useState('');
  const [subsubcategoria, setSubsubcategoria] = useState('');
  const [productName, setProductName] = useState('');
  const [desc, setDesc] = useState('');
  const [descLarga, setDescLarga] = useState('');
  const [notasInternas, setNotasInternas] = useState('');
  const [precio, setPrecio] = useState('');
  const [modoColorSecundario, setModoColorSecundario] = useState('');
  const [imagenes, setImagenes] = useState([]);
  const [fotosColor, setFotosColor] = useState([]);
  const [limitarColores, setLimitarColores] = useState(false);
  const [coloresElegidos, setColoresElegidos] = useState([]);
  const [busquedaColor, setBusquedaColor] = useState('');
  const [subiendoImagen, setSubiendoImagen] = useState(false);
  const dragIndex = useRef(null);
  const [overIndex, setOverIndex] = useState(null);
  // URLs subidas a Storage durante ESTA edición. Si alguna se quita antes
  // de guardar, hay que borrarla de Storage al Guardar igual que las
  // preexistentes (no figura en el producto guardado, así que el cálculo
  // de "quitadas" contra el producto anterior no la vería).
  const subidasSesionRef = useRef([]);

  const MAX_IMAGENES = 15;

  const uniqueCats = Array.from(new Set(biblioteca.map(b => b.cat).filter(Boolean))).sort();
  const uniqueSubcats = Array.from(new Set(
    biblioteca.filter(b => b.cat === categoria).map(b => b.subcat).filter(Boolean)
  )).sort();
  const uniqueSubsubcats = Array.from(new Set(
    biblioteca.filter(b => b.cat === categoria && b.subcat === subcategoria.trim()).map(b => b.subsubcat).filter(Boolean)
  )).sort();

  useEffect(() => {
    if (isOpen && editId !== null) {
      const prod = biblioteca.find(p => p.id === editId);
      if (prod) {
        setProductName(prod.nombre);
        setCategoria(prod.cat || '');
        setSubcategoria(prod.subcat || '');
        setSubsubcategoria(prod.subsubcat || '');
        setDesc(prod.desc || '');
        setDescLarga(prod.descLarga || '');
        setNotasInternas(prod.notasInternas || '');
        setPrecio(prod.precioSugUnitario !== undefined ? String(prod.precioSugUnitario) : '');
        // Fallback al booleano viejo (permiteColorSecundario) para productos
        // marcados antes de este cambio -- mismo criterio que
        // proyeccionCatalogoProducto en AppContext.jsx.
        setModoColorSecundario(prod.modoColorSecundario || (prod.permiteColorSecundario ? 'libre' : ''));
        setImagenes(prod.imagenes?.length ? prod.imagenes : (prod.imagen ? [prod.imagen] : []));
        setFotosColor(Array.isArray(prod.fotosColor) ? prod.fotosColor : []);
        setLimitarColores(!!prod.limitarColores);
        setColoresElegidos(Array.isArray(prod.coloresElegidos) ? prod.coloresElegidos : []);
        setBusquedaColor('');
        subidasSesionRef.current = [];
      }
    }
    // Sólo se reinicializa cuando el modal se abre o cambia el producto a
    // editar — a propósito NO depende de `biblioteca`. Antes sí dependía, y
    // como ahora `biblioteca` puede cambiar de referencia por la
    // sincronización en tiempo real con otras pestañas (o incluso por un
    // eco mal reconocido de nuestra propia escritura), cada cambio remoto
    // reiniciaba este formulario a mitad de edición — por ejemplo, borrando
    // una imagen recién elegida antes de que el usuario llegara a guardar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editId]);

  if (!isOpen || editId === null) return null;

  const handleImageChange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const disponibles = MAX_IMAGENES - imagenes.length;
    if (disponibles <= 0) {
      showToast(`Máximo ${MAX_IMAGENES} imágenes por producto.`, 'error');
      if (e.target) e.target.value = '';
      return;
    }

    const aSubir = files.slice(0, disponibles);
    setSubiendoImagen(true);
    try {
      for (const file of aSubir) {
        const { dataUrl } = await comprimirImagen(file, {
          maxWidth: 640,
          maxHeight: 640,
          maxBytes: 90 * 1024
        });
        const url = await subirImagenAFirebase(dataUrl, {
          userId: cuentaId,
          fileName: file.name
        });
        subidasSesionRef.current.push(url);
        setImagenes(prev => [...prev, url]);
      }
    } catch (err) {
      showToast(err.message || 'No se pudo procesar la imagen.', 'error');
    } finally {
      setSubiendoImagen(false);
      if (e.target) e.target.value = '';
    }
  };

  // Sólo saca la imagen de la lista local: el archivo de Storage se borra
  // recién al Guardar (ver handleSave). Antes se borraba acá mismo, y si el
  // usuario después tocaba "Cancelar", el producto — y su copia en el
  // catálogo público — quedaban apuntando a una URL ya inexistente.
  const handleRemoveImagen = async (idx) => {
    if (!(await confirmar('Se borra definitivamente al guardar los cambios.', { titulo: '¿Quitar esta imagen?', textoConfirmar: 'Quitar', peligro: true }))) return;
    setImagenes(prev => prev.filter((_, i) => i !== idx));
  };

  const moverImagen = (from, to) => {
    if (to < 0 || to >= imagenes.length || from === to) return;
    setImagenes(prev => {
      const copia = [...prev];
      const [elegida] = copia.splice(from, 1);
      copia.splice(to, 0, elegida);
      return copia;
    });
  };

  const handleHacerPrincipal = (idx) => moverImagen(idx, 0);

  const handleDragStart = (idx) => (e) => {
    dragIndex.current = idx;
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (idx) => (e) => {
    e.preventDefault();
    if (overIndex !== idx) setOverIndex(idx);
  };

  const handleDrop = (idx) => (e) => {
    e.preventDefault();
    if (dragIndex.current !== null) moverImagen(dragIndex.current, idx);
    dragIndex.current = null;
    setOverIndex(null);
  };

  const handleDragEnd = () => {
    dragIndex.current = null;
    setOverIndex(null);
  };

  const handleSave = async () => {
    const cleanCat = categoria.trim() || 'General';
    const cleanSubcat = subcategoria.trim();
    // Sin subcategoría no hay sub-subcategoría (cuelga de ella).
    const cleanSubsubcat = cleanSubcat ? subsubcategoria.trim() : '';
    const cleanName = productName.trim() || 'Sin nombre';
    const cleanDesc = desc.trim();
    const cleanDescLarga = descLarga.trim();
    const cleanNotas = notasInternas.trim();
    const cleanPrecio = parseFloat(precio) || 0;

    const prodAnterior = biblioteca.find(p => p.id === editId);
    const imagenesAnteriores = prodAnterior?.imagenes?.length ? prodAnterior.imagenes : (prodAnterior?.imagen ? [prodAnterior.imagen] : []);

    // Quedan sin referencia: las imágenes que el producto tenía y se
    // quitaron acá, más las subidas en esta sesión que después se
    // descartaron. Se borran de Storage recién DESPUÉS de que el guardado
    // en Firestore salga bien — si falla, el producto sigue apuntando a
    // esas URLs y no hay que tocarlas.
    const imagenesQuitadas = [...new Set([...imagenesAnteriores, ...subidasSesionRef.current])]
      .filter(url => url && !imagenes.includes(url));

    // BUG encontrado: Firestore rechaza la escritura ENTERA si algún campo
    // llega en `undefined` (no tiene `ignoreUndefinedProperties` habilitado
    // en la inicialización). Antes, cuando el producto no tenía imagen,
    // `imagenFinal || undefined` mandaba justamente `undefined`, así que
    // cualquier edición (nombre, categoría, precio) se caía entera aunque
    // no tuviera nada que ver con la imagen. Usamos '' en su lugar: es un
    // valor válido para Firestore y además borra correctamente el campo si
    // el usuario sacó la imagen.
    try {
      await updateProducto(editId, {
        cat: cleanCat,
        subcat: cleanSubcat,
        subsubcat: cleanSubsubcat,
        nombre: cleanName,
        desc: cleanDesc,
        descLarga: cleanDescLarga,
        notasInternas: cleanNotas,
        precioSugUnitario: cleanPrecio,
        modoColorSecundario,
        imagenes,
        imagen: imagenes[0] || '',
        // Sólo las fotos de color que apuntan a una imagen que el producto sigue teniendo.
        fotosColor: normalizarFotosColor(fotosColor, imagenes),
        limitarColores,
        coloresElegidos
      });
      for (const url of imagenesQuitadas) {
        if (url.includes('firebasestorage')) {
          await borrarImagenDeFirebase(url);
        }
      }
      showToast(`✓ Producto actualizado: ${cleanName} · ${cleanCat} · ${cleanPrecio ? fmt(cleanPrecio) : 'sin precio'}`);
      onClose();
    } catch (err) {
      // updateProducto ya muestra su propio toast de error, pero si además
      // tira acá (ej. error inesperado no contemplado), no cerramos el
      // modal para que el usuario no pierda los cambios sin darse cuenta.
      console.error("Error al guardar producto:", err);
    }
  };

  const productoEditado = biblioteca.find(p => p.id === editId);
  const cantidadGcode = archivosGcode.filter(a => esDeProducto(a, editId) && a.estado !== 'error').length;

  return (
    <>
    <div className="modal-overlay open" {...capaModal}>
      <div className="modal" style={{ maxWidth: '420px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">Editar producto</div>
        <div className="modal-sub" style={{ fontWeight: 500, color: 'var(--text)' }}>
          {productName}
        </div>

        <label className="fl">Nombre del producto</label>
        <input
          type="text"
          value={productName}
          onChange={(e) => setProductName(e.target.value)}
          placeholder="Ej: Soporte para celular, Pieza decorativa..."
        />

        <label className="fl">Precio sugerido por unidad</label>
        <CampoMoneda
          type="number"
          value={precio}
          onChange={(e) => setPrecio(e.target.value)}
          placeholder="Ej: 1200"
          min="0"
          step="0.01"
        />

        <label className="fl">Descripción / notas</label>
        <input
          type="text"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="Ej: PLA negro, 2h impresión"
        />

        <label className="fl">Descripción extendida (se muestra en el catálogo)</label>
        <textarea
          value={descLarga}
          onChange={(e) => setDescLarga(e.target.value)}
          placeholder="Detalle más largo del producto: materiales, medidas, usos..."
          rows={3}
        />

        <label className="fl">Notas internas (privadas: sólo las ves vos y tu equipo)</label>
        <textarea
          value={notasInternas}
          onChange={(e) => setNotasInternas(e.target.value)}
          placeholder="Ej: PLA negro, boquilla 0,4, relleno 15 %, 2 h por placa, sacar el soporte con cuidado…"
          rows={4}
          maxLength={2000}
        />

        <label className="fl">Categoría del producto</label>
        <input
          type="text"
          value={categoria}
          onChange={(e) => setCategoria(e.target.value)}
          placeholder="Ej: Soportes, Decoración, Funcional..."
          list="bib-edit-cats-list-modal"
        />

        <label className="fl">Subcategoría (opcional)</label>
        <input
          type="text"
          value={subcategoria}
          onChange={(e) => setSubcategoria(e.target.value)}
          placeholder="Ej: Chico, Grande, Con base..."
          list="bib-edit-subcats-list-modal"
        />
        <datalist id="bib-edit-subcats-list-modal">
          {uniqueSubcats.map((s, idx) => (
            <option key={idx} value={s} />
          ))}
        </datalist>

        <label className="fl">Sub-subcategoría (opcional)</label>
        <input
          type="text"
          value={subsubcategoria}
          onChange={(e) => setSubsubcategoria(e.target.value)}
          placeholder="Ej: dentro de la subcategoría, para abrir más el menú de la tienda"
          list="bib-edit-subsubcats-list-modal"
        />
        <datalist id="bib-edit-subsubcats-list-modal">
          {uniqueSubsubcats.map((s, idx) => (
            <option key={idx} value={s} />
          ))}
        </datalist>

        <label className="fl">Color secundario en el catálogo</label>
        <select value={modoColorSecundario} onChange={(e) => setModoColorSecundario(e.target.value)}>
          <option value="">Ninguno (un solo color)</option>
          <option value="libre">Libre (el cliente combina cualquier color marcado "Sec.")</option>
          <option value="combinaciones">Sólo combinaciones predefinidas (Configuración → Combinaciones de colores)</option>
        </select>

        <label className="fl">Imágenes del producto (la primera es la principal; con varias, arrastralas para reordenar)</label>
        <BotonSubirImagenes alElegir={handleImageChange} deshabilitado={subiendoImagen} cantidad={imagenes.length} maximo={MAX_IMAGENES} />
        {subiendoImagen && (
          <div style={{ marginTop: '10px', fontSize: '12px', color: 'var(--text2)', fontFamily: 'var(--mono)' }}>
            Optimizando imagen...
          </div>
        )}
        {imagenes.length > 0 && (
          <div style={{ marginTop: '10px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', gap: '8px' }}>
            {imagenes.map((url, idx) => (
              <div
                key={idx}
                draggable
                onDragStart={handleDragStart(idx)}
                onDragOver={handleDragOver(idx)}
                onDrop={handleDrop(idx)}
                onDragEnd={handleDragEnd}
                style={{
                  position: 'relative', borderRadius: '8px', overflow: 'hidden', cursor: 'grab',
                  background: overIndex === idx ? 'var(--bg2)' : 'var(--bg3)',
                  border: idx === 0 ? '2px solid var(--accent)' : (overIndex === idx ? '1px dashed var(--accent2)' : '1px solid var(--border)')
                }}
              >
                <img src={url} alt={`Imagen ${idx + 1}`} style={{ display: 'block', width: '100%', height: '90px', objectFit: 'contain', objectPosition: 'center' }} />
                {idx === 0 && (
                  <span style={{ position: 'absolute', top: '2px', left: '2px', fontSize: '9px', background: 'var(--accent)', color: '#0a1a12', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                    Principal
                  </span>
                )}
                <div style={{ position: 'absolute', bottom: '2px', left: '2px', display: 'flex', gap: '2px' }}>
                  <button
                    type="button"
                    onClick={() => moverImagen(idx, idx - 1)}
                    disabled={idx === 0}
                    style={{ width: '18px', height: '18px', lineHeight: '18px', textAlign: 'center', padding: 0, borderRadius: '4px', border: 'none', background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: '10px', cursor: idx === 0 ? 'default' : 'pointer', opacity: idx === 0 ? .35 : 1 }}
                    title="Mover a la izquierda"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    onClick={() => moverImagen(idx, idx + 1)}
                    disabled={idx === imagenes.length - 1}
                    style={{ width: '18px', height: '18px', lineHeight: '18px', textAlign: 'center', padding: 0, borderRadius: '4px', border: 'none', background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: '10px', cursor: idx === imagenes.length - 1 ? 'default' : 'pointer', opacity: idx === imagenes.length - 1 ? .35 : 1 }}
                    title="Mover a la derecha"
                  >
                    ▶
                  </button>
                </div>
                {idx !== 0 && (
                  <button
                    type="button"
                    onClick={() => handleHacerPrincipal(idx)}
                    style={{ position: 'absolute', top: '2px', right: '22px', width: '18px', height: '18px', lineHeight: '18px', textAlign: 'center', padding: 0, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: '11px', cursor: 'pointer' }}
                    title="Marcar como principal"
                  >
                    ⭐
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleRemoveImagen(idx)}
                  style={{ position: 'absolute', top: '2px', right: '2px', width: '18px', height: '18px', lineHeight: '18px', textAlign: 'center', padding: 0, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: '11px', cursor: 'pointer' }}
                  title="Quitar imagen"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
        {(cfg.colores || []).length > 0 && (
          <details style={{ marginTop: '10px' }}>
            <summary style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>
              Colores y fotos (opcional)
              {limitarColores && coloresElegidos.length ? ` · solo ${coloresElegidos.length} color${coloresElegidos.length !== 1 ? 'es' : ''}` : ''}
              {fotosColor.length ? ` · ${fotosColor.length} foto${fotosColor.length !== 1 ? 's' : ''} asignada${fotosColor.length !== 1 ? 's' : ''}` : ''}
            </summary>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', margin: '8px 0 2px' }}>
              <input type="checkbox" checked={limitarColores} onChange={(e) => setLimitarColores(e.target.checked)} />
              Mostrar en el catálogo sólo los colores marcados
            </label>
            <div style={{ fontSize: '11px', color: 'var(--text3)', margin: '2px 0 6px' }}>
              Marcá los colores que tiene este producto: en el catálogo y la tienda se ofrecen sólo esos, tengan foto o no. Sin ninguno marcado se ofrecen todos.
              {imagenes.length > 1 && ' Además podés asignarle a cada color una de las fotos: al elegirlo se muestra esa.'}
            </div>
            <input
              type="text"
              placeholder="Buscar color…"
              value={busquedaColor}
              onChange={(e) => setBusquedaColor(e.target.value)}
              style={{ marginBottom: '6px', fontSize: '12px', padding: '5px 8px' }}
            />
            <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
              {(modoColorSecundario === 'combinaciones'
                ? (cfg.combinacionesColores || []).map((c) => ({ color: c.color, colorSecundario: c.colorSecundario }))
                : (cfg.colores || []).map((c) => ({ color: c.nombre, colorSecundario: '' }))
              )
                .filter((c) => !busquedaColor.trim() || [c.color, c.colorSecundario].join(' ').toLowerCase().includes(busquedaColor.trim().toLowerCase()))
                .map((c) => {
                  const actual = fotoDeColor(fotosColor, c.color, c.colorSecundario);
                  const exacta = fotosColor.find((f) => f.color === c.color && (f.colorSecundario || '') === (c.colorSecundario || ''))?.imagen || '';
                  const marcado = estaMarcado(coloresElegidos, c.color, c.colorSecundario);
                  return (
                    <div key={`${c.color}|${c.colorSecundario}`} style={{ display: 'grid', gridTemplateColumns: imagenes.length > 1 ? '20px 1fr 1fr 34px' : '20px 1fr', gap: '6px', alignItems: 'center', marginBottom: '4px', opacity: limitarColores && coloresElegidos.length && !marcado ? 0.55 : 1 }}>
                      <input type="checkbox" checked={marcado} onChange={(e) => setColoresElegidos(prev => marcarColor(prev, c.color, c.colorSecundario, e.target.checked))} title="Disponible en este producto" />
                      <span style={{ fontSize: '12px' }}>{[c.color, c.colorSecundario].filter(Boolean).join(' + ')}</span>
                      {imagenes.length > 1 && (
                        <select value={exacta} onChange={(e) => setFotosColor(prev => ponerFotoColor(prev, c.color, c.colorSecundario, e.target.value))} style={{ fontSize: '12px', padding: '4px' }}>
                          <option value="">Foto principal</option>
                          {imagenes.map((url, i) => <option key={url} value={url}>Foto {i + 1}</option>)}
                        </select>
                      )}
                      {imagenes.length > 1 && (actual ? <img src={actual} alt="" style={{ width: '34px', height: '34px', objectFit: 'cover', borderRadius: '6px' }} /> : <span />)}
                    </div>
                  );
                })}
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
              <button type="button" className="btn btn-sm" onClick={() => setColoresElegidos([])}>Desmarcar todos</button>
            </div>
          </details>
        )}
        <datalist id="bib-edit-cats-list-modal">
          {uniqueCats.map((catName, idx) => (
            <option key={idx} value={catName} />
          ))}
        </datalist>

        <label className="fl">Archivos G-code / .3mf para imprimir</label>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={() => setGcodeAbierto(true)} disabled={!productoEditado}>
            📄 Gestionar archivos{cantidadGcode ? ` (${cantidadGcode})` : ''}
          </button>
          <span style={{ fontSize: '12px', color: 'var(--text3)' }}>
            Se guardan al instante, sin tocar "Guardar cambios".
          </span>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleSave}>Guardar cambios</button>
        </div>
      </div>
    </div>
    {gcodeAbierto && productoEditado && (
      <ModalArchivosGcode producto={productoEditado} archivos={archivosGcode} onClose={() => setGcodeAbierto(false)} />
    )}
    </>
  );
}
