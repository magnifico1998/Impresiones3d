import { repartirConStock, stockDeVariante } from './stock';

// Usar productos en stock dentro de un pedido. Las unidades que salen de stock ya se fabricaron (y sus insumos se
// descontaron del inventario al fabricarlas, ver "Fabricar para stock"), así que en la pieza quedan:
//   - versión.deStock: cuántas unidades de esa versión vinieron del stock,
//   - versión.realizados: lo ya hecho (incluye las de stock), y pieza.elaborados la suma.
// Al descontar insumos del pedido (utils/consumoPedido.js) esas unidades no se vuelven a contar.

const entero = (n) => Math.max(0, Math.floor(Number(n) || 0));

export const deStockDeVersion = (v) => entero(v?.deStock);

// Unidades de una pieza que hay que fabricar (las que no salen de stock): lo que consume insumos.
export const unidadesAProducir = (pz) => {
  const versiones = pz?.versiones?.length ? pz.versiones : [{ cantidad: pz?.cantidad, deStock: 0 }];
  return versiones.reduce((s, v) => s + Math.max(0, entero(v.cantidad) - deStockDeVersion(v)), 0);
};

// ¿La pieza se hizo toda con unidades de stock? (Una pieza sin cantidades cargadas no cuenta: no se sabe.)
export const piezaTodaDeStock = (pz) => (pz?.versiones || []).some((v) => deStockDeVersion(v) > 0) && unidadesAProducir(pz) === 0;

// Qué se puede tomar de stock en cada versión de una pieza: las unidades que faltan hacer (cantidad - realizados), lo
// que hay en stock de ese color y la propuesta (lo máximo posible; si dos versiones piden el mismo color, el stock se
// va consumiendo en orden).
export function opcionesDeToma(stock, pieza) {
  const versiones = pieza?.versiones || [];
  const pendientes = versiones.map((v) => Math.max(0, entero(v.cantidad) - entero(v.realizados)));
  const reparto = repartirConStock(stock, versiones.map((v, i) => ({ color: v.color, colorSecundario: v.colorSecundario, cantidad: pendientes[i] })));
  return versiones.map((v, i) => ({
    version: v,
    pendiente: pendientes[i],
    disponible: stockDeVariante(stock, v.color, v.colorSecundario),
    propuesta: reparto[i].deStock
  }));
}

// ¿Alcanza el stock para esto? `tomas`: [{ color, colorSecundario, unidades }].
export function alcanzaElStock(stock, tomas) {
  const pedido = (tomas || []).map((t) => ({ color: t.color, colorSecundario: t.colorSecundario, cantidad: entero(t.unidades) }));
  return repartirConStock(stock, pedido).every((v) => v.deStock === v.cantidad);
}

// La pieza con lo tomado de stock: `tomas` = [{ versionId, unidades }]. Nunca pasa de lo que falta hacer.
export function tomarDeStockEnPieza(pieza, tomas) {
  const porVersion = new Map((tomas || []).map((t) => [t.versionId, entero(t.unidades)]));
  const versiones = (pieza.versiones || []).map((v) => {
    const pedido = porVersion.get(v.id) || 0;
    const toma = Math.min(pedido, Math.max(0, entero(v.cantidad) - entero(v.realizados)));
    return toma ? { ...v, deStock: deStockDeVersion(v) + toma, realizados: entero(v.realizados) + toma } : v;
  });
  const elaborados = versiones.reduce((s, v) => s + entero(v.realizados), 0);
  return { ...pieza, versiones, elaborados, completada: elaborados >= pieza.cantidad };
}

// Para descontar del stock de un producto: las unidades tomadas, con su color, listas para descontarStock().
export const deStockDeTomas = (pieza, tomas) => {
  const porVersion = new Map((tomas || []).map((t) => [t.versionId, entero(t.unidades)]));
  return (pieza.versiones || [])
    .map((v) => ({ color: v.color, colorSecundario: v.colorSecundario, deStock: Math.min(porVersion.get(v.id) || 0, Math.max(0, entero(v.cantidad) - entero(v.realizados))) }))
    .filter((v) => v.deStock > 0);
};

// Estado de un pedido nuevo según lo ya hecho: todo hecho = listo, algo hecho = en progreso, nada = pendiente.
export function estadoSegunAvance(piezas) {
  if (piezas.length && piezas.every((pz) => entero(pz.elaborados) >= entero(pz.cantidad))) return 'listo';
  return piezas.some((pz) => entero(pz.elaborados) > 0) ? 'progreso' : 'pendiente';
}
