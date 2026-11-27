import { tiendaDe } from './tiendas';

// Mover productos de la biblioteca de una tienda a otra, junto con lo que depende de ellos (ver
// docs/reglas-de-negocio.md, "Varias tiendas"). Sirve a quien ya tenía datos cuando suma su segunda tienda.
//
// - Los productos se mueven con su stock (el stock es un campo del producto) y con su copia del catálogo web.
// - Un pedido (o presupuesto) de la tienda de origen que lleva un producto movido se mueve con él, si todos sus
//   productos de biblioteca se mueven. Si lleva además productos que se quedan, el suscriptor decide dónde queda.
//   Las piezas sueltas (de la calculadora) no cuentan para decidir.
// - Un cliente se mueve con sus pedidos. Si todavía tiene pedidos o presupuestos en la tienda de origen, se COPIA a
//   la de destino (queda en las dos). Si la de destino ya tiene uno con ese nombre, no se toca.

const clave = (nombre) => String(nombre || '').trim().toLowerCase().replace(/\s+/g, ' ');

// productosIds: ids de biblioteca a mover. decisiones: { pedidos: { [id]: 'origen' | 'destino' }, presupuestos: { ... } },
// sólo para los mixtos. Devuelve el plan completo y cuántas decisiones faltan (`pendientes`).
export function planearMovimiento({ productosIds, origen, destino, biblioteca, pedidos, presupuestos, clientes, decisiones = {} }) {
  const aMover = new Set([...productosIds].map(String));
  const tiendaDeProducto = new Map(biblioteca.map((p) => [String(p.id), tiendaDe(p)]));

  // De qué lado queda la línea: 'mover' (se mueve, o ya es de la tienda de destino), 'quedar' (producto de la
  // tienda de origen que no se mueve) o 'neutro' (pieza suelta o producto que ya no existe).
  const lado = (prodId) => {
    if (prodId == null || prodId === '') return 'neutro';
    const id = String(prodId);
    if (aMover.has(id)) return 'mover';
    const tienda = tiendaDeProducto.get(id);
    if (!tienda) return 'neutro';
    return tienda === destino ? 'mover' : 'quedar';
  };

  const clasificar = (docs, lineasDe, campoId) => {
    const directos = [];
    const mixtos = [];
    docs.filter((d) => tiendaDe(d) === origen).forEach((d) => {
      const lineas = lineasDe(d) || [];
      if (!lineas.some((l) => l[campoId] != null && aMover.has(String(l[campoId])))) return;
      const nombres = (lado1) => lineas.filter((l) => lado(l[campoId]) === lado1).map((l) => l.nombre || 'Sin nombre');
      const item = { doc: d, id: d.id, cliente: d.cliente || '', mueven: nombres('mover'), quedan: nombres('quedar') };
      (item.quedan.length ? mixtos : directos).push(item);
    });
    return { directos, mixtos };
  };

  const ped = clasificar(pedidos, (p) => p.piezas, 'bibliotecaId');
  const pre = clasificar(presupuestos, (p) => p.items, 'prodId');

  const elegidos = (mixtos, decididos = {}) => mixtos.filter((m) => decididos[m.id] === 'destino');
  const pedidosAMover = [...ped.directos, ...elegidos(ped.mixtos, decisiones.pedidos)];
  const presupuestosAMover = [...pre.directos, ...elegidos(pre.mixtos, decisiones.presupuestos)];
  const pendientes =
    ped.mixtos.filter((m) => !decisiones.pedidos?.[m.id]).length +
    pre.mixtos.filter((m) => !decisiones.presupuestos?.[m.id]).length;

  // Clientes: los de los pedidos y presupuestos que se mueven, buscados por nombre en la tienda de origen.
  const idsPedidosMovidos = new Set(pedidosAMover.map((m) => m.id));
  const idsPresupuestosMovidos = new Set(presupuestosAMover.map((m) => m.id));
  const nombresMovidos = new Set([...pedidosAMover, ...presupuestosAMover].map((m) => clave(m.cliente)).filter(Boolean));
  const nombresQueQuedan = new Set([
    ...pedidos.filter((p) => tiendaDe(p) === origen && !idsPedidosMovidos.has(p.id)).map((p) => clave(p.cliente)),
    ...presupuestos.filter((p) => tiendaDe(p) === origen && !idsPresupuestosMovidos.has(p.id)).map((p) => clave(p.cliente))
  ]);
  const clientesAMover = [];
  const clientesACopiar = [];
  const clientesYaEnDestino = [];
  nombresMovidos.forEach((nombre) => {
    const cliente = clientes.find((c) => tiendaDe(c) === origen && clave(c.nombre) === nombre);
    if (!cliente) return;
    if (clientes.some((c) => tiendaDe(c) === destino && clave(c.nombre) === nombre)) clientesYaEnDestino.push(cliente);
    else if (nombresQueQuedan.has(nombre)) clientesACopiar.push(cliente);
    else clientesAMover.push(cliente);
  });

  return {
    productos: biblioteca.filter((p) => tiendaDe(p) === origen && aMover.has(String(p.id))),
    pedidos: { aMover: pedidosAMover, mixtos: ped.mixtos },
    presupuestos: { aMover: presupuestosAMover, mixtos: pre.mixtos },
    clientes: { aMover: clientesAMover, aCopiar: clientesACopiar, yaEnDestino: clientesYaEnDestino },
    pendientes
  };
}
