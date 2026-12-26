import { describe, it, expect } from 'vitest';
import {
  unidadesAProducir, opcionesDeToma, alcanzaElStock, tomarDeStockEnPieza, deStockDeTomas, estadoSegunAvance
} from '../src/utils/usoStock';
import { estimarConsumoPedido, pedidoSinConsumo } from '../src/utils/consumoPedido';

const stock = [{ color: 'Rojo', colorSecundario: '', cantidad: 3 }, { color: 'Azul', colorSecundario: '', cantidad: 1 }];
const pieza = () => ({
  id: 1, nombre: 'Maceta', cantidad: 5, elaborados: 0, gramos: 100, desperdicio: 0,
  versiones: [
    { id: 'a', cantidad: 3, color: 'Rojo', colorSecundario: '', realizados: 0 },
    { id: 'b', cantidad: 2, color: 'Azul', colorSecundario: '', realizados: 1 }
  ]
});

describe('Usar productos en stock dentro de un pedido', () => {
  it('propone tomar lo que haya de cada color, sin pasarse de lo que falta hacer', () => {
    const ops = opcionesDeToma(stock, pieza());
    expect(ops.map((o) => [o.pendiente, o.disponible, o.propuesta])).toEqual([[3, 3, 3], [1, 1, 1]]);
  });

  it('un color sin stock no se puede tomar', () => {
    const p = pieza();
    p.versiones[0].color = 'Verde';
    expect(opcionesDeToma(stock, p)[0]).toMatchObject({ disponible: 0, propuesta: 0 });
  });

  it('dos versiones del mismo color se reparten el stock en orden', () => {
    const p = { ...pieza(), versiones: [{ id: 'a', cantidad: 2, color: 'Rojo', colorSecundario: '', realizados: 0 }, { id: 'b', cantidad: 2, color: 'Rojo', colorSecundario: '', realizados: 0 }] };
    expect(opcionesDeToma(stock, p).map((o) => o.propuesta)).toEqual([2, 1]);
  });

  it('controla que alcance el stock, también entre varias versiones del mismo color', () => {
    expect(alcanzaElStock(stock, [{ color: 'Rojo', unidades: 3 }])).toBe(true);
    expect(alcanzaElStock(stock, [{ color: 'Rojo', unidades: 2 }, { color: 'Rojo', unidades: 2 }])).toBe(false);
    expect(alcanzaElStock(stock, [{ color: 'Verde', unidades: 1 }])).toBe(false);
  });

  it('tomar de stock marca las unidades como hechas y como de stock', () => {
    const nueva = tomarDeStockEnPieza(pieza(), [{ versionId: 'a', unidades: 2 }, { versionId: 'b', unidades: 1 }]);
    expect(nueva.versiones.map((v) => [v.deStock, v.realizados])).toEqual([[2, 2], [1, 2]]);
    expect(nueva.elaborados).toBe(4);
    expect(nueva.completada).toBe(false);
    // Tomando todo lo que falta, la pieza queda completa.
    expect(tomarDeStockEnPieza(pieza(), [{ versionId: 'a', unidades: 3 }, { versionId: 'b', unidades: 1 }]).completada).toBe(true);
  });

  it('nunca toma más de lo que falta hacer ni cambia otras versiones', () => {
    const nueva = tomarDeStockEnPieza(pieza(), [{ versionId: 'a', unidades: 50 }]);
    expect(nueva.versiones[0]).toMatchObject({ deStock: 3, realizados: 3 });
    expect(nueva.versiones[1]).toBe(pieza().versiones[1] && nueva.versiones[1]);
    expect(nueva.versiones[1].deStock).toBeUndefined();
  });

  it('acumula lo tomado en pedidos que ya usaron stock', () => {
    const una = tomarDeStockEnPieza(pieza(), [{ versionId: 'a', unidades: 1 }]);
    const dos = tomarDeStockEnPieza(una, [{ versionId: 'a', unidades: 1 }]);
    expect(dos.versiones[0]).toMatchObject({ deStock: 2, realizados: 2 });
  });

  it('arma lo que se descuenta del stock del producto, por color', () => {
    expect(deStockDeTomas(pieza(), [{ versionId: 'a', unidades: 2 }, { versionId: 'b', unidades: 9 }, { versionId: 'x', unidades: 1 }]))
      .toEqual([{ color: 'Rojo', colorSecundario: '', deStock: 2 }, { color: 'Azul', colorSecundario: '', deStock: 1 }]);
  });

  it('cuenta lo que hay que fabricar: lo que sale de stock no consume insumos', () => {
    expect(unidadesAProducir(pieza())).toBe(5);
    expect(unidadesAProducir(tomarDeStockEnPieza(pieza(), [{ versionId: 'a', unidades: 3 }]))).toBe(2);
  });

  it('el consumo de insumos del pedido deja afuera las unidades de stock', () => {
    const cfg = { colores: [{ nombre: 'Rojo', hex: '#ff0000' }, { nombre: 'Azul', hex: '#0000ff' }] };
    const antes = estimarConsumoPedido({ piezas: [pieza()] }, [], cfg).lineas;
    expect(antes.map((l) => l.gramos)).toEqual([300, 200]);
    const conStock = tomarDeStockEnPieza(pieza(), [{ versionId: 'a', unidades: 3 }, { versionId: 'b', unidades: 0 }]);
    const despues = estimarConsumoPedido({ piezas: [conStock] }, [], cfg).lineas;
    // La versión Rojo salió toda de stock: sólo queda el Azul.
    expect(despues.map((l) => [l.colorNombre, l.gramos])).toEqual([['Azul', 200]]);
  });

  it('un pedido hecho sólo con stock no tiene nada que descontar', () => {
    const todo = tomarDeStockEnPieza({ ...pieza(), versiones: [{ id: 'a', cantidad: 3, color: 'Rojo', colorSecundario: '', realizados: 0 }], cantidad: 3 }, [{ versionId: 'a', unidades: 3 }]);
    expect(pedidoSinConsumo({ piezas: [todo] }, [])).toBe(true);
    expect(pedidoSinConsumo({ piezas: [pieza()] }, [])).toBe(false);
    // Una pieza sin cantidades cargadas no se toma como "toda de stock".
    expect(pedidoSinConsumo({ piezas: [{ nombre: 'Soporte' }] }, [])).toBe(false);
    // Con insumos propios del pedido, sí hay qué descontar.
    expect(pedidoSinConsumo({ piezas: [todo], insumos: [{ nombre: 'Caja' }] }, [])).toBe(false);
  });

  it('el estado de un pedido nuevo sigue lo ya hecho', () => {
    expect(estadoSegunAvance([{ cantidad: 2, elaborados: 2 }])).toBe('listo');
    expect(estadoSegunAvance([{ cantidad: 2, elaborados: 2 }, { cantidad: 1, elaborados: 0 }])).toBe('progreso');
    expect(estadoSegunAvance([{ cantidad: 2, elaborados: 0 }])).toBe('pendiente');
    expect(estadoSegunAvance([])).toBe('pendiente');
  });
});
