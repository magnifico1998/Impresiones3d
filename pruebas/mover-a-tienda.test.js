import { describe, it, expect } from 'vitest';
import { planearMovimiento, planearDocumentos } from '../src/utils/moverATienda';

const biblioteca = [
  { id: 1, nombre: 'Maceta' },
  { id: 2, nombre: 'Llavero' },
  { id: 3, nombre: 'Jarro' },
  { id: 9, nombre: 'Ya en t2', tiendaId: 't2' }
];
const base = { origen: 'principal', destino: 't2', biblioteca, pedidos: [], presupuestos: [], clientes: [] };
const pz = (bibliotecaId, nombre = 'x') => ({ bibliotecaId, nombre });

describe('Mover productos a otra tienda', () => {
  it('los productos elegidos de la tienda de origen son los que se mueven', () => {
    const plan = planearMovimiento({ ...base, productosIds: [1, 2, 9] });
    // El 9 ya es de la tienda de destino: no se vuelve a mover.
    expect(plan.productos.map((p) => p.id)).toEqual([1, 2]);
  });

  it('un pedido con sólo productos movidos se mueve solo; las piezas sueltas no cuentan', () => {
    const pedidos = [{ id: 10, cliente: 'Ana', piezas: [pz(1), pz(null, 'suelta')] }];
    const plan = planearMovimiento({ ...base, productosIds: [1], pedidos });
    expect(plan.pedidos.aMover.map((p) => p.id)).toEqual([10]);
    expect(plan.pedidos.mixtos).toHaveLength(0);
    expect(plan.pendientes).toBe(0);
  });

  it('reconoce por el nombre las piezas de pedidos viejos, sin bibliotecaId', () => {
    const pedidos = [{ id: 10, cliente: 'Ana', piezas: [{ nombre: '  maceta ' }] }];
    const plan = planearMovimiento({ ...base, productosIds: [1], pedidos });
    expect(plan.pedidos.aMover.map((p) => p.id)).toEqual([10]);
  });

  it('con productos ya movidos antes, los pedidos que quedaron atrás aparecen sin elegir nada', () => {
    const clientes = [{ id: 1, nombre: 'Ana' }];
    const pedidos = [
      { id: 10, cliente: 'Ana', piezas: [pz(9, 'Ya en t2')] },
      { id: 11, cliente: 'Luis', piezas: [{ nombre: 'Ya en t2' }, pz(3, 'Jarro')] }
    ];
    const plan = planearMovimiento({ ...base, productosIds: [], pedidos, clientes });
    expect(plan.pedidos.aMover.map((p) => p.id)).toEqual([10]);
    expect(plan.clientes.aMover.map((c) => c.id)).toEqual([1]);
    // El mixto se ofrece, pero no obliga a decidir porque no se está moviendo nada suyo ahora: por defecto se queda.
    expect(plan.pedidos.mixtos.map((p) => p.id)).toEqual([11]);
    expect(plan.pendientes).toBe(0);
  });

  it('con el mismo nombre en las dos tiendas, la pieza sin id se toma como de la tienda de origen', () => {
    const doble = [...biblioteca, { id: 30, nombre: 'Jarro', tiendaId: 't2' }];
    const pedidos = [{ id: 10, cliente: 'Ana', piezas: [{ nombre: 'Jarro' }] }];
    expect(planearMovimiento({ ...base, biblioteca: doble, productosIds: [], pedidos }).pedidos.aMover).toHaveLength(0);
  });

  it('un pedido que no lleva productos movidos no se toca', () => {
    const pedidos = [{ id: 10, cliente: 'Ana', piezas: [pz(3)] }, { id: 11, cliente: 'Ana', piezas: [] }];
    const plan = planearMovimiento({ ...base, productosIds: [1], pedidos });
    expect(plan.pedidos.aMover).toHaveLength(0);
    expect(plan.pedidos.mixtos).toHaveLength(0);
  });

  it('un pedido con productos de las dos tiendas queda pendiente hasta que se decide', () => {
    const pedidos = [{ id: 10, cliente: 'Ana', piezas: [pz(1, 'Maceta'), pz(3, 'Jarro')] }];
    const sinDecidir = planearMovimiento({ ...base, productosIds: [1], pedidos });
    expect(sinDecidir.pedidos.mixtos).toHaveLength(1);
    expect(sinDecidir.pedidos.mixtos[0].mueven).toEqual(['Maceta']);
    expect(sinDecidir.pedidos.mixtos[0].quedan).toEqual(['Jarro']);
    expect(sinDecidir.pendientes).toBe(1);
    expect(sinDecidir.pedidos.aMover).toHaveLength(0);

    const queda = planearMovimiento({ ...base, productosIds: [1], pedidos, decisiones: { pedidos: { 10: 'origen' } } });
    expect(queda.pendientes).toBe(0);
    expect(queda.pedidos.aMover).toHaveLength(0);

    const pasa = planearMovimiento({ ...base, productosIds: [1], pedidos, decisiones: { pedidos: { 10: 'destino' } } });
    expect(pasa.pendientes).toBe(0);
    expect(pasa.pedidos.aMover.map((p) => p.id)).toEqual([10]);
  });

  it('un producto que ya está en la tienda de destino no hace mixto a un pedido', () => {
    const pedidos = [{ id: 10, cliente: 'Ana', piezas: [pz(1), pz(9)] }];
    const plan = planearMovimiento({ ...base, productosIds: [1], pedidos });
    expect(plan.pedidos.aMover.map((p) => p.id)).toEqual([10]);
  });

  it('sólo se consideran los pedidos de la tienda de origen', () => {
    const pedidos = [{ id: 10, cliente: 'Ana', tiendaId: 't2', piezas: [pz(1)] }];
    expect(planearMovimiento({ ...base, productosIds: [1], pedidos }).pedidos.aMover).toHaveLength(0);
  });

  it('los presupuestos siguen la misma regla con sus líneas', () => {
    const presupuestos = [
      { id: 20, cliente: 'Ana', items: [{ prodId: 1, nombre: 'Maceta' }] },
      { id: 21, cliente: 'Ana', items: [{ prodId: 1, nombre: 'Maceta' }, { prodId: 3, nombre: 'Jarro' }] }
    ];
    const plan = planearMovimiento({ ...base, productosIds: [1], presupuestos });
    expect(plan.presupuestos.aMover.map((p) => p.id)).toEqual([20]);
    expect(plan.presupuestos.mixtos.map((p) => p.id)).toEqual([21]);
    expect(plan.pendientes).toBe(1);
  });

  it('el cliente se mueve con sus pedidos si no le queda nada en la tienda de origen', () => {
    const clientes = [{ id: 1, nombre: 'Ana Pérez' }, { id: 2, nombre: 'Luis' }];
    const pedidos = [{ id: 10, cliente: ' ana  pérez ', piezas: [pz(1)] }];
    const plan = planearMovimiento({ ...base, productosIds: [1], pedidos, clientes });
    expect(plan.clientes.aMover.map((c) => c.id)).toEqual([1]);
    expect(plan.clientes.aCopiar).toHaveLength(0);
  });

  it('si al cliente le quedan pedidos o presupuestos en origen, se copia a la otra tienda', () => {
    const clientes = [{ id: 1, nombre: 'Ana' }];
    const pedidos = [{ id: 10, cliente: 'Ana', piezas: [pz(1)] }, { id: 11, cliente: 'Ana', piezas: [pz(3)] }];
    const plan = planearMovimiento({ ...base, productosIds: [1], pedidos, clientes });
    expect(plan.clientes.aCopiar.map((c) => c.id)).toEqual([1]);
    expect(plan.clientes.aMover).toHaveLength(0);

    const conPresupuesto = planearMovimiento({
      ...base, productosIds: [1], clientes,
      pedidos: [pedidos[0]], presupuestos: [{ id: 30, cliente: 'Ana', items: [{ prodId: 3 }] }]
    });
    expect(conPresupuesto.clientes.aCopiar).toHaveLength(1);
  });

  it('si el cliente ya existe en la tienda de destino no se duplica', () => {
    const clientes = [{ id: 1, nombre: 'Ana' }, { id: 5, nombre: 'ana', tiendaId: 't2' }];
    const pedidos = [{ id: 10, cliente: 'Ana', piezas: [pz(1)] }];
    const plan = planearMovimiento({ ...base, productosIds: [1], pedidos, clientes });
    expect(plan.clientes.yaEnDestino.map((c) => c.id)).toEqual([1]);
    expect(plan.clientes.aMover).toHaveLength(0);
    expect(plan.clientes.aCopiar).toHaveLength(0);
  });

  it('el pedido que se decide dejar en origen retiene al cliente (se copia)', () => {
    const clientes = [{ id: 1, nombre: 'Ana' }];
    const pedidos = [
      { id: 10, cliente: 'Ana', piezas: [pz(1)] },
      { id: 11, cliente: 'Ana', piezas: [pz(1), pz(3)] }
    ];
    const plan = planearMovimiento({ ...base, productosIds: [1], pedidos, clientes, decisiones: { pedidos: { 11: 'origen' } } });
    expect(plan.clientes.aCopiar.map((c) => c.id)).toEqual([1]);
  });
});

describe('Mover pedidos y presupuestos elegidos a mano', () => {
  const clientes = [{ id: 1, nombre: 'Ana' }];
  const pedidos = [
    { id: 10, cliente: 'Ana', presupuestoId: 20, piezas: [{ nombre: 'Nombre viejo' }] },
    { id: 11, cliente: 'Ana', piezas: [] },
    { id: 12, cliente: 'Eva', tiendaId: 't2', piezas: [] }
  ];
  const presupuestos = [{ id: 20, cliente: 'Ana', pedidoId: 10, items: [] }];
  const datos = { destino: 't2', pedidos, presupuestos, clientes };

  it('mueve sólo lo elegido, sin productos, y copia al cliente al que le queda algo', () => {
    const plan = planearDocumentos({ ...datos, pedidoIds: [11] });
    expect(plan.productos).toEqual([]);
    expect(plan.pedidos.aMover.map((p) => p.id)).toEqual([11]);
    expect(plan.presupuestos.aMover).toHaveLength(0);
    expect(plan.clientes.aCopiar.map((c) => c.id)).toEqual([1]);
  });

  it('un pedido y el presupuesto del que nació van juntos, elija cualquiera de los dos', () => {
    for (const eleccion of [{ pedidoIds: [10] }, { presupuestoIds: [20] }]) {
      const plan = planearDocumentos({ ...datos, ...eleccion });
      expect(plan.pedidos.aMover.map((p) => p.id)).toEqual([10]);
      expect(plan.presupuestos.aMover.map((p) => p.id)).toEqual([20]);
    }
  });

  it('si se lleva todo lo del cliente, el cliente se mueve', () => {
    const plan = planearDocumentos({ ...datos, pedidoIds: [10, 11] });
    expect(plan.clientes.aMover.map((c) => c.id)).toEqual([1]);
  });

  it('lo que ya está en la tienda de destino no se toca', () => {
    const plan = planearDocumentos({ ...datos, pedidoIds: [12] });
    expect(plan.pedidos.aMover).toHaveLength(0);
  });

  it('sirve también para volver a la principal', () => {
    const plan = planearDocumentos({ ...datos, destino: 'principal', pedidoIds: [12] });
    expect(plan.pedidos.aMover.map((p) => p.id)).toEqual([12]);
  });
});
