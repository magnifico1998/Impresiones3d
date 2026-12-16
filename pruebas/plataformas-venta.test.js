import { describe, it, expect } from 'vitest';
import {
  PLATAFORMAS_POR_DEFECTO, plataformasDe, cargosDePedido, gananciaDePedido, montoALiberar, estadoLiberacion,
  pendientesDeLiberar, fechaCorta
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

  it('el dinero está retenido hasta la fecha de liberación', () => {
    expect(estadoLiberacion(pedido(), '2026-12-19')).toBe('pendiente');
    // El día de la fecha ya está acreditado.
    expect(estadoLiberacion(pedido(), '2026-12-20')).toBe('liberado');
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
      pedido({ id: 4, plataforma: '' })
    ];
    expect(pendientesDeLiberar(pedidos, '2026-12-10').map((p) => p.id)).toEqual([1, 3]);
  });

  it('muestra la fecha corta día/mes', () => {
    expect(fechaCorta('2026-12-05')).toBe('05/12');
    expect(fechaCorta('')).toBe('');
    expect(fechaCorta(undefined)).toBe('');
  });
});
