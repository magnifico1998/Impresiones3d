// Un mismo archivo G-code / 3MF puede usarse en varios productos de la Biblioteca: se guarda una sola vez y la ficha
// users/{cuenta}/gcode/{id} lleva la lista en `productoIds`. Las fichas de un solo producto (todas las anteriores)
// no la tienen: vale su `productoId`, que queda como el producto con el que se subió.

export const productosDeArchivo = (ficha) =>
  (Array.isArray(ficha?.productoIds) ? ficha.productoIds : [ficha?.productoId]).filter(Boolean).map(String);

export const esDeProducto = (ficha, productoId) => productosDeArchivo(ficha).includes(String(productoId));

// Los archivos de un producto, vistos desde él: `productoId` pasa a ser el del producto que se está mirando, así un
// envío a la impresora queda registrado en ese producto y no en el que subió el archivo.
export const archivosDe = (productoId, fichas) =>
  fichas.filter((f) => esDeProducto(f, productoId)).map((f) => ({ ...f, productoId: String(productoId) }));

// Grupos de fichas que PUEDEN ser el mismo archivo (mismo formato y mismo tamaño, original y descomprimido). Que
// tengan el mismo contenido se confirma después comparando los archivos: dos distintos pueden pesar igual.
export function candidatosRepetidos(fichas) {
  const grupos = new Map();
  fichas.filter((f) => f.estado === 'listo').forEach((f) => {
    const clave = `${f.formato}|${f.bytesOriginal}|${f.bytesContenido}`;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(f);
  });
  return [...grupos.values()].filter((g) => g.length > 1);
}

const fechaDe = (f) => f.creadoEl?.toMillis?.() || 0;

// De un grupo de fichas con el MISMO contenido: cuál se conserva (la más usada; entre iguales, la más vieja), a qué
// productos queda asignada y cuáles se borran. Las que tienen un envío en curso (`enUso`) no se borran: el conector
// todavía las tiene que bajar.
export function planUnificar(grupo, enUso = new Set()) {
  const [conservar, ...resto] = [...grupo].sort((a, b) =>
    (enUso.has(b.id) - enUso.has(a.id)) || (productosDeArchivo(b).length - productosDeArchivo(a).length) || (fechaDe(a) - fechaDe(b)));
  const borrar = resto.filter((f) => !enUso.has(f.id));
  const productos = [...new Set([conservar, ...borrar].flatMap(productosDeArchivo))];
  return { conservar, borrar, productos, bytes: borrar.reduce((s, f) => s + (Number(f.bytes) || 0), 0) };
}
