// Varios emprendimientos ("tiendas") dentro de una misma cuenta.
//
// La tienda principal es la de siempre: sus datos son `empresa` y su catálogo
// es catalogoTiendas/{cuenta}. Una segunda tienda vive en `cfg.tiendas` (con
// sus propios datos de contacto) y su catálogo en catalogoTiendas/{cuenta}_t2.
// Pedidos, presupuestos, productos de la biblioteca y clientes llevan `tiendaId`;
// los que no lo tienen (todo lo anterior a esta función) son de la principal.
// Lo demás (impresoras, ETA, compras, facturación, colores, equipo, plan) se
// comparte entre tiendas. Ver docs/reglas-de-negocio.md, "Varias tiendas".

export const TIENDA_PRINCIPAL = 'principal';
export const TIENDA_SEGUNDA = 't2';
export const VISTA_TODAS = 'todas';
export const MAX_TIENDAS = 2;

// Campos propios de cada tienda. El CUIT, la dirección fiscal y el país
// (facturación y moneda) siguen siendo los de la cuenta.
export const CAMPOS_TIENDA = ['nombre', 'email', 'telefono', 'facebook', 'instagram', 'logo'];

export const tiendaDe = (doc) => (doc && doc.tiendaId) || TIENDA_PRINCIPAL;

// [{ id, nombre, principal, datos }]: la principal siempre primero.
export function listaTiendas(cfg, empresa) {
  const extra = Array.isArray(cfg?.tiendas) ? cfg.tiendas.slice(0, MAX_TIENDAS - 1) : [];
  return [
    { id: TIENDA_PRINCIPAL, nombre: empresa?.nombre || 'Tienda principal', principal: true },
    ...extra.map((t) => ({ ...t, nombre: t.nombre || 'Tienda 2', principal: false }))
  ];
}

export const hayVariasTiendas = (cfg) => Array.isArray(cfg?.tiendas) && cfg.tiendas.length > 0;

// Los datos de la tienda `tiendaId` sobre la base de la cuenta: lo que la
// tienda no cargó (ej. el email) cae al de la principal.
export function empresaDeTienda(empresa, cfg, tiendaId) {
  if (!tiendaId || tiendaId === TIENDA_PRINCIPAL) return empresa || {};
  const t = (cfg?.tiendas || []).find((x) => x.id === tiendaId);
  if (!t) return empresa || {};
  const propios = {};
  CAMPOS_TIENDA.forEach((k) => { if (t[k]) propios[k] = t[k]; });
  return { ...(empresa || {}), ...propios, nombre: t.nombre || empresa?.nombre || '' };
}

export const filtrarPorTienda = (lista, vista) =>
  vista === VISTA_TODAS ? lista : lista.filter((d) => tiendaDe(d) === vista);

// Id del documento del catálogo público de la tienda: el de la cuenta para la
// principal, `{cuenta}_t2` para la segunda. Los uid de Firebase Auth no llevan "_".
export const catalogoIdDe = (cuentaId, tiendaId) =>
  !tiendaId || tiendaId === TIENDA_PRINCIPAL ? cuentaId : `${cuentaId}_${tiendaId}`;

export const cuentaDeCatalogo = (catalogoId) => String(catalogoId || '').split('_')[0];

export const tiendaDeCatalogo = (catalogoId) => {
  const partes = String(catalogoId || '').split('_');
  return partes[1] || TIENDA_PRINCIPAL;
};

// Tienda a la que va lo que se crea sin elegir: la de la pestaña activa, o la principal en "Todas".
export const tiendaParaAlta = (vista) => (!vista || vista === VISTA_TODAS ? TIENDA_PRINCIPAL : vista);
