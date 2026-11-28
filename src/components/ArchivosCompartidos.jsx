import React, { useState } from 'react';
import { useCuenta, useUi } from '../context/contextos';
import { confirmar } from './Dialogos';
import { buscarRepetidos, formatoBytes, unificarRepetidos } from '../utils/archivosGcode';
import { candidatosRepetidos, esDeProducto } from '../utils/archivosCompartidos';
import { archivosConEnvioEnCurso } from '../utils/impresionDirecta';
import InsigniaArchivo from './InsigniaArchivo';

// Piezas del modal de archivos G-code (modals/ModalArchivosGcode.jsx) para usar un mismo archivo en varios productos.

const caja = { border: '1px solid var(--border)', borderRadius: 'var(--radius)', marginTop: '8px' };
const fila = { display: 'flex', alignItems: 'center', gap: '10px', padding: '7px 12px', borderBottom: '1px solid var(--border)', fontSize: '12px' };
const coincide = (texto, q) => !q || String(texto || '').toLowerCase().includes(q);

// Archivos de otros productos, para usarlos también en este. Se busca por nombre del archivo o de sus productos.
export function SelectorArchivoGuardado({ archivos, productos, onUsar }) {
  const [busqueda, setBusqueda] = useState('');
  const q = busqueda.trim().toLowerCase();
  const lista = archivos
    .map((a) => ({ archivo: a, usan: productos.filter((p) => esDeProducto(a, p.id)).map((p) => p.nombre).join(', ') }))
    .filter(({ archivo, usan }) => coincide(archivo.nombre, q) || coincide(usan, q))
    .sort((a, b) => (a.archivo.nombre || '').localeCompare(b.archivo.nombre || '', 'es'));

  return (
    <div style={caja}>
      <div style={{ padding: '8px 12px' }}>
        <input type="text" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por archivo o producto..." />
      </div>
      <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
        {!lista.length ? (
          <div className="empty" style={{ padding: '14px' }}>{archivos.length ? 'Ningún archivo coincide.' : 'No hay archivos de otros productos para usar.'}</div>
        ) : lista.map(({ archivo, usan }) => (
          <div key={archivo.id} style={fila}>
            <div style={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>
              <InsigniaArchivo archivo={archivo} /> {archivo.nombre}
              <div style={{ color: 'var(--text3)' }}>
                {[archivo.impresora, formatoBytes(archivo.bytesOriginal), usan && `de ${usan}`].filter(Boolean).join(' · ')}
              </div>
            </div>
            <button className="btn btn-sm btn-primary" onClick={() => onUsar(archivo)}>Usar</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// Elegir en qué otros productos usar un archivo.
export function SelectorProductos({ archivo, productos, onCompartir, onCancelar }) {
  const [busqueda, setBusqueda] = useState('');
  const [elegidos, setElegidos] = useState(() => new Set());
  const q = busqueda.trim().toLowerCase();
  const visibles = productos
    .filter((p) => coincide(p.nombre, q) || coincide(p.cat, q) || coincide(p.subcat, q))
    .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
  const todos = visibles.length > 0 && visibles.every((p) => elegidos.has(p.id));
  const alternar = (ids, marcar) => setElegidos((prev) => {
    const sig = new Set(prev);
    ids.forEach((id) => (marcar ? sig.add(id) : sig.delete(id)));
    return sig;
  });

  return (
    <div style={{ ...caja, marginTop: '14px', borderColor: 'var(--accent)' }}>
      <div style={{ padding: '10px 12px' }}>
        <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px', wordBreak: 'break-word' }}>Usar "{archivo.nombre}" también en…</div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input type="text" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por producto o categoría..." style={{ flex: 1, minWidth: '180px' }} />
          <button className="btn btn-sm" disabled={!visibles.length} onClick={() => alternar(visibles.map((p) => p.id), !todos)}>
            {todos ? 'Quitar la selección' : 'Elegir todos los que se ven'}
          </button>
        </div>
      </div>
      <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
        {!visibles.length ? (
          <div className="empty" style={{ padding: '14px' }}>No hay productos para elegir.</div>
        ) : visibles.map((p) => (
          <label key={p.id} style={{ ...fila, cursor: 'pointer' }}>
            <input type="checkbox" checked={elegidos.has(p.id)} onChange={(e) => alternar([p.id], e.target.checked)} />
            <span>{p.nombre}{p.cat ? <span style={{ color: 'var(--text3)' }}> · {p.cat}</span> : null}</span>
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', padding: '10px 12px' }}>
        <button className="btn btn-sm" onClick={onCancelar}>Cancelar</button>
        <button className="btn btn-sm btn-primary" disabled={!elegidos.size} onClick={() => onCompartir([...elegidos])}>
          Compartir con {elegidos.size} producto{elegidos.size === 1 ? '' : 's'}
        </button>
      </div>
    </div>
  );
}

// Junta las copias de un mismo archivo que se subieron por separado. Sólo aparece si hay archivos que pesan igual.
export function ArchivosRepetidos({ archivos }) {
  const { cuentaId } = useCuenta();
  const { showToast } = useUi();
  const [estado, setEstado] = useState(''); // texto del paso en curso; vacío = quieto
  if (!estado && !candidatosRepetidos(archivos).length) return null;

  const buscar = async () => {
    setEstado('Comparando…');
    try {
      const planes = await buscarRepetidos(cuentaId, archivos, await archivosConEnvioEnCurso(cuentaId), (n, total) => setEstado(`Comparando ${n} de ${total}…`));
      if (!planes.length) {
        showToast('No hay archivos repetidos: los que pesan igual tienen contenidos distintos.', 'info', 6000);
        return;
      }
      const copias = planes.reduce((s, p) => s + p.borrar.length, 0);
      const bytes = planes.reduce((s, p) => s + p.bytes, 0);
      const nombres = planes.slice(0, 5).map((p) => `"${p.conservar.nombre}"`).join(', ') + (planes.length > 5 ? ` y ${planes.length - 5} más` : '');
      const ok = await confirmar(
        `Hay ${copias} copia${copias === 1 ? '' : 's'} de más (${nombres}). Los productos pasan a compartir una sola copia, con la impresora de la que queda, y liberás ${formatoBytes(bytes)}.`,
        { titulo: '¿Unificar los archivos repetidos?', textoConfirmar: 'Unificar' }
      );
      if (!ok) return;
      setEstado('Unificando…');
      await unificarRepetidos(cuentaId, planes);
      showToast(`✓ Listo: liberaste ${formatoBytes(bytes)}.`, 'success', 5000);
    } catch (e) {
      console.error('No se pudieron unificar los archivos repetidos:', e);
      showToast('No se pudo terminar. Ningún producto se quedó sin su archivo: probá de nuevo.', 'error', 7000);
    } finally {
      setEstado('');
    }
  };

  return (
    <div style={{ marginTop: '14px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
      <button className="btn btn-sm" disabled={!!estado} onClick={buscar}>{estado || 'Buscar archivos repetidos'}</button>
      <span style={{ fontSize: '11px', color: 'var(--text3)' }}>En toda la biblioteca: deja una sola copia de cada archivo y libera espacio.</span>
    </div>
  );
}
