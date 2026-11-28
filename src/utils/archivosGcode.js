import { arrayUnion, collection, deleteDoc, doc, getDocs, onSnapshot, query, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytesResumable } from 'firebase/storage';
import { db, storage } from '../firebase';
import { archivosDe, candidatosRepetidos, planUnificar, productosDeArchivo } from './archivosCompartidos';

// Archivos G-code de los productos de la Biblioteca.
//
//   1. Se crea la ficha users/{cuenta}/gcode/{archivoId} (producto,
//      nombre, formato, impresora).
//   2. El navegador sube el archivo con una compresión rápida a
//      users/{cuenta}/gcode-entrada/{archivoId}: un .gcode en gzip (nativo
//      del navegador), un .3mf tal cual (ya es un zip).
//   3. La función onGcodeSubido lo recomprime al máximo (Brotli), controla el
//      cupo del plan y completa la ficha (estado 'listo' o 'error' con el
//      motivo). Un .3mf (el .gcode.3mf de Bambu Studio) se guarda entero
//      para poder mandarlo después a la impresora tal cual.
//   4. Al bajarlo se descomprime acá y se entrega con su nombre original.
// Un archivo se puede usar en varios productos (utils/archivosCompartidos.js): subir uno idéntico a otro ya
// guardado (misma huella SHA-256) no lo vuelve a subir, sólo lo asigna al producto.
// El espacio usado lo lleva la función en suscripcion/actual.gcodeBytes.

export const GB = 1024 ** 3;
export const EXTENSIONES_GCODE = '.gcode,.gco,.3mf';

export const formatoDe = (nombre) => (/\.3mf$/i.test(nombre) ? '3mf' : 'gcode');
export const esArchivoGcode = (nombre) => /\.(gcode|gco|3mf)$/i.test(nombre || '');

const normaliza = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();

// Producto de la Biblioteca al que corresponde una pieza de un pedido. Las
// piezas nuevas guardan su bibliotecaId; las de pedidos anteriores no, y se
// buscan por nombre (la Biblioteca no admite dos productos con el mismo
// nombre). Sin coincidencia, es una pieza libre o de la Calculadora: null.
export function productoDePieza(pieza, biblioteca) {
  if (pieza?.bibliotecaId != null) {
    const porId = biblioteca.find((b) => String(b.id) === String(pieza.bibliotecaId));
    if (porId) return porId;
  }
  const nombre = normaliza(pieza?.nombre);
  return nombre ? (biblioteca.find((b) => normaliza(b.nombre) === nombre) || null) : null;
}

// Archivos de un producto que ya se pueden usar (terminaron de comprimirse).
export const archivosListosDe = (productoId, fichas) =>
  archivosDe(productoId, fichas).filter((f) => f.estado === 'listo');

// Cupo del plan en bytes (vacío o 0 = sin espacio).
// Una cuenta en prueba SIN plan asignado (sin suscripcion.planId) tiene 200 MB para
// probarlo; con un plan asignado, el que diga plan.limites.gcodeGB (vacío = 0), aunque el
// documento del plan no haya cargado o no exista. Misma regla en functions/triggers/onGcodeSubido.js.
export const CUPO_GCODE_PRUEBA = 200 * 1024 * 1024;
export const cupoGcode = (plan, suscripcion) => (
  !suscripcion?.planId && suscripcion?.estado === 'trial'
    ? CUPO_GCODE_PRUEBA
    : Math.max(0, Number(plan?.limites?.gcodeGB) || 0) * GB
);

export function formatoBytes(n) {
  const b = Number(n) || 0;
  if (b >= GB) return `${(b / GB).toLocaleString('es-AR', { maximumFractionDigits: 2 })} GB`;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

// Escucha las fichas de la cuenta. Devuelve la función para dejar de escuchar.
export function escucharArchivosGcode(cuentaId, alCambiar) {
  return onSnapshot(
    collection(db, 'users', cuentaId, 'gcode'),
    (snap) => alCambiar(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => console.error('Error al escuchar los archivos G-code:', err)
  );
}

async function gzip(file) {
  const flujo = file.stream().pipeThrough(new CompressionStream('gzip'));
  return new Blob([await new Response(flujo).arrayBuffer()]);
}

const aHex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (datos) => aHex(await crypto.subtle.digest('SHA-256', datos));

// Usa en más productos un archivo ya guardado: no ocupa más espacio.
export const compartirArchivoGcode = (cuentaId, archivo, productoIds) =>
  updateDoc(doc(db, 'users', cuentaId, 'gcode', archivo.id), {
    // Con los que ya tenía: una ficha vieja todavía no tiene la lista y arrayUnion la crearía sólo con los nuevos.
    productoIds: arrayUnion(...productosDeArchivo(archivo), ...productoIds.map(String))
  });

// Saca el archivo de un producto. Si era el único que lo usaba, se borra.
export async function quitarArchivoDeProducto(cuentaId, archivo, productoId) {
  const quedan = productosDeArchivo(archivo).filter((id) => id !== String(productoId));
  if (!quedan.length) return borrarArchivoGcode(cuentaId, archivo);
  return updateDoc(doc(db, 'users', cuentaId, 'gcode', archivo.id), { productoIds: quedan });
}

// Sube un archivo para un producto. alProgreso(0..1) mientras sube.
// Devuelve { id, compartido }: compartido es la ficha existente si el archivo ya estaba guardado.
export async function subirArchivoGcode({ cuentaId, productoId, file, impresora, alProgreso }) {
  const formato = formatoDe(file.name);
  const hash = await sha256(await file.arrayBuffer());
  const iguales = await getDocs(query(collection(db, 'users', cuentaId, 'gcode'), where('hash', '==', hash)));
  const existente = iguales.docs.map((d) => ({ id: d.id, ...d.data() })).find((f) => f.formato === formato && f.estado !== 'error');
  if (existente) {
    await compartirArchivoGcode(cuentaId, existente, [productoId]);
    return { id: existente.id, compartido: existente };
  }
  const fichaRef = doc(collection(db, 'users', cuentaId, 'gcode'));
  await setDoc(fichaRef, {
    productoId: String(productoId),
    nombre: file.name.slice(0, 200),
    formato,
    impresora: impresora || null,
    bytesOriginal: file.size,
    hash,
    estado: 'subiendo',
    creadoEl: Timestamp.now()
  });
  try {
    const usarGzip = formato === 'gcode' && typeof CompressionStream !== 'undefined';
    const datos = usarGzip ? await gzip(file) : file;
    const tarea = uploadBytesResumable(ref(storage, `users/${cuentaId}/gcode-entrada/${fichaRef.id}`), datos, {
      contentType: 'application/octet-stream',
      customMetadata: { comprimido: usarGzip ? 'gzip' : 'no' }
    });
    await new Promise((resolve, reject) => {
      tarea.on('state_changed', (s) => alProgreso?.(s.totalBytes ? s.bytesTransferred / s.totalBytes : 0), reject, resolve);
    });
    return { id: fichaRef.id, compartido: null };
  } catch (e) {
    await deleteDoc(fichaRef).catch(() => {});
    throw e;
  }
}

export const cambiarImpresoraGcode = (cuentaId, archivoId, impresora) =>
  updateDoc(doc(db, 'users', cuentaId, 'gcode', archivoId), { impresora: impresora || null });

export async function borrarArchivoGcode(cuentaId, archivo) {
  if (archivo.estado === 'listo') {
    await deleteObject(ref(storage, `users/${cuentaId}/gcode/${archivo.id}.br`)).catch((e) => {
      if (e?.code !== 'storage/object-not-found') throw e;
    });
  }
  await deleteDoc(doc(db, 'users', cuentaId, 'gcode', archivo.id));
}

// Contenido original del archivo (para bajarlo o, más adelante, mandarlo a
// la impresora): un .gcode tal cual; un .3mf armado de nuevo como zip normal.
export async function contenidoArchivoGcode(cuentaId, archivo) {
  const comprimido = new Uint8Array(await getBytes(ref(storage, `users/${cuentaId}/gcode/${archivo.id}.br`)));
  const { default: decompress } = await import('brotli/decompress');
  const contenido = decompress(comprimido);
  if (archivo.formato !== '3mf') return contenido;
  const { unzipSync, zipSync } = await import('fflate');
  return zipSync(unzipSync(contenido), { level: 6 });
}

export async function descargarArchivoGcode(cuentaId, archivo) {
  const contenido = await contenidoArchivoGcode(cuentaId, archivo);
  const url = URL.createObjectURL(new Blob([contenido], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = archivo.nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Huella del CONTENIDO de un archivo guardado, para comparar los que se subieron antes de que se anotara el hash.
// Un .3mf se compara por lo que tiene adentro: el zip guardado lleva la fecha en que se procesó.
async function huellaGuardada(cuentaId, archivo) {
  const comprimido = new Uint8Array(await getBytes(ref(storage, `users/${cuentaId}/gcode/${archivo.id}.br`)));
  const { default: decompress } = await import('brotli/decompress');
  const contenido = decompress(comprimido);
  if (archivo.formato !== '3mf') return sha256(contenido);
  const { unzipSync } = await import('fflate');
  const partes = unzipSync(contenido);
  const huellas = [];
  for (const nombre of Object.keys(partes).sort()) huellas.push(`${nombre}:${await sha256(partes[nombre])}`);
  return sha256(new TextEncoder().encode(huellas.join('\n')));
}

// Busca archivos guardados más de una vez. Baja sólo los que coinciden en formato y tamaño, para confirmar que son
// iguales. enUso: ids con un envío en curso. alProgreso(hechos, total). Devuelve los planes (ver planUnificar).
export async function buscarRepetidos(cuentaId, fichas, enUso, alProgreso) {
  const candidatos = candidatosRepetidos(fichas);
  const total = candidatos.reduce((s, g) => s + g.length, 0);
  let hechos = 0;
  const planes = [];
  for (const grupo of candidatos) {
    const porHuella = new Map();
    for (const archivo of grupo) {
      alProgreso?.(++hechos, total);
      const huella = await huellaGuardada(cuentaId, archivo);
      if (!porHuella.has(huella)) porHuella.set(huella, []);
      porHuella.get(huella).push(archivo);
    }
    for (const iguales of porHuella.values()) {
      if (iguales.length < 2) continue;
      const plan = planUnificar(iguales, enUso);
      if (plan.borrar.length) planes.push(plan);
    }
  }
  return planes;
}

// Primero se asignan los productos al que queda y recién después se borran las copias: si algo falla en el medio,
// ningún producto se queda sin su archivo.
export async function unificarRepetidos(cuentaId, planes) {
  for (const plan of planes) {
    await compartirArchivoGcode(cuentaId, plan.conservar, plan.productos);
    for (const copia of plan.borrar) await borrarArchivoGcode(cuentaId, copia);
  }
}
