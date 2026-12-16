import { precioNeto } from './precioNeto';

// Plataforma por la que se hizo la venta (Mercado Libre, Tienda Nube...) y lo que esa venta le cuesta al vendedor.
// Todo se carga a mano en el pedido, porque las comisiones, los impuestos y el envío dependen del monto de cada venta:
//   plataforma            nombre elegido de cfg.plataformasVenta (vacío = venta directa, sin cargos)
//   costoPlataforma       costo de venta: comisión y cargos fijos de la plataforma ($)
//   impuestosPlataforma   impuestos y retenciones de la venta ($)
//   envioPlataforma       costo de envío que paga el vendedor ($; no es el "envío" que se le cobra al cliente)
//   fechaLiberacion       día (aaaa-mm-dd) en que la plataforma acredita el dinero
// Los cargos bajan la ganancia del pedido, y la fecha de liberación dice cuándo el dinero deja de estar retenido.

export const PLATAFORMAS_POR_DEFECTO = ['Mercado Libre', 'Tienda Nube', 'Shopify', 'Etsy', 'Instagram', 'WhatsApp', 'Facebook Marketplace'];

// Las plataformas que ofrece el desplegable: la lista de la cuenta, o la de siempre si nunca la tocó.
export const plataformasDe = (cfg) => (Array.isArray(cfg?.plataformasVenta) ? cfg.plataformasVenta : PLATAFORMAS_POR_DEFECTO);

const monto = (valor) => Math.max(0, parseFloat(valor) || 0);

// Desglose de lo que cuesta vender este pedido por la plataforma.
export function cargosDePedido(p) {
  const venta = monto(p?.costoPlataforma);
  const impuestos = monto(p?.impuestosPlataforma);
  const envio = monto(p?.envioPlataforma);
  return { venta, impuestos, envio, total: venta + impuestos + envio };
}

// Ganancia del pedido después de costos y cargos de la plataforma (0 si todavía no tiene precio).
export const gananciaDePedido = (p, costoTotal) => {
  const neto = precioNeto(p);
  return neto ? neto - (Number(costoTotal) || 0) - cargosDePedido(p).total : 0;
};

const sinDinero = (p) => !p || p.estado === 'cancelado' || p.estado === 'en_verificacion';

// Lo que la plataforma le tiene que acreditar al vendedor por este pedido: el precio neto sin los cargos.
export const montoALiberar = (p) => (sinDinero(p) ? 0 : Math.max(0, precioNeto(p) - cargosDePedido(p).total));

// 'pendiente' (el dinero sigue retenido hasta la fecha), 'liberado' (la fecha ya llegó) o null (sin plataforma o sin fecha).
export function estadoLiberacion(p, hoy) {
  if (sinDinero(p) || !p.plataforma || !p.fechaLiberacion) return null;
  return p.fechaLiberacion > hoy ? 'pendiente' : 'liberado';
}

// Pedidos con dinero todavía retenido, el que se libera antes primero.
export const pendientesDeLiberar = (pedidos, hoy) =>
  pedidos
    .filter((p) => estadoLiberacion(p, hoy) === 'pendiente' && montoALiberar(p) > 0)
    .sort((a, b) => a.fechaLiberacion.localeCompare(b.fechaLiberacion) || a.id - b.id);

export const fechaCorta = (f) => (typeof f === 'string' && f.length === 10 ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : '');
