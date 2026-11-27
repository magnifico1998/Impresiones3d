import React, { useState, useEffect, useRef, useMemo } from 'react';
import { confirmar } from '../Dialogos';
import { useBiblioteca, useConfig, useUi, useCuenta } from '../../context/contextos';
import { comprimirImagen, subirImagenAFirebase } from '../../utils/imageCompress';
import { cupoGcode, formatoBytes, subirArchivoGcode } from '../../utils/archivosGcode';
import { useCapaModal } from '../CapaModal';
import BotonSubirImagenes from '../BotonSubirImagenes';
import { SelectorTienda } from '../SelectorTienda';
import { tiendaDe, tiendaParaAlta } from '../../utils/tiendas';

export default function ModalBibGuardar({ isOpen, onClose, presupuestoActual, onGuardado }) {
  const capaModal = useCapaModal({ onClose, activo: isOpen });
  const { bibliotecaTodos, addProducto, updateProducto } = useBiblioteca();
  const { getNewId, fmt, tiendaVista } = useConfig();
  // Tienda del producto nuevo: la de la pestaña activa (o la principal en "Todas").
  const [tiendaSel, setTiendaSel] = useState(tiendaParaAlta(tiendaVista));
  // Categorías y nombres repetidos se miran dentro de la tienda elegida.
  const biblioteca = useMemo(() => bibliotecaTodos.filter(p => tiendaDe(p) === tiendaSel), [bibliotecaTodos, tiendaSel]);
  const { showToast } = useUi();
  const { cuentaId, planContratado, suscripcion } = useCuenta();
  const [nombre, setNombre] = useState('');
  const [desc, setDesc] = useState('');
  const [descLarga, setDescLarga] = useState('');
  const [notasInternas, setNotasInternas] = useState('');
  const [cat, setCat] = useState('');
  const [subcat, setSubcat] = useState('');
  const [subsubcat, setSubsubcat] = useState('');
  const [imagenes, setImagenes] = useState([]);
  const [guardarGcode, setGuardarGcode] = useState(true);
  const [usarFoto, setUsarFoto] = useState(true); // la foto del modelo que trae el generador de jarros
  const dragIndex = useRef(null);
  const [overIndex, setOverIndex] = useState(null);

  const MAX_IMAGENES = 15;

  const uniqueCats = Array.from(new Set(biblioteca.map(b => b.cat).filter(Boolean)));
  const uniqueSubcats = Array.from(new Set(
    biblioteca.filter(b => b.cat === cat).map(b => b.subcat).filter(Boolean)
  ));
  const uniqueSubsubcats = Array.from(new Set(
    biblioteca.filter(b => b.cat === cat && b.subcat === subcat.trim()).map(b => b.subsubcat).filter(Boolean)
  ));

  useEffect(() => {
    if (isOpen && presupuestoActual) {
      setTiendaSel(tiendaParaAlta(tiendaVista));
      const nombreSug = presupuestoActual.nombreArchivo
        ? presupuestoActual.nombreArchivo.replace(/\.(3mf|gcode|gco)$/i, '').replace(/\s*→.*$/, '').trim()
        : 'Producto';
      setNombre(nombreSug);
      setDesc('');
      setDescLarga('');
      setNotasInternas('');
      setCat('');
      setSubcat('');
      setSubsubcat('');
      setImagenes([]);
      setGuardarGcode(true);
      setUsarFoto(true);
    }
    // La pestaña de tienda sólo da el valor inicial: cambiarla con el modal abierto no debe pisar lo cargado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, presupuestoActual]);

  const [subiendoImagen, setSubiendoImagen] = useState(false);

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
        setImagenes(prev => [...prev, url]);
      }
    } catch (err) {
      showToast(err.message || 'No se pudo procesar la imagen.', 'error');
    } finally {
      setSubiendoImagen(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveImagen = (idx) => {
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

  if (!isOpen || !presupuestoActual) return null;

  // Archivos que se cargaron en la Calculadora: se pueden guardar en el
  // producto (utils/archivosGcode.js) si el plan tiene espacio.
  const archivosCalc = presupuestoActual.archivosParaSubir || [];
  const cupo = cupoGcode(planContratado, suscripcion);
  const hayEspacio = cupo > 0 && (suscripcion?.gcodeBytes || 0) < cupo;
  const subirGcode = (productoId) => {
    if (!guardarGcode || !hayEspacio || !archivosCalc.length) return;
    // Sigue en segundo plano: el modal se cierra y el producto ya está guardado.
    Promise.all(archivosCalc.map((file) => subirArchivoGcode({
      cuentaId, productoId, file, impresora: presupuestoActual.impresoraNombre || ''
    })))
      .then(() => showToast('G-code subido: se está comprimiendo. Lo ves en 📄 del producto.', 'info'))
      .catch((err) => {
        console.error('No se pudo subir el G-code del producto:', err);
        showToast('El producto se guardó, pero no se pudo subir el G-code.', 'error');
      });
  };


  // La foto del modelo (de una herramienta de modelado) se sube recién al guardar y queda de imagen principal.
  const imagenesElegidas = imagenes;
  const agregarFoto = async (lista) => {
    const foto = presupuestoActual.fotoInicial;
    if (!usarFoto || !foto) return lista;
    try {
      const blob = await (await fetch(foto)).blob();
      const archivo = new File([blob], 'modelo.jpg', { type: blob.type || 'image/jpeg' });
      const { dataUrl } = await comprimirImagen(archivo, { maxWidth: 640, maxHeight: 640, maxBytes: 90 * 1024 });
      const url = await subirImagenAFirebase(dataUrl, { userId: cuentaId, fileName: archivo.name });
      return [url, ...lista].slice(0, MAX_IMAGENES);
    } catch (err) {
      console.error('No se pudo subir la foto del modelo:', err);
      showToast('No se pudo subir la foto del modelo: el producto se guarda sin ella.', 'error');
      return lista;
    }
  };

  const handleSave = async () => {
    const nameTrimmed = nombre.trim();
    if (!nameTrimmed) {
      showToast('Ingresá un nombre para el producto.', 'error');
      return;
    }

    const p = presupuestoActual;
    const imagenes = await agregarFoto(imagenesElegidas);

    const snap = {
      tiendaId: tiendaSel,
      id: getNewId(),
      nombre: nameTrimmed,
      desc: desc.trim(),
      descLarga: descLarga.trim(),
      notasInternas: notasInternas.trim(),
      cat: cat.trim() || 'General',
      subcat: subcat.trim(),
      subsubcat: subcat.trim() ? subsubcat.trim() : '',
      fechaGuardado: new Date().toLocaleDateString('es-AR'),
      costoUnitario: p.total,
      precioSugUnitario: p.precio,
      margen: p.margen,
      aplicaMargen: p.aplicaMargen || { elec: true, mant: true, mo: true, ins: true, extras: true },
      horas: p.horas,
      cantidad: p.cantidad || 1,
      impresoraNombre: p.impresoraNombre || null,
      filDetalle: p.filDetalle || [],
      
      // Calculator values
      gramos: p.gramos || 0,
      precioRollo: p.precioRollo || 0,
      watts: p.watts || 0,
      precioKwh: p.precioKwh || 0,
      moHora: p.moHora || 0,
      horasTrab: p.horasTrab || 0,
      extras: p.extras || 0,
      // Insumos tildados en la calculadora: ya vienen sumados dentro de
      // p.total (el costo unitario), pero se guarda el monto aparte para
      // que "Actualizar precios" en Biblioteca pueda reconstruir el costo
      // completo — antes el recálculo los perdía y el costo bajaba solo.
      costeIns: p.costeIns || 0,
      desperdicio: p.desperdicio || 0,
      
      // G-code data
      gcodeNombre: p.gcodeNombre || null,
      gcodeArchivos: p.gcodeArchivos || null,
      materiales: p.materiales || null,
      multiMat: p.multiMat || false,
      matData: p.matData || null,
      imagenes: imagenes,
      imagen: imagenes[0] || null
    };

    const existente = biblioteca.find(x => x.nombre.toLowerCase() === nameTrimmed.toLowerCase());

    if (existente && existente.tipo === 'reventa') {
      showToast(`"${existente.nombre}" es un producto sin impresión: elegí otro nombre o editá su costo desde la Biblioteca.`, 'error');
      return;
    }

    if (existente) {
      if (await confirmar('Se actualizan costos y datos de impresión con los valores actuales. Las imágenes y descripciones ya guardadas se conservan, salvo que hayas cargado nuevas.', { titulo: `Ya existe "${nameTrimmed}" en la biblioteca`, textoConfirmar: 'Reemplazar' })) {
        // Reemplazar actualiza el CÁLCULO (costos, horas, materiales, G-code),
        // pero lo que este modal dejó vacío no debe pisar lo ya guardado:
        // este formulario siempre arranca en blanco, así que sin este merge
        // el producto perdía sus imágenes, descripciones y categoría cada
        // vez que se lo reemplazaba desde la calculadora.
        const imagenesFinales = imagenes.length
          ? imagenes
          : (existente.imagenes?.length ? existente.imagenes : (existente.imagen ? [existente.imagen] : []));
        try {
          await updateProducto(existente.id, {
            ...snap,
            id: existente.id,
            desc: snap.desc || existente.desc || '',
            descLarga: snap.descLarga || existente.descLarga || '',
            notasInternas: snap.notasInternas || existente.notasInternas || '',
            cat: cat.trim() || existente.cat || 'General',
            subcat: snap.subcat || existente.subcat || '',
            subsubcat: snap.subsubcat || existente.subsubcat || '',
            imagenes: imagenesFinales,
            imagen: imagenesFinales[0] || ''
          });
          showToast('Producto actualizado en biblioteca.');
          subirGcode(existente.id);
          onClose();
          onGuardado?.();
        } catch (err) {
          // updateProducto ya mostró su toast de error; no cerramos el
          // modal para que el usuario no pierda lo cargado sin darse cuenta.
          console.error('Error al reemplazar el producto en biblioteca:', err);
        }
      }
    } else {
      const limite = planContratado?.limites?.productosBiblioteca;
      if (limite != null && bibliotecaTodos.length >= limite) {
        showToast(`Llegaste al máximo de ${limite} productos en biblioteca de tu plan. Borrá alguno o contratá un plan superior.`, 'error');
        return;
      }
      addProducto(snap);
      showToast('✓ Producto guardado en biblioteca.');
      subirGcode(snap.id);
      onClose();
      onGuardado?.();
    }
  };

  return (
    <div className="modal-overlay open" {...capaModal}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">Guardar en biblioteca</div>
        <div className="modal-sub">Guardá este producto para reutilizarlo en futuros pedidos.</div>

        <SelectorTienda value={tiendaSel} onChange={setTiendaSel} />

        <label className="fl">Nombre del producto</label>
        <input 
          type="text" 
          value={nombre} 
          onChange={(e) => setNombre(e.target.value)} 
          placeholder="Ej: Soporte de escritorio 15cm" 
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
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          placeholder="Ej: Soportes, Decoración, Funcional..."
          list="bib-cats-list-modal"
        />
        <datalist id="bib-cats-list-modal">
          {uniqueCats.map((category, idx) => (
            <option key={idx} value={category} />
          ))}
        </datalist>

        <label className="fl">Subcategoría (opcional)</label>
        <input
          type="text"
          value={subcat}
          onChange={(e) => setSubcat(e.target.value)}
          placeholder="Ej: Chico, Grande, Con base..."
          list="bib-subcats-list-modal"
        />
        <datalist id="bib-subcats-list-modal">
          {uniqueSubcats.map((s, idx) => (
            <option key={idx} value={s} />
          ))}
        </datalist>

        <label className="fl">Sub-subcategoría (opcional)</label>
        <input
          type="text"
          value={subsubcat}
          onChange={(e) => setSubsubcat(e.target.value)}
          placeholder="Ej: dentro de la subcategoría, para abrir más el menú de la tienda"
          list="bib-subsubcats-list-modal"
        />
        <datalist id="bib-subsubcats-list-modal">
          {uniqueSubsubcats.map((s, idx) => (
            <option key={idx} value={s} />
          ))}
        </datalist>

        <label className="fl">Imágenes del producto (la primera es la principal; con varias, arrastralas para reordenar)</label>
        {presupuestoActual.fotoInicial && (
          <label style={{ display: 'flex', gap: '10px', alignItems: 'center', margin: '8px 0', fontSize: '12px' }}>
            <input type="checkbox" checked={usarFoto} onChange={(e) => setUsarFoto(e.target.checked)} />
            <img src={presupuestoActual.fotoInicial} alt="Foto del modelo" style={{ width: '64px', height: '64px', objectFit: 'cover', borderRadius: '6px' }} />
            <span>Usar esta foto del modelo como imagen principal</span>
          </label>
        )}
        <BotonSubirImagenes alElegir={handleImageChange} deshabilitado={subiendoImagen} cantidad={imagenes.length} maximo={MAX_IMAGENES} />
        {subiendoImagen && (
          <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text2)', fontFamily: 'var(--mono)' }}>
            Optimizando imagen...
          </div>
        )}
        {imagenes.length > 0 && (
          <div style={{ marginTop: '8px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', gap: '8px' }}>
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
                  background: overIndex === idx ? 'var(--bg3)' : 'var(--bg2)',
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

        <div style={{
          background: 'var(--bg3)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: '10px 12px',
          marginTop: '12px',
          fontSize: '12px',
          color: 'var(--text2)',
          fontFamily: 'var(--mono)',
          lineHeight: '1.7'
        }}>
          <strong style={{ color: 'var(--text)' }}>
            Costo total: {fmt(presupuestoActual.total * presupuestoActual.cantidad)} · 
            Precio sugerido: {fmt(presupuestoActual.precio * presupuestoActual.cantidad)}
          </strong>
        </div>

        {archivosCalc.length > 0 && (
          <div style={{ marginTop: '12px', fontSize: '13px' }}>
            {hayEspacio ? (
              <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', cursor: 'pointer' }}>
                <input type="checkbox" checked={guardarGcode} onChange={(e) => setGuardarGcode(e.target.checked)} style={{ marginTop: '3px' }} />
                <span>
                  Guardar también {presupuestoActual.esModelo ? 'el modelo 3MF (sin laminar: se abre en tu laminador)' : archivosCalc.length === 1 ? 'el archivo' : `los ${archivosCalc.length} archivos`}{presupuestoActual.esModelo ? '' : ' G-code'} ({archivosCalc.map((f) => f.name).join(', ')}, {formatoBytes(archivosCalc.reduce((s, f) => s + f.size, 0))})
                  <span style={{ display: 'block', fontSize: '11px', color: 'var(--text3)' }}>Se guarda comprimido al máximo y lo bajás tal cual desde 📄 en el producto.</span>
                </span>
              </label>
            ) : (
              <div style={{ fontSize: '12px', color: 'var(--text3)' }}>
                {cupo > 0 ? 'No te queda espacio para guardar el G-code en tu plan.' : 'Tu plan no incluye espacio para guardar el G-code.'}
              </div>
            )}
          </div>
        )}

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleSave}>Guardar producto</button>
        </div>
      </div>
    </div>
  );
}