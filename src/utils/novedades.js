// Novedades de la plataforma: lo que muestra el aviso "Novedades" al entrar
// (components/ModalNovedades.jsx). Una entrada por versión MAYOR (cambios
// funcionales o de negocio, ver "Versión" en CLAUDE.md), de la más nueva a
// la más vieja. Sólo lo que cambia para los suscriptores: ni lo estético o
// correctivo, ni lo que sólo afecta al panel de administración.
//   items: { texto }

export const NOVEDADES = [
  {
    version: 28,
    fecha: '2026-12-26',
    items: [
      { texto: 'Fabricar para stock: en Productos en stock, el botón "Fabricar" suma las unidades que hiciste (por color) y, con el inventario prendido, descuenta de tus rollos e insumos lo que gastaste, con el mismo paso que al completar un pedido.' },
      { texto: 'Usar el stock en los pedidos: al armar un pedido desde la Biblioteca podés tomar del stock lo que haya de cada color, y en el detalle del pedido cada pieza con stock tiene "Usar stock". Esas unidades salen del stock, quedan hechas en el pedido y no vuelven a descontar insumos.' }
    ]
  },
  {
    version: 27,
    fecha: '2026-12-16',
    items: [
      { texto: 'Plataforma de venta en los pedidos: elegí por dónde vendiste (Mercado Libre, Tienda Nube y las que agregues en Configuración) y cargá lo que te cobra: costo de venta, impuestos, envío a tu cargo y el día en que te libera el dinero. La ganancia del pedido y la del Resumen ya descuentan esos cargos, y el Resumen muestra cuánta plata tenés retenida por liberar y cuándo te la acreditan.' }
    ]
  },
  {
    version: 26,
    fecha: '2026-11-28',
    items: [
      { texto: 'Un mismo archivo G-code o 3MF ahora sirve para varios productos y ocupa espacio una sola vez: desde 📄 de un producto usás uno ya subido o compartís el suyo con otros, al subir uno repetido no se duplica, y "Buscar archivos repetidos" junta las copias que ya tenías y te libera espacio.' },
      { texto: 'Pasá pedidos y presupuestos de una tienda a otra uno por uno o de a varios: tildalos en la lista y tocá "Mover a…". Sus clientes los acompañan, y un pedido viaja junto con el presupuesto del que nació.' }
    ]
  },
  {
    version: 25,
    fecha: '2026-11-27',
    items: [
      { texto: 'Mover a otra tienda: si ya tenías productos, pedidos y clientes cargados, la herramienta (Mi emprendimiento → Tiendas) los pasa a la segunda tienda. Los productos van con su stock y su catálogo web, y se llevan los pedidos, presupuestos y clientes que dependen de ellos; si un pedido tiene productos de las dos tiendas, elegís dónde queda.' },
      { texto: 'La segunda tienda ahora también puede tener su dirección propia para el catálogo (manager3d.com.ar/nombre), igual que la principal.' }
    ]
  },
  {
    version: 24,
    fecha: '2026-11-27',
    items: [
      { texto: 'Dos emprendimientos en la misma cuenta: en Mi emprendimiento → "Tiendas" sumás una segunda tienda con su propio nombre, logo y contacto. Pedidos, presupuestos, clientes, biblioteca y catálogo web quedan separados por tienda, con pestañas [Todas | Tienda A | Tienda B] arriba de cada pantalla. Las impresoras, los tiempos estimados, las compras, la facturación, los colores y el equipo se comparten. Cada tienda tiene su propio link de catálogo, y sus PDF y avisos salen con sus datos.' }
    ]
  },
  {
    version: 22,
    fecha: '2026-11-18',
    items: [
      { texto: 'Vista previa 3D del G-code en la Calculadora: al importar un archivo, el botón "Ver en 3D" muestra la pieza como la va a imprimir. La podés girar para ver todas sus caras, acercar, mirarla de frente, de arriba o de costado, recorrerla capa por capa y colorearla por parte de la pieza (paredes, relleno, soportes) o por altura. En los 3MF de Bambu con varias placas elegís cuál ver.' },
      { texto: 'Personalizá tus pantallas: cada persona del equipo puede subir, bajar u ocultar secciones del menú lateral y de pantallas como el Resumen, la Calculadora, Configuración, Mi emprendimiento, el Catálogo web y el detalle del pedido y del presupuesto. Se guarda en tu usuario y te acompaña en tus otros dispositivos, sin cambiar lo que ven los demás.' }
    ]
  },
  {
    version: 21,
    fecha: '2026-11-18',
    items: [
      { texto: 'Calculadora más directa: al subir un G-code o un 3MF los datos van solos a la calculadora, sin apretar "Aplicar". Podés sumar varios archivos al mismo producto, y en los 3MF de Bambu, tildar o destildar placas recalcula el costo al instante. Cuando el archivo trae varios materiales, elegís el filamento de cada uno directamente en la tarjeta Filamentos.' },
      { texto: 'Detalle del pedido y del presupuesto con resumen rápido: arriba ves lo principal (estado, avance de fabricación, total, saldo y envío en el pedido; interesado, productos y total en el presupuesto) y el resto está en secciones que se abren de a una y recuerdan en tu navegador cómo las dejaste, así no hace falta desplazarse tanto.' },
      { texto: 'En Productos en stock podés filtrar por categoría y subcategoría, junto con el buscador y "Sólo con stock".' }
    ]
  },
  {
    version: 20,
    fecha: '2026-11-06',
    items: [
      { texto: 'Nueva herramienta "Jarros porta-lata" (en Herramientas): diseñá un jarro para tu lata (elegís la medida o escribís el diámetro y el alto del hueco) con silueta editable, asa de curva libre (pegada o desmontable con encastre), cartel con el nombre (varios renglones, que se arrastra sobre el jarro y se puede repetir), emblemas con símbolos, tu propio SVG o uno dibujado con simetrías, aros con remaches, texturas del cuerpo (duelas de madera y las del modificador de superficies) y complementos del asa (envoltura, collarines, descanso del pulgar, símbolo y placas). Las piezas que no dan la vuelta entera salen desmontables para imprimirlas por separado, y exportás 3MF a color, proyecto de Bambu Studio A1, STL, ZIP por piezas o una placa de impresión.' },
      { texto: 'Estilos listos (Cervecero, Vikingo, Navideño y más), diseños de jarro guardados en tu cuenta o compartidos como archivo, y biblioteca de símbolos propios.' },
      { texto: 'En el jarro, la vista previa de impresión estima el material por color, el tiempo y el costo con los valores de tu Configuración, y "Guardar en la Biblioteca" crea el producto con esos costos, la foto del modelo y el 3MF.' },
      { texto: 'En todas las herramientas las opciones son tarjetas plegables que arrancan cerradas, así la pantalla no se hace tan larga, y elegir archivos ahora es un botón bien visible.' }
    ]
  },
  {
    version: 19,
    fecha: '2026-10-27',
    items: [
      { texto: 'Nueva herramienta "Separar por colores": cargá un STL o 3MF, marcá la zona de cada color con la varita (sigue las formas del modelo) o con pincel, y Manager3D arma piezas cerradas para imprimir cada color por separado, con perno, doble perno o llave de alineación y la holgura justa para PLA, PETG, ABS o TPU. Exportás un STL por pieza o un 3MF a color que se abre armado en Bambu Studio u Orca. Todo pasa en tu computadora: el archivo no se sube.' }
    ]
  },
  {
    version: 18,
    fecha: '2026-10-20',
    items: [
      { texto: 'Carga masiva de productos en la Biblioteca: con "Cargar productos desde ZIP" subís hasta 50 productos sin impresión de una vez, con su stock por color, precio y hasta 15 fotos cada uno. Bajás una plantilla, la completás en Excel (una fila por color), la juntás con las fotos en un ZIP y antes de importar ves una vista previa con los errores: podés destildar productos o cancelar sin que se suba nada. Se rechazan los productos que ya existen o que usan un color que no está en Configuración.' },
      { texto: 'Hasta 15 imágenes por producto (antes eran 6), para los casos con muchas versiones por color.' }
    ]
  },
  {
    version: 17,
    fecha: '2026-10-19',
    items: [
      { texto: 'Productos sin impresión en la Biblioteca: cargá lo que vendés pero no imprimís (reventa, accesorios, insumos) con su costo de compra y un margen. El precio sale recomendado pero lo podés editar, y el costo lo actualizás a mano. Se usan en pedidos, presupuestos, stock y catálogo como cualquier producto; no entran en "Actualizar precios" ni descuentan filamento.' },
      { texto: 'Dirección propia para tu catálogo web: elegí un nombre único en Catálogo web → "Dirección de tu catálogo" y compartí manager3d.com.ar/tu-nombre, con vista previa al compartirlo por WhatsApp.' },
      { texto: 'Mejor vista en el celular: la app y el catálogo se adaptan al ancho de la pantalla, sin tener que desplazar de costado.' }
    ]
  },
  {
    version: 16,
    fecha: '2026-10-17',
    items: [
      { texto: 'Tienda con stock: nuevo formato del catálogo web (Catálogo web → Formato), con las categorías arriba como menú desplegable, fotos grandes y botón Comprar. La nueva sección Productos en stock (se activa en Configuración) guarda cuántas unidades terminadas tenés de cada producto y color: la tienda muestra primero lo que hay y deja pedir el resto a pedido. Al importar la compra como pedido, lo que salió de stock queda completado y descuenta el stock, y lo que falta fabricar queda pendiente.' },
      { texto: 'Aviso por mail al cliente cuando su pedido está listo: se activa en Configuración → Avisos a clientes, se manda una sola vez por pedido y sólo a los clientes con mail cargado. En la ficha de cada cliente podés marcar "No enviarle notificaciones por mail" (vale para todos los avisos, menos las facturas de ARCA).' },
      { texto: 'En la lista de Presupuestos, bajo el nombre del cliente se ven también los productos que incluye cada presupuesto.' }
    ]
  },
  {
    version: 15,
    fecha: '2026-10-11',
    items: [
      { texto: 'Presupuestos con imágenes: adjuntá renders, fotos o planos, cada uno con su comentario. Salen en hojas de anexo al final del PDF, de 1, 2 o 4 imágenes por hoja a elección (una grande para lo que tiene detalle, cuatro para cosas simples).' },
      { texto: 'Los logos rectangulares ya no se deforman en los PDF: se ven enteros y podés elegir su tamaño en Mi emprendimiento → Logo. En el catálogo web el logo también respeta su proporción.' },
      { texto: 'Desde un pedido, el botón 🖨 Enviar muestra todos los archivos G-code del producto y marca los que ya mandaste, para no repetirlos por error (podés mandarlos de nuevo si querés).' },
      { texto: 'Pedidos del mismo cliente: si cargás o te llega del catálogo un pedido para alguien que ya tiene uno abierto, la app te avisa, y desde el detalle del pedido podés unirlos ("Unir pedidos"): se suman las piezas, el precio y lo abonado, y el otro pedido queda cancelado como unido.' },
      { texto: 'Notas internas en cada producto de la Biblioteca (tipo de filamento, detalles de la impresión…): son privadas, no se ven en el catálogo. Desde un pedido, el botón 📝 Notas de cada pieza las muestra.' },
      { texto: 'Si agregás productos a un pedido y lo cerrás sin guardar, esos productos se quitan y el pedido vuelve a como estaba.' },
      { texto: 'Los formularios ya no se cierran al hacer clic afuera por error: se cierran con sus botones o con Esc (si tocaste algo, te pregunta antes de cerrar sin guardar).' },
      { texto: 'Números y plata con separador de miles en toda la app, y los campos de plata se ven con formato ($ 15.000) cuando no los estás editando.' },
      { texto: 'Impresión directa más simple: en el conector elegís la marca de tu impresora (Bambu, Anycubic, Creality, Elegoo, Prusa…) y el archivo se abre en el programa de laminado de esa marca, donde lo revisás y lo mandás a imprimir con su flujo oficial. Un proyecto .3mf sin laminar siempre va al slicer.' },
      { texto: 'En las listas de archivos de tus productos, cada tipo se distingue con su ícono y su color: 📄 G-code, 📦 3MF laminado y 🧩 Proyecto 3MF.' },
      { texto: 'Paletas de colores: nueva paleta minimalista "Tranqui" y, en la paleta personalizada de la app y en la del catálogo, ahora también podés elegir el color de los textos de apoyo y de las etiquetas. El panel del conector toma los colores de tu paleta.' },
      { texto: 'Podés instalar Manager3D como app, con acceso directo en tu PC (botón "Instalar app" arriba, en Chrome o Edge).' },
      { texto: 'Cuando hay una versión nueva, la app te avisa para que recargues; y si programamos una actualización, te avisa con anticipación para que guardes y cierres antes.' }
    ]
  },
  {
    version: 13,
    fecha: '2026-10-06',
    items: [
      { texto: 'Catálogo web, nueva tarjeta "Marca del catálogo": elegí el tamaño de tu logo (para que se vea bien aunque tenga colores claros) y escribí un texto destacado debajo del nombre, como un eslogan o un gancho comercial: hasta 3 líneas y con el tamaño que quieras.' },
      { texto: 'Cuando un cliente te manda un pedido desde el catálogo, ahora tiene un botón "Volver al catálogo" para seguir mirando.' },
      { texto: 'BETA, todavía en desarrollo: impresión directa. Guardá el G-code de tus productos en la Biblioteca (botón 📄) y mandalo a tu impresora desde ahí. Para eso instalás el Manager3D Conector en una PC de tu taller (lo bajás en Configuración → Impresión directa). Funciona con Anycubic Kobra y con Bambu Lab (abriendo el archivo en Bambu Studio); las impresoras con Klipper, como las Creality, están en prueba. Con cualquier otra podés guardar el archivo en una carpeta, por ejemplo la tarjeta SD. El espacio para G-code depende de tu plan; durante la prueba tenés 200 MB.' },
      { texto: 'BETA: en el detalle de un pedido, las piezas cuyo producto tiene G-code muestran el botón 🖨 Enviar para mandarlo a imprimir, con los colores pedidos como recordatorio.' }
    ]
  },
  {
    version: 12,
    fecha: '2026-10-03',
    items: [
      { texto: 'Facturación y monotributo (Mi emprendimiento → Facturación ARCA): lo facturado por mes, el acumulado de los últimos 12 meses contra el tope de tu categoría y la proyección a la próxima recategorización.' },
      { texto: 'Podés cargar los ingresos que facturaste fuera de Manager3D para que el acumulado sea completo.' },
      { texto: 'Recorrido guiado por la app: te muestra dónde configurar tus costos, cómo calcular una pieza desde el G-code y cómo cargar pedidos. Lo abrís cuando quieras con el botón 🧭 Recorrido, arriba a la derecha.' },
      { texto: 'Al entrar te mostramos las novedades desde tu último ingreso. Para volver a verlas, tocá la versión arriba a la izquierda.' }
    ]
  },
  {
    version: 11,
    fecha: '2026-10-02',
    items: [
      { texto: 'Datos bancarios (Mi emprendimiento): CBU/CVU, alias, titular y banco salen al pie de los PDF de presupuestos y pedidos para que te transfieran.' },
      { texto: 'Al descontar un pedido del inventario, buscá el rollo escribiendo el color o el tipo.' },
      { texto: 'Si un pedido no consumió nada, "Confirmar sin descontar" lo marca como resuelto.' },
      { texto: 'El inventario se ordena tocando el título de cualquier columna.' }
    ]
  },
  {
    version: 9,
    fecha: '2026-10-01',
    items: [
      { texto: 'Nueva sección Soporte: creá un ticket y usá "Grabar el problema" para que nos llegue todo lo necesario para resolverlo. También podés tocar "Reportar" en cualquier aviso de error.' },
      { texto: 'El descuento de filamento de un pedido se calcula por versión y, en los multicolor, reparte cada material entre los colores de la versión.' }
    ]
  },
  {
    version: 7,
    fecha: '2026-09-30',
    items: [
      { texto: 'Exportá a Excel los artículos bajo el stock mínimo, con lo que falta y el último proveedor, para armar el pedido.' }
    ]
  },
  {
    version: 6,
    fecha: '2026-09-30',
    items: [
      { texto: 'Importá tu inventario inicial desde una planilla CSV (Compras → Inventario).' }
    ]
  }
];

// Entradas de versión mayor a `desde` (o todas).
export const novedadesDesde = (desde = 0) => NOVEDADES.filter((n) => n.version > desde);
