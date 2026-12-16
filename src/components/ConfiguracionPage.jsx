import React, { useState } from 'react';
import { useConfig } from '../context/contextos';
import ConectoresImpresion from './ConectoresImpresion';
import { paletas, paletasList } from '../utils/paletas';
import CampoMoneda from './CampoMoneda';

import CampoNumero from './CampoNumero';
import SeccionesPersonalizables from './SeccionesPersonalizables';
import { plataformasDe } from '../utils/plataformasVenta';
// La configuración se divide en dos pestañas: las herramientas de trabajo
// del taller (materiales, impresoras, costos de la Calculadora) y cómo
// funciona la app (apariencia, envíos, gastos en Resumen, capacidad).
const SECCIONES = [
  { id: 'herramientas', nombre: 'Herramientas', descripcion: 'Filamentos, impresoras, colores, insumos y costos por defecto.' },
  { id: 'aplicacion', nombre: 'Aplicación', descripcion: 'Apariencia, métodos de envío, cálculo de gastos y capacidad de producción.' }
];
const CLAVE_SECCION = 'configuracion.seccion';

// La pestaña elegida se recuerda en este navegador. Si el almacenamiento
// no está disponible (modo privado, bloqueado), arranca en la primera.
function seccionGuardada() {
  try {
    const guardada = localStorage.getItem(CLAVE_SECCION);
    return SECCIONES.some((sec) => sec.id === guardada) ? guardada : SECCIONES[0].id;
  } catch {
    return SECCIONES[0].id;
  }
}

export default function ConfiguracionPage() {
  const { cfg, setCfg } = useConfig();
  const [seccion, setSeccion] = useState(seccionGuardada);

  const elegirSeccion = (id) => {
    setSeccion(id);
    try {
      localStorage.setItem(CLAVE_SECCION, id);
    } catch {
      // Sin almacenamiento: la pestaña sólo dura mientras la página está abierta.
    }
  };

  const handleUpdateField = (section, idx, field, value) => {
    setCfg(prev => {
      const list = [...prev[section]];
      if (field !== null) {
        // Compatibilidad: si el item todavía es un string viejo (caso de
        // metodosEnvio antes de tener URL de seguimiento), lo normalizamos
        // a objeto antes de aplicarle el campo nuevo. Si ya es objeto, el
        // spread de un string no rompe nada porque nunca se llega acá.
        const base = typeof list[idx] === 'string' ? { nombre: list[idx] } : list[idx];
        list[idx] = { ...base, [field]: value };
      } else {
        list[idx] = value;
      }
      return { ...prev, [section]: list };
    });
  };

  const handleDeleteItem = (section, idx) => {
    setCfg(prev => {
      const list = prev[section].filter((_, i) => i !== idx);
      return { ...prev, [section]: list };
    });
  };

  const handleAddItem = (section, defaultValue) => {
    setCfg(prev => {
      const list = [...(prev[section] || []), defaultValue];
      return { ...prev, [section]: list };
    });
  };

  const handleDefaultValueChange = (field, val) => {
    const num = parseFloat(val) || 0;
    setCfg(prev => ({ ...prev, [field]: num }));
  };

  const handleDefaultPrinterChange = (val) => {
    setCfg(prev => ({ ...prev, impresoraDefault: val }));
  };

  // Cuentas con un doc de config ya existente no reciben los defaults de
  // defaultCfg (AppContext no mergea, usa el doc guardado tal cual), así
  // que si sólo aplicáramos el spread de prev.capacidadProduccion, el
  // primer campo que se toque (ej. el checkbox de "habilitado") dejaría el
  // resto de los campos undefined -- de ahí se completa siempre con estos
  // defaults antes de aplicar el cambio.
  const CAPACIDAD_DEFAULT = {
    habilitado: false,
    cantidadImpresoras: 1,
    horasPorDia: 8,
    horaInicio: 9,
    diasLaborables: [1, 2, 3, 4, 5, 6]
  };

  const handleCapacidadChange = (field, val) => {
    setCfg(prev => ({
      ...prev,
      capacidadProduccion: { ...CAPACIDAD_DEFAULT, ...prev.capacidadProduccion, [field]: val }
    }));
  };

  // Los 7 colores que se pueden retocar a mano en la tarjeta "Paleta
  // personalizada": fondo, tarjetas, los dos acentos y los tres textos (el principal, el de
  // apoyo y el de etiquetas/títulos de tarjeta). Se guardan aparte en cfg.paletaCustom y se
  // aplican por encima de la paleta base (ver AppContext.jsx) -- así no
  // hace falta duplicar los otros 11 roles (border, warn, danger, etc.)
  // para poder tocar sólo estos 7.
  const ROLES_PERSONALIZABLES = ['bg', 'accent', 'accent2', 'text', 'text2', 'text3', 'bg3'];

  const handlePaletteSelect = (paletteId) => {
    const base = paletas[paletteId];
    setCfg(prev => ({
      ...prev,
      palette: paletteId,
      // Al elegir una paleta nueva, la personalizada arranca de cero desde
      // los valores de ESA paleta (pisa cualquier retoque anterior) -- es
      // el punto de partida que se puede volver a editar después.
      paletaCustom: Object.fromEntries(ROLES_PERSONALIZABLES.map(k => [k, base[k]]))
    }));
  };

  const handleCustomColorChange = (role, hex) => {
    setCfg(prev => {
      const base = paletas[prev.palette] || paletas.lagoon;
      const actual = prev.paletaCustom || Object.fromEntries(ROLES_PERSONALIZABLES.map(k => [k, base[k]]));
      return { ...prev, paletaCustom: { ...actual, [role]: hex } };
    });
  };

  return (
    <div className="page active">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span>Configuración del Sistema</span>
            <span style={{ fontSize: '11px', fontWeight: 600, padding: '3px 10px', borderRadius: '20px', background: 'var(--accentDim)', color: 'var(--accent)', fontFamily: 'var(--mono)' }}>
              Ajustes
            </span>
          </div>
          <div className="page-sub" style={{ marginBottom: 0, marginTop: '4px' }}>
            {SECCIONES.find((sec) => sec.id === seccion).descripcion}
          </div>
        </div>

        {/* Pestañas de Configuración en Cápsula */}
        <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '999px', padding: '4px 6px', display: 'flex', alignItems: 'center', gap: '4px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
          {SECCIONES.map((sec) => (
            <button
              key={sec.id}
              type="button"
              className={`period-pill-btn ${seccion === sec.id ? 'active' : ''}`}
              onClick={() => elegirSeccion(sec.id)}
            >
              {sec.nombre}
            </button>
          ))}
        </div>
      </div>


      {seccion === 'aplicacion' && (
      <SeccionesPersonalizables
        pantalla="config.aplicacion"
        grupos={{ cols: 'cols-2' }}
        secciones={[
          {
            id: 'capacidad',
            titulo: 'Capacidad de producción',
            grupo: 'cols',
            nodo: (
              <>
              {/* Capacidad de producción instalada -- etapa 1 de la estimación
                  de ETA de pedidos (ver AppContext.jsx). Por ahora sólo define
                  la capacidad; el cálculo de fechas estimadas se suma en una
                  etapa aparte, después de verificar que estos datos se guardan
                  y leen bien. */}
              <div className="card">
                <div className="card-title">Capacidad de producción</div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                  <input
                    type="checkbox"
                    id="capacidadHabilitada"
                    checked={!!cfg.capacidadProduccion?.habilitado}
                    onChange={(e) => handleCapacidadChange('habilitado', e.target.checked)}
                  />
                  <label htmlFor="capacidadHabilitada" style={{ fontSize: '13px' }}>
                    Activar estimación de capacidad de producción
                  </label>
                </div>

                {cfg.capacidadProduccion?.habilitado && (
                  <>
                    <div className="sep"></div>

                    <label className="fl">Cantidad de impresoras</label>
                    <CampoNumero
                      min="1"
                      step="1"
                      value={cfg.capacidadProduccion?.cantidadImpresoras ?? 1}
                      onChange={(e) => handleCapacidadChange('cantidadImpresoras', parseInt(e.target.value) || 1)}
                    />

                    <label className="fl">Horas de trabajo por día</label>
                    <CampoNumero
                      min="1"
                      max="24"
                      step="1"
                      value={cfg.capacidadProduccion?.horasPorDia ?? 8}
                      onChange={(e) => handleCapacidadChange('horasPorDia', parseInt(e.target.value) || 1)}
                    />

                    <label className="fl">Hora de inicio de la jornada</label>
                    <CampoNumero
                      min="0"
                      max="23"
                      step="1"
                      value={cfg.capacidadProduccion?.horaInicio ?? 9}
                      onChange={(e) => handleCapacidadChange('horaInicio', parseInt(e.target.value) || 0)}
                    />

                    <label className="fl">Días laborables</label>
                    <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                      {['D', 'L', 'M', 'M', 'J', 'V', 'S'].map((letra, dia) => {
                        const activo = (cfg.capacidadProduccion?.diasLaborables || []).includes(dia);
                        return (
                          <button
                            key={dia}
                            type="button"
                            className="btn btn-sm"
                            style={{
                              padding: '4px 10px',
                              background: activo ? 'var(--accentDim)' : undefined,
                              color: activo ? 'var(--accent)' : undefined,
                              borderColor: activo ? 'rgba(110,231,183,.3)' : undefined
                            }}
                            onClick={() => {
                              const actuales = cfg.capacidadProduccion?.diasLaborables || [];
                              const nuevos = activo
                                ? actuales.filter(d => d !== dia)
                                : [...actuales, dia].sort((a, b) => a - b);
                              handleCapacidadChange('diasLaborables', nuevos);
                            }}
                          >
                            {letra}
                          </button>
                        );
                      })}
                    </div>

                    <p style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '8px' }}>
                      Cantidad de impresoras y horario de trabajo disponibles para producir pedidos. Todavía
                      no se usa para calcular nada en Pedidos -- eso se agrega en un próximo paso.
                    </p>
                  </>
                )}
              </div>
              </>
            )
          },
          {
            id: 'paletas',
            titulo: 'Paletas de colores',
            grupo: 'cols',
            nodo: (
              <>
              <div className="card">
                <div className="card-title">Paletas de colores</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px', marginTop: '8px' }}>
                  {paletasList.map((paleta) => {
                    const paletaColores = paletas[paleta.id];
                    const previewColors = [paletaColores.bg, paletaColores.accent, paletaColores.accent2, paletaColores.text, paletaColores.bg3];
                    const isSelected = cfg.palette === paleta.id;
                    return (
                      <button
                        key={paleta.id}
                        type="button"
                        onClick={() => handlePaletteSelect(paleta.id)}
                        style={{
                          border: isSelected ? '2px solid var(--accent)' : '1px solid var(--border)',
                          borderRadius: '14px',
                          padding: '10px',
                          background: 'var(--bg3)',
                          display: 'grid',
                          gridTemplateColumns: '1fr 1fr',
                          gap: '6px',
                          minHeight: '80px',
                          cursor: 'pointer',
                          transition: 'transform .15s ease, border-color .15s ease',
                          transform: isSelected ? 'scale(1.02)' : 'none'
                        }}
                      >
                        {previewColors.map((color, index) => (
                          <div key={index} style={{ background: color, borderRadius: '999px', minHeight: '14px' }} />
                        ))}
                        <span style={{ gridColumn: '1 / -1', fontSize: '11px', fontWeight: 600, color: isSelected ? 'var(--accent)' : 'var(--text2)', marginTop: '4px', textAlign: 'center' }}>
                          {paleta.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              </>
            )
          },
          {
            id: 'paletaPropia',
            titulo: 'Paleta personalizada',
            grupo: 'cols',
            nodo: (
              <>
              {/* Paleta personalizada: arranca con los 5 colores de la paleta
                  elegida en "Paletas de colores" y se puede retocar color por color. Cada
                  cuadrito es un <input type="color"> nativo escondido detrás
                  del swatch -- clickearlo abre el selector de color del
                  sistema operativo/navegador ("despliega una paleta"). */}
              <div className="card">
                <div className="card-title">Paleta personalizada</div>
                <div style={{ fontSize: '11px', color: 'var(--text3)', marginBottom: '10px', fontFamily: 'var(--mono)' }}>
                  Retocá los colores de la paleta elegida en "Paletas de colores". Al elegir otra paleta, se reinicia con sus colores.
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text3)', marginBottom: '10px', fontFamily: 'var(--mono)' }}>
                  Texto: títulos de cada página, de los formularios y del encabezado. Texto de apoyo: subtítulos y descripciones. Etiquetas y títulos: títulos de las tarjetas, etiquetas de los campos y encabezados de las tablas.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(70px, 1fr))', gap: '10px' }}>
                  {[
                    { key: 'bg', label: 'Fondo' },
                    { key: 'bg3', label: 'Tarjetas' },
                    { key: 'accent', label: 'Acento 1' },
                    { key: 'accent2', label: 'Acento 2' },
                    { key: 'text', label: 'Texto' },
                    { key: 'text2', label: 'Texto de apoyo' },
                    { key: 'text3', label: 'Etiquetas y títulos' }
                  ].map(({ key, label }) => {
                    const base = paletas[cfg.palette] || paletas.lagoon;
                    const valor = cfg.paletaCustom?.[key] ?? base[key];
                    return (
                      <label
                        key={key}
                        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', cursor: 'pointer' }}
                        title={`Editar ${label.toLowerCase()}`}
                      >
                        <span
                          style={{
                            display: 'block',
                            width: '100%',
                            maxHeight: '38px',
                            aspectRatio: '1',
                            borderRadius: '10px',
                            border: '1px solid var(--border)',
                            background: valor
                          }}
                        />
                        <input
                          type="color"
                          value={valor}
                          onChange={(e) => handleCustomColorChange(key, e.target.value)}
                          style={{ position: 'absolute', width: '1px', height: '1px', opacity: 0, pointerEvents: 'none' }}
                          tabIndex={-1}
                        />
                        <span style={{ fontSize: '11px', color: 'var(--text2)', textAlign: 'center' }}>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              </>
            )
          },
          {
            id: 'avisosClientes',
            titulo: 'Avisos a clientes',
            grupo: 'cols',
            nodo: (
              <>
              {/* Aviso por mail al cliente cuando el pedido pasa a "Listo p/ entregar". */}
              <div className="card">
                <div className="card-title">Avisos a clientes</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                  <input
                    type="checkbox"
                    id="notificarPedidoListo"
                    checked={!!cfg.notificarPedidoListo}
                    onChange={(e) => setCfg(prev => ({ ...prev, notificarPedidoListo: e.target.checked }))}
                  />
                  <label htmlFor="notificarPedidoListo" style={{ fontSize: '13px' }}>
                    Avisar por mail cuando el pedido está listo
                  </label>
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '4px' }}>
                  Cuando un pedido pasa a "Listo p/ entregar" se le manda un mail al cliente, una sola vez por pedido. Sólo
                  se avisa a los clientes que tienen mail cargado; en la ficha de cada cliente podés marcar "No enviarle
                  notificaciones por mail". Las respuestas te llegan al email de tu empresa.
                </p>
              </div>
              </>
            )
          },
          {
            id: 'stock',
            titulo: 'Productos en stock',
            grupo: 'cols',
            nodo: (
              <>
              {/* Productos en stock: prende la sección "Productos en stock" (unidades terminadas, para la tienda del catálogo). */}
              <div className="card">
                <div className="card-title">Productos en stock</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                  <input
                    type="checkbox"
                    id="stockHabilitado"
                    checked={!!cfg.stockHabilitado}
                    onChange={(e) => setCfg(prev => ({ ...prev, stockHabilitado: e.target.checked }))}
                  />
                  <label htmlFor="stockHabilitado" style={{ fontSize: '13px' }}>
                    Llevar stock de productos terminados
                  </label>
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '4px' }}>
                  Suma la sección "Productos en stock" para cargar cuántas unidades tenés de cada producto y color. Es la base de
                  la tienda del catálogo web, que vende al instante lo que hay en stock y fabrica a pedido el resto.
                </p>
              </div>
              </>
            )
          },
          {
            id: 'inventario',
            titulo: 'Inventario',
            grupo: 'cols',
            nodo: (
              <>
              {/* Inventario: prende la pestaña "Inventario" en Compras. */}
              <div className="card">
                <div className="card-title">Inventario</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                  <input
                    type="checkbox"
                    id="inventarioHabilitado"
                    checked={!!cfg.inventarioHabilitado}
                    onChange={(e) => setCfg(prev => ({ ...prev, inventarioHabilitado: e.target.checked }))}
                  />
                  <label htmlFor="inventarioHabilitado" style={{ fontSize: '13px' }}>
                    Llevar inventario
                  </label>
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '4px' }}>
                  Suma la pestaña "Inventario" en Compras, para controlar el stock de lo que comprás.
                </p>
                {cfg.inventarioHabilitado && (
                  <>
                    {/* Mínimo por defecto: lo usan los artículos que no tienen uno
                        propio (Inventario → "Mínimo"). Vacío o 0 = sin mínimo. */}
                    <div className="grid2" style={{ marginTop: '8px' }}>
                      <div>
                        <label className="fl">Mínimo por defecto filamento (g)</label>
                        <CampoNumero permitirVacio
                          min="0"
                          step="50"
                          placeholder="Ej: 500"
                          value={cfg.inventarioMinimoDefault?.g ?? ''}
                          onChange={(e) => setCfg(prev => ({ ...prev, inventarioMinimoDefault: { ...(prev.inventarioMinimoDefault || {}), g: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) } }))}
                        />
                      </div>
                      <div>
                        <label className="fl">Mínimo por defecto resto (u.)</label>
                        <CampoNumero permitirVacio
                          min="0"
                          step="1"
                          placeholder="Ej: 1"
                          value={cfg.inventarioMinimoDefault?.u ?? ''}
                          onChange={(e) => setCfg(prev => ({ ...prev, inventarioMinimoDefault: { ...(prev.inventarioMinimoDefault || {}), u: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) } }))}
                        />
                      </div>
                    </div>
                    <p style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '4px' }}>
                      Se aplica a los artículos que no tienen un mínimo propio. Los equipos no llevan mínimo.
                    </p>
                  </>
                )}
              </div>
              </>
            )
          },
          {
            id: 'conectores',
            titulo: 'Conectores de impresión',
            grupo: 'cols',
            nodo: (
              <>
              {/* Conectores de impresión directa (G-code de la Biblioteca → impresora). */}
              <ConectoresImpresion />
              </>
            )
          },
          {
            id: 'gastos',
            titulo: 'Cálculo de gastos',
            grupo: 'cols',
            nodo: (
              <>
              {/* Cómo se calculan los gastos en Resumen: es una preferencia de
                  cómo mostrar los números, no un valor de la Calculadora. */}
              <div className="card">
                <div className="card-title">Cálculo de gastos</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                  <input
                    type="checkbox"
                    id="costoCompletoActivo"
                    checked={!!cfg.costoCompletoActivo}
                    onChange={(e) => setCfg(prev => ({ ...prev, costoCompletoActivo: e.target.checked }))}
                  />
                  <label htmlFor="costoCompletoActivo" style={{ fontSize: '13px' }}>
                    Calcular gastos con el costo completo del producto
                  </label>
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '4px' }}>
                  Por defecto, "Gastos" en Resumen solo suma electricidad y mano de obra, y las compras
                  de materiales/insumos se restan aparte en "Gastos compras". Si activás esta opción,
                  "Gastos" pasa a sumar todos los ítems de costo del producto (filamento, insumos,
                  mantenimiento, electricidad y mano de obra) y la rentabilidad deja de restar
                  "Gastos compras", para no contar el mismo gasto dos veces.
                </p>
              </div>
              </>
            )
          },
          {
            id: 'plataformas',
            titulo: 'Plataformas de venta',
            grupo: 'cols',
            nodo: (
              <>
              <div className="card">
                <div className="card-title">Plataformas de venta</div>
                <div style={{ fontSize: '11px', color: 'var(--text3)', marginBottom: '8px', fontFamily: 'var(--mono)' }}>
                  Las opciones que aparecen en "Plataforma de venta" de cada pedido, para cargar lo que te cobra (costo de venta, impuestos y envío) y cuándo te libera el dinero.
                </div>
                <div id="cfg-plataformas">
                  {plataformasDe(cfg).map((nombre, i) => (
                    <div key={i} className="cfg-row" style={{ gridTemplateColumns: '1fr auto', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={nombre}
                        placeholder="Nombre de la plataforma"
                        onChange={(e) => setCfg((prev) => ({ ...prev, plataformasVenta: plataformasDe(prev).map((n, j) => (j === i ? e.target.value : n)) }))}
                      />
                      <button className="btn btn-danger btn-sm" onClick={() => setCfg((prev) => ({ ...prev, plataformasVenta: plataformasDe(prev).filter((_, j) => j !== i) }))}>✕</button>
                    </div>
                  ))}
                </div>
                <button
                  className="btn btn-sm"
                  style={{ marginTop: '10px', width: '100%' }}
                  onClick={() => setCfg((prev) => ({ ...prev, plataformasVenta: [...plataformasDe(prev), 'Nueva plataforma'] }))}
                >
                  + Agregar
                </button>
              </div>
              </>
            )
          },
          {
            id: 'envios',
            titulo: 'Métodos de envío',
            grupo: 'cols',
            nodo: (
              <>
              {/* Shipping config card */}
              <div className="card">
                <div className="card-title">Métodos de envío</div>
                <div style={{ fontSize: '11px', color: 'var(--text3)', marginBottom: '8px', fontFamily: 'var(--mono)' }}>
                  Opciones del envío en cada pedido. La URL de seguimiento se usa para armar el link cuando marcás un pedido como "Enviado" — poné <code>{'{codigo}'}</code> donde debería ir el número de seguimiento. Destildá "Incluir código" para transportes (ej. Correo Argentino) donde el link va solo a la página de seguimiento y el código se envía aparte.
                </div>
                <div id="cfg-envios">
                  {(cfg.metodosEnvio || []).map((raw, i) => {
                    const m = typeof raw === 'string' ? { nombre: raw, urlSeguimiento: '' } : raw;
                    const incluirCodigo = m.incluirCodigo !== false;
                    return (
                      <div key={i} className="cfg-row" style={{ gridTemplateColumns: '1fr 1fr auto auto', gap: '6px', alignItems: 'center' }}>
                        <input
                          type="text"
                          value={m.nombre}
                          placeholder="Nombre del método"
                          onChange={(e) => handleUpdateField('metodosEnvio', i, 'nombre', e.target.value)}
                        />
                        <input
                          type="text"
                          value={m.urlSeguimiento || ''}
                          placeholder="https://.../seguimiento?codigo={codigo}"
                          onChange={(e) => handleUpdateField('metodosEnvio', i, 'urlSeguimiento', e.target.value)}
                        />
                        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--text3)', whiteSpace: 'nowrap' }}>
                          <input
                            type="checkbox"
                            checked={incluirCodigo}
                            title="Incluir el código de seguimiento en el link generado"
                            onChange={(e) => handleUpdateField('metodosEnvio', i, 'incluirCodigo', e.target.checked)}
                          />
                          Incluir código
                        </label>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDeleteItem('metodosEnvio', i)}>✕</button>
                      </div>
                    );
                  })}
                </div>
                <button
                  className="btn btn-sm"
                  style={{ marginTop: '10px', width: '100%' }}
                  onClick={() => handleAddItem('metodosEnvio', { nombre: 'Nuevo método', urlSeguimiento: '', incluirCodigo: true })}
                >
                  + Agregar
                </button>
              </div>
              </>
            )
          }
        ]}
      />
      )}

      {seccion === 'herramientas' && (
        <SeccionesPersonalizables
          pantalla="config.herramientas"
          grupos={{ cols: 'cols-2' }}
          secciones={[
            {
              id: 'filamentos',
              titulo: 'Filamentos',
              grupo: 'cols',
              nodo: (
                <>
              {/* Filaments Config Card */}
              <div className="card">
                <div className="card-title">Filamentos</div>
                <div className="cfg-row" style={{ marginBottom: '0px', fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>
                  <span>Filamento</span>
                  <span style={{ textAlign: 'center' }}>Monto</span>
                  {/* Botón invisible idéntico al de abajo: la columna "auto" de
                      cada .cfg-row mide según SU PROPIO contenido (cada fila es
                      su propia grilla), así que si acá va vacío esa columna da
                      ~0px y corre todo lo demás -- con el mismo botón (oculto)
                      la columna mide exactamente igual que en las filas reales. */}
                  <button className="btn btn-danger btn-sm" style={{ visibility: 'hidden' }} tabIndex={-1} aria-hidden="true">✕</button>
                </div>
                <div id="cfg-filamentos">
                  {(cfg.filamentos || []).map((f, i) => (
                    <div key={i} className="cfg-row">
                      <input
                        type="text"
                        value={f.nombre}
                        onChange={(e) => handleUpdateField('filamentos', i, 'nombre', e.target.value)}
                      />
                      <div className="input-money">
                        <span className="input-money-prefix">$</span>
                        <CampoMoneda sinSimbolo
                          type="number"
                          value={f.precio}
                          onChange={(e) => handleUpdateField('filamentos', i, 'precio', parseFloat(e.target.value) || 0)}
                        />
                      </div>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDeleteItem('filamentos', i)}>✕</button>
                    </div>
                  ))}
                </div>
                <button 
                  className="btn btn-sm" 
                  style={{ marginTop: '10px', width: '100%' }}
                  onClick={() => handleAddItem('filamentos', { nombre: 'Nuevo filamento', precio: 18000 })}
                >
                  + Agregar
                </button>
              </div>
                </>
              )
            },
            {
              id: 'impresoras',
              titulo: 'Impresoras',
              grupo: 'cols',
              nodo: (
                <>
              {/* Printers Config Card */}
              <div className="card">
                <div className="card-title">Impresoras</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px 100px auto', gap: '6px', marginBottom: '0px', fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>
                  <span>Impresora</span>
                  <span style={{ textAlign: 'center' }}>Consumo</span>
                  <span style={{ textAlign: 'center' }}>Amortización</span>
                  <button className="btn btn-danger btn-sm" style={{ visibility: 'hidden' }} tabIndex={-1} aria-hidden="true">✕</button>
                </div>
                <div id="cfg-impresoras">
                  {(cfg.impresoras || []).map((imp, i) => (
                    <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 80px 100px auto', gap: '6px', alignItems: 'center', marginBottom: '8px' }}>
                      <input
                        type="text"
                        value={imp.nombre}
                        placeholder="Nombre"
                        onChange={(e) => handleUpdateField('impresoras', i, 'nombre', e.target.value)}
                      />
                      <CampoNumero
                        value={imp.watts}
                        placeholder="W"
                        title="Watts"
                        style={{ fontSize: '12px', textAlign: 'center' }}
                        onChange={(e) => handleUpdateField('impresoras', i, 'watts', parseFloat(e.target.value) || 0)}
                      />
                      <div className="input-money">
                        <span className="input-money-prefix">$</span>
                        <CampoMoneda sinSimbolo
                          type="number"
                          value={imp.mant || 0}
                          title="Amortización $/hora"
                          style={{ fontSize: '12px' }}
                          onChange={(e) => handleUpdateField('impresoras', i, 'mant', parseFloat(e.target.value) || 0)}
                        />
                      </div>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDeleteItem('impresoras', i)}>✕</button>
                    </div>
                  ))}
                </div>
                <button 
                  className="btn btn-sm" 
                  style={{ marginTop: '10px', width: '100%' }}
                  onClick={() => handleAddItem('impresoras', { nombre: 'Nueva impresora', watts: 150, mant: 100 })}
                >
                  + Agregar
                </button>
              </div>
                </>
              )
            },
            {
              id: 'colores',
              titulo: 'Colores disponibles',
              grupo: 'cols',
              nodo: (
                <>
              {/* Color list config card */}
              <div className="card">
                <div className="card-title">Colores disponibles</div>
                <div style={{ fontSize: '11px', color: 'var(--text3)', marginBottom: '8px', fontFamily: 'var(--mono)' }}>
                  Usados al armar versiones de un pedido. "Sec." marca el color como disponible para elegir como color SECUNDARIO en los productos que permiten combinar colores (Biblioteca → Editar producto).
                </div>
                <div id="cfg-colores">
                  {(cfg.colores || []).map((c, i) => (
                    <div key={i} className="cfg-row" style={{ gridTemplateColumns: '1fr 46px auto auto', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={c.nombre}
                        onChange={(e) => handleUpdateField('colores', i, 'nombre', e.target.value)}
                      />
                      <input
                        type="color"
                        value={c.hex || '#cccccc'}
                        style={{ padding: '2px', height: '34px' }}
                        onChange={(e) => handleUpdateField('colores', i, 'hex', e.target.value)}
                      />
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--text3)', whiteSpace: 'nowrap' }}>
                        <input
                          type="checkbox"
                          checked={!!c.secundario}
                          title="Disponible para elegir como color secundario en productos que combinan colores"
                          onChange={(e) => handleUpdateField('colores', i, 'secundario', e.target.checked)}
                        />
                        Sec.
                      </label>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDeleteItem('colores', i)}>✕</button>
                    </div>
                  ))}
                </div>
                <button
                  className="btn btn-sm"
                  style={{ marginTop: '10px', width: '100%' }}
                  onClick={() => handleAddItem('colores', { nombre: 'Nuevo color', hex: '#cccccc', secundario: false })}
                >
                  + Agregar
                </button>
              </div>
                </>
              )
            },
            {
              id: 'combinaciones',
              titulo: 'Combinaciones de colores',
              grupo: 'cols',
              nodo: (
                <>
              {/* Color combinations config card */}
              <div className="card">
                <div className="card-title">Combinaciones de colores</div>
                <div style={{ fontSize: '11px', color: 'var(--text3)', marginBottom: '8px', fontFamily: 'var(--mono)' }}>
                  Pares de colores predefinidos para productos en modo "Sólo combinaciones" (Biblioteca → Editar producto). El cliente elige una combinación completa, no colores sueltos.
                </div>
                <div id="cfg-combos">
                  {(cfg.combinacionesColores || []).map((comb, i) => (
                    <div key={i} className="cfg-row" style={{ gridTemplateColumns: '1fr 1fr auto', gap: '6px', alignItems: 'center' }}>
                      <select value={comb.color || ''} onChange={(e) => handleUpdateField('combinacionesColores', i, 'color', e.target.value)}>
                        <option value="">Color 1...</option>
                        {comb.color && !(cfg.colores || []).some(c => c.nombre === comb.color) && (
                          <option value={comb.color}>{comb.color} (ya no está en Colores)</option>
                        )}
                        {(cfg.colores || []).map((c, ci) => <option key={ci} value={c.nombre}>{c.nombre}</option>)}
                      </select>
                      <select value={comb.colorSecundario || ''} onChange={(e) => handleUpdateField('combinacionesColores', i, 'colorSecundario', e.target.value)}>
                        <option value="">Color 2...</option>
                        {comb.colorSecundario && !(cfg.colores || []).some(c => c.nombre === comb.colorSecundario) && (
                          <option value={comb.colorSecundario}>{comb.colorSecundario} (ya no está en Colores)</option>
                        )}
                        {(cfg.colores || []).map((c, ci) => <option key={ci} value={c.nombre}>{c.nombre}</option>)}
                      </select>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDeleteItem('combinacionesColores', i)}>✕</button>
                    </div>
                  ))}
                </div>
                <button
                  className="btn btn-sm"
                  style={{ marginTop: '10px', width: '100%' }}
                  onClick={() => handleAddItem('combinacionesColores', { color: '', colorSecundario: '' })}
                >
                  + Agregar combinación
                </button>
              </div>
                </>
              )
            },
            {
              id: 'insumos',
              titulo: 'Insumos y accesorios',
              grupo: 'cols',
              nodo: (
                <>
              {/* Consumables (Insumos) card */}
              <div className="card">
                <div className="card-title">Insumos y accesorios</div>
                <div className="cfg-row" style={{ marginBottom: '0px', fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>
                  <span>Insumo</span>
                  <span style={{ textAlign: 'center' }}>Monto</span>
                  <button className="btn btn-danger btn-sm" style={{ visibility: 'hidden' }} tabIndex={-1} aria-hidden="true">✕</button>
                </div>
                <div id="cfg-insumos">
                  {(cfg.insumos || []).map((ins, i) => (
                    <div key={i} className="cfg-row">
                      <input
                        type="text"
                        value={ins.nombre}
                        onChange={(e) => handleUpdateField('insumos', i, 'nombre', e.target.value)}
                      />
                      <div className="input-money">
                        <span className="input-money-prefix">$</span>
                        <CampoMoneda sinSimbolo
                          type="number"
                          value={ins.precio}
                          onChange={(e) => handleUpdateField('insumos', i, 'precio', parseFloat(e.target.value) || 0)}
                        />
                      </div>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDeleteItem('insumos', i)}>✕</button>
                    </div>
                  ))}
                </div>
                <button 
                  className="btn btn-sm" 
                  style={{ marginTop: '10px', width: '100%' }}
                  onClick={() => handleAddItem('insumos', { nombre: 'Nuevo insumo', precio: 500 })}
                >
                  + Agregar
                </button>
              </div>
                </>
              )
            },
            {
              id: 'valoresDefecto',
              titulo: 'Valores por defecto',
              grupo: 'cols',
              nodo: (
                <>
              {/* Default values configuration */}
              <div className="card">
                <div className="card-title">Valores por defecto</div>
                
                <label className="fl">Impresora por defecto</label>
                {/* Se guarda el NOMBRE de la impresora (no el índice): si se
                    reordena o borra una de la lista, el default no pasa a
                    apuntar a otra impresora por accidente. La Calculadora
                    acepta también el índice numérico que guardaba la versión
                    anterior de este selector. */}
                <select
                  value={cfg.impresoraDefault || ''}
                  onChange={(e) => handleDefaultPrinterChange(e.target.value)}
                >
                  <option value="">— Ninguna —</option>
                  {(cfg.impresoras || []).map((imp, i) => (
                    <option key={i} value={imp.nombre}>{imp.nombre}</option>
                  ))}
                </select>
                
                <div className="sep"></div>
                
                <label className="fl">Precio Electricidad ($/kWh)</label>
                <CampoMoneda sinSimbolo 
                  type="number" 
                  value={cfg.kwh} 
                  step="1" 
                  onChange={(e) => handleDefaultValueChange('kwh', e.target.value)} 
                />
                
                <label className="fl">Costo Mano de obra ($/hora)</label>
                <CampoMoneda sinSimbolo 
                  type="number" 
                  value={cfg.mo} 
                  step="50" 
                  onChange={(e) => handleDefaultValueChange('mo', e.target.value)} 
                />
                
                {/* Margen con el que arranca la Calculadora: lo que se cambie allá vale
                    sólo para ese cálculo (o el producto que se guarde), no pisa éste. */}
                <label className="fl">Margen de ganancia (%)</label>
                <CampoNumero
                  value={cfg.margen}
                  step="5"
                  min="0"
                  onChange={(e) => handleDefaultValueChange('margen', e.target.value)}
                />

                <label className="fl">Desperdicio (%)</label>
                <CampoNumero
                  value={cfg.desperdicio}
                  step="1"
                  onChange={(e) => handleDefaultValueChange('desperdicio', e.target.value)}
                />
              </div>
                </>
              )
            }
          ]}
        />
      )}
    </div>
  );
}
