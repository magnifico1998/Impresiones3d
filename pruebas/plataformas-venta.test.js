import { describe, it, expect } from 'vitest';
import {
  PLATAFORMAS_POR_DEFECTO, plataformasDe, cargosDePedido, gananciaDePedido, montoALiberar, estadoLiberacion,
  pendientesDeLiberar, fechaCorta, agruparLiberacionesPorPlataforma, plataformasConLiberaciones
} from '../src/utils/plataformasVenta';

const pedido = (extra = {}) => ({
  id: 1, estado: 'pendiente', precioVenta: 10000, plataforma: 'Mercado Libre',
  costoPlataforma: 1500, impuestosPlataforma: 500, envioPlataforma: 1000, fechaLiberacion: '2026-12-20', ...extra
});

describe('Plataformas de venta y sus cargos', () => {
  it('la cuenta usa la lista de siempre hasta que arma la suya', () => {
    expect(plataformasDe({})).toBe(PLATAFORMAS_POR_DEFECTO);
    expect(plataformasDe({ plataformasVenta: ['Mi tienda'] })).toEqual(['Mi tienda']);
    expect(plataformasDe({ plataformasVenta: [] })).toEqual([]);
  });

  it('suma costo de venta, impuestos y envío; lo vacío, negativo o con texto cuenta como cero', () => {
    expect(cargosDePedido(pedido())).toEqual({ venta: 1500, impuestos: 500, envio: 1000, total: 3000 });
    expect(cargosDePedido({ costoPlataforma: '1200.5', impuestosPlataforma: '', envioPlataforma: -50 }).total).toBe(1200.5);
    expect(cargosDePedido({}).total).toBe(0);
    expect(cargosDePedido(null).total).toBe(0);
  });

  it('la ganancia descuenta costos y cargos, sobre el precio neto', () => {
    expect(gananciaDePedido(pedido(), 4000)).toBe(3000);
    expect(gananciaDePedido(pedido({ descuentoMonto: 1000 }), 4000)).toBe(2000);
    expect(gananciaDePedido(pedido({ plataforma: '', costoPlataforma: '', impuestosPlataforma: '', envioPlataforma: '' }), 4000)).toBe(6000);
    // Sin precio de venta no hay ganancia que calcular.
    expect(gananciaDePedido(pedido({ precioVenta: 0 }), 0)).toBe(0);
  });

  it('lo que se libera es el precio neto sin los cargos, y nunca es negativo', () => {
    expect(montoALiberar(pedido())).toBe(7000);
    expect(montoALiberar(pedido({ costoPlataforma: 20000 }))).toBe(0);
    expect(montoALiberar(pedido({ estado: 'cancelado' }))).toBe(0);
    expect(montoALiberar(pedido({ estado: 'en_verificacion' }))).toBe(0);
  });

  it('el dinero sigue retenido todo el día de la fecha de liberación y se libera al pasar el día', () => {
    expect(estadoLiberacion(pedido(), '2026-12-19')).toBe('pendiente');
    // El mismo día puede acreditarse a última hora: sigue retenido hasta que termine.
    expect(estadoLiberacion(pedido(), '2026-12-20')).toBe('pendiente');
    expect(estadoLiberacion(pedido(), '2026-12-21')).toBe('liberado');
  });

  it('sin plataforma, sin fecha o cancelado no hay liberación', () => {
    expect(estadoLiberacion(pedido({ plataforma: '' }), '2026-12-01')).toBeNull();
    expect(estadoLiberacion(pedido({ fechaLiberacion: '' }), '2026-12-01')).toBeNull();
    expect(estadoLiberacion(pedido({ estado: 'cancelado' }), '2026-12-01')).toBeNull();
  });

  it('lista lo que falta liberar, lo más próximo primero', () => {
    const pedidos = [
      pedido({ id: 3, fechaLiberacion: '2026-12-30' }),
      pedido({ id: 1, fechaLiberacion: '2026-12-18' }),
      pedido({ id: 2, fechaLiberacion: '2026-12-05' }), // ya liberado
      pedido({ id: 5, fechaLiberacion: '2026-12-10' }), // se libera hoy: todavía retenido
      pedido({ id: 4, plataforma: '' })
    ];
    expect(pendientesDeLiberar(pedidos, '2026-12-10').map((p) => p.id)).toEqual([5, 1, 3]);
  });

  it('muestra la fecha corta día/mes', () => {
    expect(fechaCorta('2026-12-05')).toBe('05/12');
    expect(fechaCorta('')).toBe('');
    expect(fechaCorta(undefined)).toBe('');
  });
});

describe('Dinero por liberar agrupado por plataforma y por día', () => {
  const retenidos = [
    pedido({ id: 1, plataforma: 'Mercado Libre', fechaLiberacion: '2026-12-20', costoPlataforma: 0, impuestosPlataforma: 0, envioPlataforma: 0 }),
    pedido({ id: 2, plataforma: 'Tienda Nube', fechaLiberacion: '2026-12-20', precioVenta: 5000, costoPlataforma: 500, impuestosPlataforma: 0, envioPlataforma: 0 }),
    pedido({ id: 3, plataforma: 'Mercado Libre', fechaLiberacion: '2026-12-18', precioVenta: 2000, costoPlataforma: 0, impuestosPlataforma: 0, envioPlataforma: 0 }),
    pedido({ id: 4, plataforma: 'Mercado Libre', fechaLiberacion: '2026-12-20', precioVenta: 1000, costoPlataforma: 0, impuestosPlataforma: 0, envioPlataforma: 0 })
  ];

  it('junta por plataforma (alfabético) con su total y la cantidad de pedidos', () => {
    const grupos = agruparLiberacionesPorPlataforma(retenidos);
    expect(grupos.map((g) => [g.plataforma, g.total, g.cantidad])).toEqual([['Mercado Libre', 13000, 3], ['Tienda Nube', 4500, 1]]);
  });

  it('dentro de cada plataforma, por día: el más próximo primero', () => {
    const [ml] = agruparLiberacionesPorPlataforma(retenidos);
    expect(ml.dias.map((d) => [d.fecha, d.total, d.cantidad])).toEqual([['2026-12-18', 2000, 1], ['2026-12-20', 11000, 2]]);
  });

  it('cada día trae sus pedidos, para llegar al dato por cliente', () => {
    const [ml] = agruparLiberacionesPorPlataforma(retenidos);
    expect(ml.dias[1].pedidos.map((x) => [x.pedido.id, x.monto])).toEqual([[1, 10000], [4, 1000]]);
  });

  it('filtrando por plataforma sólo queda esa', () => {
    const grupos = agruparLiberacionesPorPlataforma(retenidos, 'Tienda Nube');
    expect(grupos.map((g) => [g.plataforma, g.total])).toEqual([['Tienda Nube', 4500]]);
    expect(agruparLiberacionesPorPlataforma(retenidos, 'Etsy')).toEqual([]);
  });

  it('lista las plataformas con dinero retenido sin repetir', () => {
    expect(plataformasConLiberaciones(retenidos)).toEqual(['Mercado Libre', 'Tienda Nube']);
    expect(plataformasConLiberaciones([])).toEqual([]);
  });
});
