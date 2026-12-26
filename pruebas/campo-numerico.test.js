import { describe, it, expect } from 'vitest';
import { valorAlDejarVacio, numeroPegado } from '../src/utils/campoNumerico';

describe('campo numérico: con qué se completa un campo que quedó vacío', () => {
  it('sin mínimo, o con mínimo 0 o negativo, queda en 0', () => {
    expect(valorAlDejarVacio(undefined)).toBe(0);
    expect(valorAlDejarVacio('')).toBe(0);
    expect(valorAlDejarVacio('0')).toBe(0);
    expect(valorAlDejarVacio(0)).toBe(0);
    expect(valorAlDejarVacio('-5')).toBe(0);
  });

  it('con un mínimo mayor a 0 (una cantidad que no puede ser 0), queda en el mínimo', () => {
    expect(valorAlDejarVacio('1')).toBe(1);
    expect(valorAlDejarVacio(1)).toBe(1);
    expect(valorAlDejarVacio('50')).toBe(50);
    expect(valorAlDejarVacio('0.5')).toBe(0.5);
  });

  it('nunca devuelve vacío, null ni NaN', () => {
    for (const min of [undefined, null, '', 'abc', NaN, '1']) {
      expect(Number.isFinite(valorAlDejarVacio(min))).toBe(true);
    }
  });
});

describe('campo numérico: números pegados con el formato de acá', () => {
  const casos = [
    ['5.496,47', '5496.47'],
    ['$ 5.496,47', '5496.47'],
    ['$5.496,47 ARS', '5496.47'],
    ['1.234.567,89', '1234567.89'],
    ['5,496.47', '5496.47'],
    ['1,234,567.89', '1234567.89'],
    ['12,5', '12.5'],
    ['0,75', '0.75'],
    ['1.500', '1500'],
    ['12.500', '12500'],
    ['1.234.567', '1234567'],
    ['0.125', '0.125'],
    ['12.5', '12.5'],
    ['5496.47', '5496.47'],
    ['1500', '1500'],
    ['-3,5', '-3.5'],
    ['  7  ', '7']
  ];
  it.each(casos)('"%s" se interpreta como %s', (texto, esperado) => {
    expect(numeroPegado(texto)).toBe(esperado);
  });

  it('un texto sin número no se toca', () => {
    expect(numeroPegado('abc')).toBeNull();
    expect(numeroPegado('')).toBeNull();
    expect(numeroPegado(undefined)).toBeNull();
    expect(numeroPegado('$ ,.')).toBeNull();
  });
});
