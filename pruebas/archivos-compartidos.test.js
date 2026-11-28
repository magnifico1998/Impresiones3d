import { describe, it, expect } from 'vitest';
import { productosDeArchivo, archivosDe, candidatosRepetidos, planUnificar } from '../src/utils/archivosCompartidos';

const ficha = (id, extra = {}) => ({
  id, productoId: '1', formato: 'gcode', estado: 'listo', bytesOriginal: 100, bytesContenido: 100, bytes: 10,
  creadoEl: { toMillis: () => Number(id.slice(1)) }, ...extra
});

describe('Archivos G-code compartidos entre productos', () => {
  it('una ficha vieja es de su productoId; con productoIds, vale la lista', () => {
    expect(productosDeArchivo(ficha('f1'))).toEqual(['1']);
    expect(productosDeArchivo(ficha('f1', { productoIds: ['2', '3'] }))).toEqual(['2', '3']);
  });

  it('cada producto ve sus archivos, con su propio productoId', () => {
    const fichas = [ficha('f1', { productoIds: ['1', '2'] }), ficha('f2')];
    expect(archivosDe(2, fichas)).toEqual([{ ...fichas[0], productoId: '2' }]);
    expect(archivosDe('1', fichas).map((f) => f.id)).toEqual(['f1', 'f2']);
    // Quitado del producto que lo subió: ya no lo ve.
    expect(archivosDe('1', [ficha('f3', { productoIds: ['2'] })])).toEqual([]);
  });

  it('son candidatos los del mismo formato y tamaño que ya están guardados', () => {
    const fichas = [
      ficha('f1'), ficha('f2'),
      ficha('f3', { bytesOriginal: 101 }), ficha('f4', { formato: '3mf' }), ficha('f5', { estado: 'error' })
    ];
    expect(candidatosRepetidos(fichas).map((g) => g.map((f) => f.id))).toEqual([['f1', 'f2']]);
  });

  it('al unificar se conserva la más usada y junta los productos', () => {
    const grupo = [ficha('f1', { productoId: '1' }), ficha('f2', { productoIds: ['2', '3'] }), ficha('f3', { productoId: '1' })];
    const plan = planUnificar(grupo);
    expect(plan.conservar.id).toBe('f2');
    expect(plan.borrar.map((f) => f.id)).toEqual(['f1', 'f3']);
    expect(plan.productos.sort()).toEqual(['1', '2', '3']);
    expect(plan.bytes).toBe(20);
  });

  it('entre iguales se conserva la más vieja', () => {
    expect(planUnificar([ficha('f9'), ficha('f2')]).conservar.id).toBe('f2');
  });

  it('un archivo con un envío en curso no se borra', () => {
    const grupo = [ficha('f1', { productoId: '1' }), ficha('f2', { productoId: '2' }), ficha('f3', { productoId: '3' })];
    const plan = planUnificar(grupo, new Set(['f2', 'f3']));
    expect(plan.conservar.id).toBe('f2');
    expect(plan.borrar.map((f) => f.id)).toEqual(['f1']);
    // El que queda sin borrar conserva su producto en su propia ficha.
    expect(plan.productos.sort()).toEqual(['1', '2']);
  });
});
