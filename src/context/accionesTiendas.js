import { doc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { proyeccionCatalogoProducto, refCatalogoProducto } from './documentos';
import { catalogoIdDe } from '../utils/tiendas';

// Aplica un plan de utils/moverATienda.js: cambia el `tiendaId` de los productos, pedidos, presupuestos y clientes
// que se mueven y de cada producto publicado mueve su copia del catálogo web (se borra la del catálogo de origen y
// se crea la del de destino). Los clientes "a copiar" quedan en las dos tiendas.
//
// Los batch de Firestore admiten 500 operaciones: se trocea en tandas de 400. Clientes, pedidos y presupuestos van
// ANTES que los productos: si algo falla a la mitad, los productos siguen en la tienda de origen y se puede volver a
// elegirlos (lo ya movido no se vuelve a tocar, porque el plan sólo mira lo que sigue en la tienda de origen).
export async function ejecutarMovimiento({ cuentaId, plan, origen, destino, getNewId }) {
  const ref = (coleccion, id) => doc(db, 'users', cuentaId, coleccion, String(id));
  const cambiarTienda = (coleccion) => (item) => (batch) => batch.update(ref(coleccion, item.id), { tiendaId: destino });
  const copiarCliente = (cliente) => {
    const id = getNewId();
    return (batch) => batch.set(ref('clientes', id), { ...cliente, id, tiendaId: destino });
  };

  const dependientes = [
    ...plan.clientes.aMover.map(cambiarTienda('clientes')),
    ...plan.clientes.aCopiar.map(copiarCliente),
    ...plan.pedidos.aMover.map(cambiarTienda('pedidos')),
    ...plan.presupuestos.aMover.map(cambiarTienda('presupuestos'))
  ];

  const productos = plan.productos.flatMap((p) => {
    const ops = [
      (batch) => batch.update(ref('biblioteca', p.id), { tiendaId: destino }),
      // La copia pública vive en el catálogo de su tienda: se borra la de origen (si no existe, no pasa nada)...
      (batch) => batch.delete(refCatalogoProducto(catalogoIdDe(cuentaId, origen), p.id))
    ];
    // ...y si el producto estaba publicado, se crea en el catálogo de destino.
    if (p.pub) {
      ops.push((batch) => batch.set(
        refCatalogoProducto(catalogoIdDe(cuentaId, destino), p.id),
        proyeccionCatalogoProducto({ ...p, tiendaId: destino })
      ));
    }
    return ops;
  });

  const escribir = async (operaciones) => {
    for (let i = 0; i < operaciones.length; i += 400) {
      const batch = writeBatch(db);
      operaciones.slice(i, i + 400).forEach((op) => op(batch));
      await batch.commit();
    }
  };
  await escribir(dependientes);
  await escribir(productos);
}
