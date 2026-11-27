import { describe, it, expect } from 'vitest';
import {
  TIENDA_PRINCIPAL, VISTA_TODAS, tiendaDe, listaTiendas, hayVariasTiendas, empresaDeTienda,
  filtrarPorTienda, catalogoIdDe, cuentaDeCatalogo, tiendaDeCatalogo, tiendaParaAlta
} from '../src/utils/tiendas';

const empresa = { nombre: 'Tienda Uno', cuit: '20-1', email: 'uno@mail.com', telefono: '111', logo: 'logo1', pais: 'AR' };
const cfgConDos = { tiendas: [{ id: 't2', nombre: 'Tienda Dos', telefono: '222', instagram: '@dos' }] };

describe('Varias tiendas en una cuenta', () => {
  it('lo que no trae tiendaId es de la tienda principal', () => {
    expect(tiendaDe({ id: 1 })).toBe(TIENDA_PRINCIPAL);
    expect(tiendaDe({ id: 1, tiendaId: 't2' })).toBe('t2');
    expect(tiendaDe(null)).toBe(TIENDA_PRINCIPAL);
  });

  it('con una sola tienda no hay pestañas; con dos, la principal va primero', () => {
    expect(hayVariasTiendas({})).toBe(false);
    expect(hayVariasTiendas({ tiendas: [] })).toBe(false);
    expect(hayVariasTiendas(cfgConDos)).toBe(true);
    expect(listaTiendas({}, empresa).map((t) => t.id)).toEqual([TIENDA_PRINCIPAL]);
    const lista = listaTiendas(cfgConDos, empresa);
    expect(lista.map((t) => t.nombre)).toEqual(['Tienda Uno', 'Tienda Dos']);
    expect(lista[0].principal).toBe(true);
  });

  it('nunca ofrece más de dos tiendas aunque haya datos de más', () => {
    const cfg = { tiendas: [{ id: 't2', nombre: 'A' }, { id: 't3', nombre: 'B' }] };
    expect(listaTiendas(cfg, empresa)).toHaveLength(2);
  });

  it('los datos de la segunda tienda pisan a los de la principal, y lo que falta cae a la principal', () => {
    const e = empresaDeTienda(empresa, cfgConDos, 't2');
    expect(e.nombre).toBe('Tienda Dos');
    expect(e.telefono).toBe('222');
    expect(e.instagram).toBe('@dos');
    // Sin email ni logo propios: los de la principal. El CUIT y el país son siempre de la cuenta.
    expect(e.email).toBe('uno@mail.com');
    expect(e.logo).toBe('logo1');
    expect(e.cuit).toBe('20-1');
    expect(e.pais).toBe('AR');
  });

  it('la principal (o una tienda que ya no existe) usa los datos de la cuenta tal cual', () => {
    expect(empresaDeTienda(empresa, cfgConDos, TIENDA_PRINCIPAL)).toBe(empresa);
    expect(empresaDeTienda(empresa, cfgConDos, 't9')).toBe(empresa);
  });

  it('filtra por la pestaña activa; "todas" no filtra', () => {
    const docs = [{ id: 1 }, { id: 2, tiendaId: 't2' }, { id: 3, tiendaId: TIENDA_PRINCIPAL }];
    expect(filtrarPorTienda(docs, VISTA_TODAS)).toHaveLength(3);
    expect(filtrarPorTienda(docs, TIENDA_PRINCIPAL).map((d) => d.id)).toEqual([1, 3]);
    expect(filtrarPorTienda(docs, 't2').map((d) => d.id)).toEqual([2]);
  });

  it('el catálogo de la segunda tienda es {cuenta}_t2 y se vuelve a la cuenta dueña', () => {
    expect(catalogoIdDe('abc123', TIENDA_PRINCIPAL)).toBe('abc123');
    expect(catalogoIdDe('abc123', 't2')).toBe('abc123_t2');
    expect(cuentaDeCatalogo('abc123_t2')).toBe('abc123');
    expect(cuentaDeCatalogo('abc123')).toBe('abc123');
    expect(tiendaDeCatalogo('abc123_t2')).toBe('t2');
    expect(tiendaDeCatalogo('abc123')).toBe(TIENDA_PRINCIPAL);
  });

  it('lo que se crea en "Todas" va a la principal; en una pestaña, a esa tienda', () => {
    expect(tiendaParaAlta(VISTA_TODAS)).toBe(TIENDA_PRINCIPAL);
    expect(tiendaParaAlta(undefined)).toBe(TIENDA_PRINCIPAL);
    expect(tiendaParaAlta('t2')).toBe('t2');
  });
});
