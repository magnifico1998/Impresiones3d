import React from 'react';
import { useConfig } from '../context/contextos';
import { VISTA_TODAS } from '../utils/tiendas';

// Pestañas [Todas | Tienda A | Tienda B] arriba de las pantallas que se separan
// por tienda (Pedidos, Presupuestos, Clientes, Biblioteca, Catálogo web, Resumen).
// La elección es una sola para toda la app. No se dibuja con una sola tienda.
//   sinTodas: en pantallas donde "todas" no tiene sentido (Catálogo web): la
//   pestaña "Todas" no se ofrece, y con "todas" activa se marca la principal.
export function PestanasTienda({ sinTodas = false }) {
  const { tiendas, hayVariasTiendas, tiendaVista, setTiendaVista, tiendaCatalogo } = useConfig();
  if (!hayVariasTiendas) return null;

  const activa = sinTodas ? tiendaCatalogo : tiendaVista;
  const opciones = [...(sinTodas ? [] : [{ id: VISTA_TODAS, nombre: 'Todas' }]), ...tiendas];

  return (
    <div role="tablist" aria-label="Tienda" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '14px' }}>
      {opciones.map((t) => {
        const elegida = activa === t.id;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={elegida}
            className={`btn btn-sm${elegida ? ' btn-primary' : ''}`}
            style={{ borderRadius: '99px', padding: '5px 14px' }}
            onClick={() => setTiendaVista(t.id)}
          >
            {t.nombre}
          </button>
        );
      })}
    </div>
  );
}

// Para elegir la tienda de algo que se está creando (pedido, presupuesto, cliente,
// producto). No se dibuja con una sola tienda. El valor por defecto lo pone quien
// lo usa (la tienda de la pestaña activa).
export function SelectorTienda({ value, onChange, disabled = false, etiqueta = 'Tienda' }) {
  const { tiendas, hayVariasTiendas } = useConfig();
  if (!hayVariasTiendas) return null;
  return (
    <div>
      <label className="fl">{etiqueta}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        {tiendas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
      </select>
    </div>
  );
}
