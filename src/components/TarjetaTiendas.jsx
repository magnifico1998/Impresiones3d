import React, { useRef, useState } from 'react';
import { deleteDoc, doc } from 'firebase/firestore';
import { db } from '../firebase';
import { useConfig, useCuenta, useUi, usePedidos, usePresupuestos, useBiblioteca, useClientes } from '../context/contextos';
import { comprimirImagen, subirImagenAFirebase } from '../utils/imageCompress';
import { confirmar } from './Dialogos';
import ModalMoverATienda from './modals/ModalMoverATienda';
import { MAX_TIENDAS, TIENDA_SEGUNDA, catalogoIdDe, tiendaDe } from '../utils/tiendas';

// Configuración de las tiendas de la cuenta: una segunda tienda con sus propios
// datos de contacto y marca (nombre, logo, teléfono, email, redes) y su propio
// catálogo web. La tienda principal usa los datos de las tarjetas de arriba
// (Logo, Datos generales, Contacto). El CUIT, la dirección fiscal, el país, los
// colores, las impresoras y la facturación son de la cuenta y se comparten.
export default function TarjetaTiendas() {
  const { cfg, setCfg, empresa } = useConfig();
  const { cuentaId, esMiembro } = useCuenta();
  const { showToast } = useUi();
  const { pedidosTodos } = usePedidos();
  const { presupuestosTodos } = usePresupuestos();
  const { bibliotecaTodos } = useBiblioteca();
  const { clientesTodos } = useClientes();
  const fileRef = useRef(null);
  const [nombreNueva, setNombreNueva] = useState('');
  const [subiendoLogo, setSubiendoLogo] = useState(false);
  const [moverAbierto, setMoverAbierto] = useState(false);

  const segunda = (cfg.tiendas || []).find((t) => t.id === TIENDA_SEGUNDA) || null;
  const puedeAgregar = !segunda && (cfg.tiendas || []).length < MAX_TIENDAS - 1;

  const cambiarSegunda = (parcial) => setCfg((prev) => ({
    ...prev,
    tiendas: (prev.tiendas || []).map((t) => (t.id === TIENDA_SEGUNDA ? { ...t, ...parcial } : t))
  }));

  const agregar = () => {
    const nombre = nombreNueva.trim();
    if (!nombre) {
      showToast('Escribí el nombre de la tienda.', 'error');
      return;
    }
    setCfg((prev) => ({ ...prev, tiendas: [...(prev.tiendas || []), { id: TIENDA_SEGUNDA, nombre }] }));
    setNombreNueva('');
    showToast(`✓ Tienda "${nombre}" creada. Ahora Pedidos, Presupuestos, Clientes, Biblioteca y Catálogo web tienen una pestaña por tienda.`, 'success', 6000);
  };

  const subirLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubiendoLogo(true);
    try {
      const { dataUrl } = await comprimirImagen(file, { maxWidth: 300, maxHeight: 300, maxBytes: 80 * 1024 });
      const url = await subirImagenAFirebase(dataUrl, { userId: cuentaId, fileName: `logo-${segunda?.nombre || 'tienda2'}.jpg` });
      cambiarSegunda({ logo: url });
      showToast('Logo subido con éxito');
    } catch (err) {
      showToast(err.message || 'No se pudo procesar el logo.', 'error');
    } finally {
      setSubiendoLogo(false);
      if (e.target) e.target.value = '';
    }
  };

  // Una tienda sólo se quita si no tiene nada cargado: no se borran pedidos ni clientes por el costado.
  const cargados = segunda
    ? {
        pedidos: pedidosTodos.filter((d) => tiendaDe(d) === segunda.id).length,
        presupuestos: presupuestosTodos.filter((d) => tiendaDe(d) === segunda.id).length,
        productos: bibliotecaTodos.filter((d) => tiendaDe(d) === segunda.id).length,
        clientes: clientesTodos.filter((d) => tiendaDe(d) === segunda.id).length
      }
    : null;
  const tieneDatos = cargados && Object.values(cargados).some((n) => n > 0);

  const quitar = async () => {
    if (!(await confirmar(`Se quita la tienda "${segunda.nombre}" y su catálogo web deja de estar disponible.`, { titulo: '¿Quitar la tienda?', textoConfirmar: 'Quitar tienda', peligro: true }))) return;
    try {
      await deleteDoc(doc(db, 'catalogoTiendas', catalogoIdDe(cuentaId, segunda.id)));
    } catch (err) {
      console.warn('No se pudo borrar el catálogo de la tienda:', err);
    }
    setCfg((prev) => ({ ...prev, tiendas: (prev.tiendas || []).filter((t) => t.id !== TIENDA_SEGUNDA) }));
    showToast('Tienda quitada.', 'info');
  };

  return (
    <div className="card">
      <div className="card-title">Tiendas</div>
      <div style={{ fontSize: '12px', color: 'var(--text3)', marginBottom: '12px', lineHeight: 1.5 }}>
        Podés manejar hasta {MAX_TIENDAS} emprendimientos desde la misma cuenta. Cada tienda tiene sus propios pedidos,
        presupuestos, clientes, biblioteca y catálogo web. Las impresoras, los tiempos estimados, las compras, el inventario,
        la facturación, los colores y el equipo se comparten.
      </div>

      <div style={{ fontSize: '13px', marginBottom: '10px' }}>
        <strong>{empresa.nombre || 'Tienda principal'}</strong>
        <span style={{ color: 'var(--text3)' }}> · tienda principal: se configura con las tarjetas Logo, Datos generales y Contacto.</span>
      </div>

      {segunda ? (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '10px' }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '10px', background: 'var(--bg3)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
              {segunda.logo
                ? <img src={segunda.logo} alt="Logo de la tienda" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                : <span style={{ fontSize: '11px', color: 'var(--text3)' }}>Sin logo</span>}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={subiendoLogo}>
                {subiendoLogo ? 'Optimizando...' : 'Subir logo'}
              </button>
              {segunda.logo && <button className="btn btn-danger btn-sm" onClick={() => cambiarSegunda({ logo: '' })}>Quitar</button>}
            </div>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={subirLogo} />
          </div>

          <div className="campo-linea">
            <label className="fl" htmlFor="tienda2-nombre">Nombre de la tienda</label>
            <input type="text" id="tienda2-nombre" value={segunda.nombre || ''} onChange={(e) => cambiarSegunda({ nombre: e.target.value })} />
          </div>
          <div className="campo-linea">
            <label className="fl" htmlFor="tienda2-telefono">Teléfono / WhatsApp</label>
            <input type="text" id="tienda2-telefono" value={segunda.telefono || ''} onChange={(e) => cambiarSegunda({ telefono: e.target.value })} />
          </div>
          <div className="campo-linea">
            <label className="fl" htmlFor="tienda2-email">Email</label>
            <input type="text" id="tienda2-email" value={segunda.email || ''} placeholder={empresa.email || ''} onChange={(e) => cambiarSegunda({ email: e.target.value })} />
          </div>
          <div className="campo-linea">
            <label className="fl" htmlFor="tienda2-facebook">Facebook</label>
            <input type="text" id="tienda2-facebook" value={segunda.facebook || ''} onChange={(e) => cambiarSegunda({ facebook: e.target.value })} />
          </div>
          <div className="campo-linea">
            <label className="fl" htmlFor="tienda2-instagram">Instagram</label>
            <input type="text" id="tienda2-instagram" value={segunda.instagram || ''} onChange={(e) => cambiarSegunda({ instagram: e.target.value })} />
          </div>
          <div className="campo-ayuda">
            Estos datos salen en los PDF de los presupuestos y pedidos de esta tienda y en su catálogo web. Lo que dejes vacío
            (por ejemplo el email) toma el de la tienda principal. El CUIT, la dirección fiscal y los datos bancarios son los de la cuenta.
          </div>

          <div style={{ marginTop: '12px', borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
            <div style={{ fontSize: '13px', fontWeight: 600 }}>Mover productos entre tiendas</div>
            <div style={{ fontSize: '12px', color: 'var(--text3)', margin: '2px 0 8px', lineHeight: 1.5 }}>
              Si ya tenías productos, pedidos y clientes cargados, pasalos a la otra tienda: los productos van con su stock y su
              catálogo, y se llevan los pedidos, presupuestos y clientes que dependen de ellos.
            </div>
            <button className="btn btn-sm" onClick={() => setMoverAbierto(true)}>Mover a otra tienda</button>
          </div>
          {moverAbierto && <ModalMoverATienda onClose={() => setMoverAbierto(false)} />}

          {!esMiembro && (
            <div style={{ marginTop: '12px' }}>
              <button className="btn btn-danger btn-sm" onClick={quitar} disabled={tieneDatos}
                title={tieneDatos ? 'No se puede quitar una tienda que tiene pedidos, presupuestos, clientes o productos cargados' : ''}>
                Quitar tienda
              </button>
              {tieneDatos && (
                <span style={{ fontSize: '11px', color: 'var(--text3)', marginLeft: '8px' }}>
                  Tiene {cargados.pedidos} pedidos, {cargados.presupuestos} presupuestos, {cargados.clientes} clientes y {cargados.productos} productos.
                </span>
              )}
            </div>
          )}
        </div>
      ) : puedeAgregar && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
          <label className="fl" htmlFor="tienda-nueva">Agregar una segunda tienda</label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input type="text" id="tienda-nueva" value={nombreNueva} placeholder="Nombre del segundo emprendimiento"
              onChange={(e) => setNombreNueva(e.target.value)} style={{ flex: 1, minWidth: '200px' }} />
            <button className="btn btn-primary btn-sm" onClick={agregar}>Agregar tienda</button>
          </div>
        </div>
      )}
    </div>
  );
}
