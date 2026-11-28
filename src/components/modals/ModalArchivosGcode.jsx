import React, { useRef, useState } from 'react';
import { useCuenta, useConfig, useUi, useBiblioteca } from '../../context/contextos';
import { confirmar } from '../Dialogos';
import {
  EXTENSIONES_GCODE, cambiarImpresoraGcode, compartirArchivoGcode, cupoGcode, descargarArchivoGcode,
  esArchivoGcode, formatoBytes, quitarArchivoDeProducto, subirArchivoGcode
} from '../../utils/archivosGcode';
import { archivosDe, esDeProducto, productosDeArchivo } from '../../utils/archivosCompartidos';
import { SelectorArchivoGuardado, SelectorProductos, ArchivosRepetidos } from '../ArchivosCompartidos';
import { PanelEnvio, ListaEnvios } from '../EnvioImpresora';
import InsigniaArchivo from '../InsigniaArchivo';
import { useCapaModal } from '../CapaModal';

// Archivos G-code de un producto de la Biblioteca (utils/archivosGcode.js):
// se suben, se comprimen al máximo en el servidor y se bajan con su nombre
// original. Cada uno va con la impresora para la que se laminó.
//   archivos: las fichas de la cuenta (las escucha BibliotecaPage).

const ESTADO = {
  subiendo: { texto: 'Subiendo…', color: 'var(--text3)' },
  listo: { texto: 'Guardado', color: 'var(--accent)' },
  error: { texto: 'No se guardó', color: 'var(--danger)' }
};

export default function ModalArchivosGcode({ producto, archivos, onClose }) {
  const { cuentaId, planContratado, suscripcion, isAdmin } = useCuenta();
  const { cfg } = useConfig();
  const { showToast } = useUi();
  // Esc cierra sólo este modal cuando se abre encima de otro (Editar producto).
  useCapaModal({ onClose, activo: !!producto });
  const [impresora, setImpresora] = useState(producto?.impresoraNombre || '');
  const [subiendo, setSubiendo] = useState(null); // { nombre, progreso }
  const [bajando, setBajando] = useState(null);
  const inputRef = useRef(null);

  // Archivo que se está por mandar a una impresora (PanelEnvio, con el conector).
  const [mandando, setMandando] = useState(null);
  // Compartir archivos entre productos: elegir uno ya guardado, o elegir en qué productos usar uno.
  const [eligiendoGuardado, setEligiendoGuardado] = useState(false);
  const [compartiendoId, setCompartiendoId] = useState(null);
  const { bibliotecaTodos } = useBiblioteca();

  if (!producto) return null;

  // Cuántos de los productos que lo usan siguen existiendo (para avisar que es compartido).
  const idsDeBiblioteca = new Set(bibliotecaTodos.map((p) => String(p.id)));
  const usadoEn = (a) => productosDeArchivo(a).filter((id) => idsDeBiblioteca.has(id));
  const compartiendo = archivos.find((a) => a.id === compartiendoId) || null;
  const propios = archivosDe(producto.id, archivos)
    .sort((a, b) => (b.creadoEl?.toMillis?.() || 0) - (a.creadoEl?.toMillis?.() || 0));
  const cupo = cupoGcode(planContratado, suscripcion);
  const usado = suscripcion?.gcodeBytes || 0;
  const soloLectura = ['lectura', 'suspendida'].includes(suscripcion?.estado) && !isAdmin;
  const puedeSubir = cupo > 0 && usado < cupo && !soloLectura && !subiendo;
  const impresoras = (cfg.impresoras || []).map((i) => i.nombre).filter(Boolean);

  const subir = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of files) {
      if (!esArchivoGcode(file.name)) {
        showToast(`${file.name}: sólo se aceptan archivos .gcode, .gco o .3mf.`, 'error');
        continue;
      }
      if (file.size > 300 * 1024 * 1024) {
        showToast(`${file.name} pesa más de 300 MB.`, 'error');
        continue;
      }
      setSubiendo({ nombre: file.name, progreso: 0 });
      try {
        const { compartido } = await subirArchivoGcode({
          cuentaId, productoId: producto.id, file, impresora,
          alProgreso: (p) => setSubiendo({ nombre: file.name, progreso: p })
        });
        if (compartido) showToast(`${file.name} ya estaba guardado${compartido.nombre === file.name ? '' : ` como "${compartido.nombre}"`}: se usa el mismo archivo, sin ocupar más espacio.`, 'info', 6000);
      } catch (err) {
        console.error('No se pudo subir el G-code:', err);
        showToast(`No se pudo subir ${file.name}.`, 'error');
      }
    }
    setSubiendo(null);
  };

  const bajar = async (a) => {
    setBajando(a.id);
    try {
      await descargarArchivoGcode(cuentaId, a);
    } catch (err) {
      console.error('No se pudo bajar el G-code:', err);
      showToast('No se pudo bajar el archivo.', 'error');
    } finally {
      setBajando(null);
    }
  };

  const borrar = async (a) => {
    const original = archivos.find((x) => x.id === a.id) || a;
    const otros = usadoEn(original).filter((id) => id !== String(producto.id)).length;
    const ok = otros
      ? await confirmar(`"${a.nombre}" se deja de usar en este producto. Sigue guardado porque lo usa${otros === 1 ? ' otro producto' : `n otros ${otros} productos`}.`, { titulo: '¿Quitar el archivo de este producto?', textoConfirmar: 'Quitar' })
      : await confirmar(`Se borra "${a.nombre}" y se libera su espacio.`, { titulo: '¿Borrar el archivo?', textoConfirmar: 'Borrar', peligro: true });
    if (!ok) return;
    try {
      // Los productos que ya no existen no cuentan: si no queda ninguno, el archivo se borra.
      await quitarArchivoDeProducto(cuentaId, { ...original, productoIds: usadoEn(original).length ? usadoEn(original) : [String(producto.id)] }, producto.id);
    } catch (err) {
      console.error('No se pudo borrar el G-code:', err);
      showToast('No se pudo borrar el archivo.', 'error');
    }
  };

  const usarGuardado = async (a) => {
    try {
      await compartirArchivoGcode(cuentaId, a, [producto.id]);
      showToast(`✓ "${a.nombre}" ahora también es de este producto.`);
    } catch (err) {
      console.error('No se pudo compartir el archivo:', err);
      showToast('No se pudo usar el archivo en este producto.', 'error');
    }
  };

  const compartirCon = async (a, productoIds) => {
    try {
      await compartirArchivoGcode(cuentaId, a, productoIds);
      showToast(`✓ "${a.nombre}" se usa ahora en ${productoIds.length} producto${productoIds.length === 1 ? '' : 's'} más.`);
      setCompartiendoId(null);
    } catch (err) {
      console.error('No se pudo compartir el archivo:', err);
      showToast('No se pudo compartir el archivo.', 'error');
    }
  };

  const cambiarImpresora = async (a, valor) => {
    try {
      await cambiarImpresoraGcode(cuentaId, a.id, valor);
    } catch (err) {
      console.error('No se pudo cambiar la impresora del G-code:', err);
      showToast('No se pudo cambiar la impresora.', 'error');
    }
  };

  return (
    <div className="modal-overlay open" onClick={onClose}>
      <div className="modal modal-wide" style={{ maxWidth: '980px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">Archivos G-code · {producto.nombre}</div>
        <div className="modal-sub" style={{ fontSize: '12px', color: 'var(--text2)', marginBottom: '14px' }}>
          El archivo laminado listo para imprimir (.gcode, o el .gcode.3mf de Bambu Studio). Se guarda comprimido al máximo y lo bajás tal cual lo subiste.
        </div>

        {/* Espacio del plan */}
        <div style={{ fontSize: '12px', color: 'var(--text2)', marginBottom: '14px' }}>
          {cupo > 0
            ? <>Espacio usado: <b style={{ fontFamily: 'var(--mono)' }}>{formatoBytes(usado)}</b> de {formatoBytes(cupo)}{usado >= cupo && <span style={{ color: 'var(--danger)' }}> · no te queda espacio</span>}</>
            : suscripcion?.planId && !planContratado
              // El plan está asignado pero la app no lo pudo leer (caché viejo, sin
              // conexión): no es que el plan no tenga espacio, y se distingue para soporte.
              ? <span style={{ color: 'var(--warn)' }}>No se pudo cargar tu plan, así que no se sabe cuánto espacio tenés. Recargá la página (Ctrl + Shift + R); si sigue igual, avisanos.</span>
              : <span style={{ color: 'var(--warn)' }}>Tu plan no incluye espacio para archivos G-code{planContratado?.nombre ? ` (plan ${planContratado.nombre}: 0 GB)` : ''}.</span>}
        </div>

        {!soloLectura && cupo > 0 && (
          <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '16px' }}>
            <div style={{ minWidth: '200px' }}>
              <label className="fl" style={{ marginTop: 0 }}>Impresora para la que se laminó</label>
              <select value={impresora} onChange={(e) => setImpresora(e.target.value)}>
                <option value="">— Sin especificar —</option>
                {impresoras.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <input ref={inputRef} type="file" accept={EXTENSIONES_GCODE} multiple style={{ display: 'none' }} onChange={subir} />
            <button className="btn btn-primary" disabled={!puedeSubir} onClick={() => inputRef.current?.click()}>
              {subiendo ? `Subiendo ${Math.round(subiendo.progreso * 100)}%…` : '+ Subir archivo'}
            </button>
          </div>
        )}

        {!soloLectura && (
          <div style={{ marginBottom: '14px' }}>
            <button className="btn btn-sm" onClick={() => setEligiendoGuardado((v) => !v)}>
              {eligiendoGuardado ? 'Cerrar la lista' : 'Usar un archivo ya subido'}
            </button>
            <span style={{ fontSize: '11px', color: 'var(--text3)', marginLeft: '8px' }}>Comparte el archivo de otro producto, sin ocupar más espacio.</span>
            {eligiendoGuardado && (
              <SelectorArchivoGuardado
                archivos={archivos.filter((a) => a.estado === 'listo' && !esDeProducto(a, producto.id))}
                productos={bibliotecaTodos}
                onUsar={usarGuardado}
              />
            )}
          </div>
        )}

        {propios.length === 0 && !subiendo && (
          <div style={{ fontSize: '13px', color: 'var(--text3)' }}>Este producto todavía no tiene archivos.</div>
        )}

        {propios.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Archivo</th>
                  <th>Impresora</th>
                  <th style={{ textAlign: 'right' }}>Tamaño</th>
                  <th>Estado</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {propios.map((a) => {
                  const est = ESTADO[a.estado] || ESTADO.subiendo;
                  const procesando = a.estado === 'subiendo' && !(subiendo && subiendo.nombre === a.nombre);
                  return (
                    <tr key={a.id}>
                      <td style={{ wordBreak: 'break-word' }}>
                        <InsigniaArchivo archivo={a} /> {a.nombre}
                        {usadoEn(archivos.find((x) => x.id === a.id) || a).length > 1 && (
                          <div
                            style={{ fontSize: '11px', color: 'var(--accent)', marginTop: '2px' }}
                            title={bibliotecaTodos.filter((p) => esDeProducto(archivos.find((x) => x.id === a.id), p.id)).map((p) => p.nombre).join(', ')}
                          >
                            Compartido por {usadoEn(archivos.find((x) => x.id === a.id) || a).length} productos
                          </div>
                        )}
                      </td>
                      <td>
                        <select
                          value={a.impresora || ''}
                          disabled={soloLectura}
                          onChange={(e) => cambiarImpresora(a, e.target.value)}
                          style={{ fontSize: '12px', minWidth: '130px' }}
                        >
                          <option value="">—</option>
                          {impresoras.map((n) => <option key={n} value={n}>{n}</option>)}
                          {a.impresora && !impresoras.includes(a.impresora) && <option value={a.impresora}>{a.impresora}</option>}
                        </select>
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--mono)', fontSize: '12px', whiteSpace: 'nowrap' }}>
                        {a.estado === 'listo'
                          ? <span title={`Original: ${formatoBytes(a.bytesOriginal)} · guardado: ${formatoBytes(a.bytes)}`}>{formatoBytes(a.bytesOriginal)} → {formatoBytes(a.bytes)}</span>
                          : formatoBytes(a.bytesOriginal)}
                      </td>
                      <td style={{ fontSize: '12px', color: est.color }}>
                        {procesando ? 'Comprimiendo…' : est.texto}
                        {a.estado === 'error' && a.motivo && <div style={{ color: 'var(--text2)' }}>{a.motivo}</div>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {a.estado === 'listo' && (
                          <button className="btn btn-sm" disabled={bajando === a.id} onClick={() => bajar(a)}>
                            {bajando === a.id ? 'Preparando…' : 'Bajar'}
                          </button>
                        )}
                        {a.estado === 'listo' && !soloLectura && (
                          <button className="btn btn-sm" style={{ marginLeft: '6px' }} title="Mandar este archivo a una impresora (con el conector)" onClick={() => setMandando(a)}>🖨 Mandar</button>
                        )}
                        {a.estado === 'listo' && !soloLectura && (
                          <button className="btn btn-sm" style={{ marginLeft: '6px' }} title="Usar este mismo archivo en otros productos" onClick={() => setCompartiendoId(a.id)}>Compartir</button>
                        )}
                        {!soloLectura && (
                          <button className="btn btn-danger btn-sm" style={{ marginLeft: '6px' }} onClick={() => borrar(a)} title="Quitar de este producto">✕</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {compartiendo && (
          <SelectorProductos
            key={compartiendo.id}
            archivo={compartiendo}
            productos={bibliotecaTodos.filter((p) => !esDeProducto(compartiendo, p.id))}
            onCompartir={(ids) => compartirCon(compartiendo, ids)}
            onCancelar={() => setCompartiendoId(null)}
          />
        )}

        {!soloLectura && <ArchivosRepetidos archivos={archivos} />}

        {mandando && (
          <div style={{ marginTop: '16px' }}>
            <PanelEnvio archivos={[mandando]} archivoInicialId={mandando.id} alTerminar={() => setMandando(null)} />
          </div>
        )}

        <ListaEnvios productoId={producto.id} soloLectura={soloLectura} />

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
