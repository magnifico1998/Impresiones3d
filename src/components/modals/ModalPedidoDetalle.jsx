import React, { useState, useEffect, useRef } from 'react';
import { confirmar, pedirTexto } from '../Dialogos';
import { usePedidos, useConfig, useClientes, useUi, useBiblioteca, useCuenta } from '../../context/contextos';
import { loadImageAsBase64 } from '../../utils/loadImageAsBase64';
import { dibujarDatosBancarios } from '../../utils/datosBancarios';
import { calcularFechaCompletado, fechaLocalHoy } from '../../utils/fechaCompletado';
import { combinacionElegida } from '../../utils/combinacionesColor';
import OpcionesCombinaciones from '../OpcionesCombinaciones';
import { buildWaLink, findClientePedido, mensajeWhatsappPedido } from '../../utils/whatsapp';
import SeccionFacturaPedido from '../SeccionFacturaPedido';
import SeccionInventarioPedido from '../SeccionInventarioPedido';
import ModalEnviarPieza from './ModalEnviarPieza';
import ModalNotasProducto from './ModalNotasProducto';
import { archivosListosDe, escucharArchivosGcode, productoDePieza } from '../../utils/archivosGcode';
import { useCapaModal } from '../CapaModal';
import { ajustarLogo, tamanoLogoPdfDe } from '../../utils/logoPdf';
import CampoMoneda from '../CampoMoneda';
import ModalUnirPedido from './ModalUnirPedido';
import { esUnible } from '../../utils/unirPedidos';
import { textoEstadoPedido } from '../../utils/estadosPedido';
import TarjetaColapsable from '../TarjetaColapsable';

import CampoNumero from '../CampoNumero';
import SeccionesPersonalizables from '../SeccionesPersonalizables';
import { tiendaDe } from '../../utils/tiendas';
import { cargosDePedido, estadoLiberacion, fechaCorta, plataformasDe } from '../../utils/plataformasVenta';
import ModalUsarStock from './ModalUsarStock';
import { deStockDeTomas, opcionesDeToma, tomarDeStockEnPieza } from '../../utils/usoStock';
import { descontarStock } from '../../utils/stock';
// deshacerAgregado: { pedidoId, antes } cuando se llega a este pedido recién después de
// agregarle productos (desde la Biblioteca o la Calculadora): "antes" es el pedido tal
// como estaba. Cerrar sin guardar (Cerrar, ✕, Esc) quita lo agregado; "Guardar cambios"
// lo deja. onDeshacerResuelto avisa a quien lo guarda que ya no hace falta.
export default function ModalPedidoDetalle({ isOpen, onClose, pedidoId, onEditOrder, onAddProduct, deshacerAgregado, onDeshacerResuelto }) {
  const capaModal = useCapaModal({ onClose: () => cerrarSinGuardar(), activo: isOpen });
  const { pedidosTodos: pedidos, updatePedido } = usePedidos();
  const { cfg, empresaDe, fmt } = useConfig();
  const { clientesTodos: clientes } = useClientes();
  const { showToast } = useUi();
  const { bibliotecaTodos: biblioteca, updateProducto } = useBiblioteca();
  const { cuentaId, suscripcion, isAdmin } = useCuenta();

  const [draft, setDraft] = useState(null);

  const aplicaDeshacer = !!deshacerAgregado && deshacerAgregado.pedidoId === pedidoId;
  const cerrarSinGuardar = () => {
    if (aplicaDeshacer) {
      // Quita sólo las piezas que se agregaron y vuelve el precio y el envío de antes. Lo demás que
      // se haya guardado mientras tanto (factura emitida, envíos de G-code marcados…) no se toca.
      const { antes } = deshacerAgregado;
      const idsDeAntes = new Set((antes.piezas || []).map((x) => x.id));
      updatePedido(antes.id, (p) => ({
        ...p,
        piezas: (p.piezas || []).filter((x) => idsDeAntes.has(x.id)),
        precioVenta: antes.precioVenta,
        envio: antes.envio
      }));
      showToast('Se quitaron los productos que acababas de agregar.', 'info');
    }
    onClose();
  };
  // Al cerrarse el modal (por Guardar o por cancelar) el aviso de "deshacer" ya no aplica.
  const estabaAbiertoRef = useRef(false);
  useEffect(() => {
    if (estabaAbiertoRef.current && !isOpen) onDeshacerResuelto?.();
    estabaAbiertoRef.current = isOpen;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Archivos G-code de la Biblioteca: si el producto de una pieza tiene, la
  // pieza muestra "🖨 Enviar" (sólo así: no se ofrece lo que no está disponible).
  const [fichasGcode, setFichasGcode] = useState([]);
  const [piezaEnvio, setPiezaEnvio] = useState(null); // { pieza, producto, archivos }
  const [unirAbierto, setUnirAbierto] = useState(false); // unir otro pedido abierto en este
  const [piezaStock, setPiezaStock] = useState(null); // { pieza, producto }: tomar unidades del stock de un producto
  const [productoNotas, setProductoNotas] = useState(null); // producto de la Biblioteca cuyas notas se están viendo
  useEffect(() => (isOpen && cuentaId ? escucharArchivosGcode(cuentaId, setFichasGcode) : undefined), [isOpen, cuentaId]);
  const soloLecturaEnvio = ['lectura', 'suspendida'].includes(suscripcion?.estado) && !isAdmin;

  // Initialize draft when modal opens
  useEffect(() => {
    if (isOpen && pedidoId !== null) {
      const original = pedidos.find(x => x.id === pedidoId);
      if (original) {
        const normalized = JSON.parse(JSON.stringify(original));
        normalized.piezas = (normalized.piezas || []).map(pz => ({
          ...pz,
          versiones: (pz.versiones && pz.versiones.length)
            ? pz.versiones
            : [{ id: Date.now() + Math.random(), cantidad: pz.cantidad || 1, color: '', comentario: '', realizados: 0 }]
        }));
        setDraft(normalized);
      }
    } else {
      setDraft(null);
    }
    // A propósito sin `pedidos` en las dependencias: este es el modal donde
    // más tiempo pasa el usuario editando (piezas, versiones, descuentos,
    // envío, notas). Si dependiera de `pedidos`, cualquier sincronización en
    // tiempo real con otra pestaña/dispositivo reiniciaría todo el borrador
    // a mitad de edición, perdiendo cambios no guardados todavía. Sólo debe
    // reinicializar al abrir el modal o cambiar de pedido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pedidoId]);

  if (!isOpen || !draft) return null;
  // El PDF del pedido lleva el nombre, el logo y el contacto de SU tienda.
  const empresa = empresaDe(tiendaDe(draft));




  const getClientContact = () => {
    const c = clientes.find(x => x.name === draft.cliente || x.nombre === draft.cliente);
    if (!c) return '';
    return [c.tel, c.email].filter(Boolean).join(' | ');
  };

  const clienteDelPedido = findClientePedido(clientes, draft.cliente);
  const waLinkHeader = buildWaLink(
    clienteDelPedido?.tel,
    mensajeWhatsappPedido(draft)
  );

  // Math calculations
  const getCostoPieza = (pz) => {
    return (pz.costoUnitario || pz.total || 0) * pz.cantidad;
  };

  const costoPiezasTotal = draft.piezas.reduce((s, pz) => s + getCostoPieza(pz), 0);
  const costoInsumosTotal = (draft.insumos || []).reduce((s, ins) => s + (ins.precio * (ins.qty || 1)), 0);
  const costoTotal = costoPiezasTotal + costoInsumosTotal;
  
  const descuentoNombre = draft.descuentoNombre || '';
  const descuentoMonto = parseFloat(draft.descuentoMonto) || 0;
  const descuentoPct = Math.max(0, Math.min(100, parseFloat(draft.descuentoPct) || 0));
  const descuentoTotal = descuentoMonto > 0
    ? descuentoMonto
    : ((draft.precioVenta || 0) * (descuentoPct / 100));
  const precioVentaNeto = Math.max(0, (draft.precioVenta || 0) - descuentoTotal);
  // Lo que cuesta vender por la plataforma (comisión, impuestos, envío a cargo) baja la ganancia.
  const cargos = cargosDePedido(draft);
  const ganancia = precioVentaNeto ? precioVentaNeto - costoTotal - cargos.total : 0;
  const totalAbonar = precioVentaNeto + (parseFloat(draft.envio) || 0);
  const montoAbonado = parseFloat(draft.montoAbonado) || 0;
  const saldoPendiente = totalAbonar - montoAbonado;

  // Totals of pieces progress bar
  const totalUnidades = draft.piezas.reduce((s, pz) => s + pz.cantidad, 0);
  const totalElaboradas = draft.piezas.reduce((s, pz) => s + (pz.elaborados || 0), 0);
  const pct = totalUnidades > 0 ? Math.round((totalElaboradas / totalUnidades) * 100) : 0;

  // Actions
  // draft.envio viene del input como string (así lo entrega el DOM); lo
  // normalizamos a número acá para no volver a guardar texto en Firestore
  // -- así se ataca la causa del bug de la suma del PDF, no sólo el síntoma.
  const persistDraft = () => {
    updatePedido(draft.id, {
      ...draft,
      envio: parseFloat(draft.envio) || 0,
      montoAbonado: parseFloat(draft.montoAbonado) || 0,
      // Los cargos de plataforma también se guardan como número y no como el texto del campo.
      ...(draft.plataforma ? {
        costoPlataforma: cargos.venta, impuestosPlataforma: cargos.impuestos, envioPlataforma: cargos.envio
      } : {})
    });
  };

  const handleSave = async () => {
    // Mismo aviso que al armar el pedido: si las versiones de alguna pieza
    // no suman su cantidad total, se pregunta antes de guardar (se puede
    // guardar igual — a veces se reparte el resto más tarde).
    const desbalanceadas = draft.piezas.filter(pz =>
      (pz.versiones || []).length &&
      pz.versiones.reduce((s, v) => s + (v.cantidad || 0), 0) !== pz.cantidad
    );
    if (desbalanceadas.length) {
      const nombres = desbalanceadas.map(pz => pz.nombre).join(', ');
      if (!(await confirmar(`Las versiones de "${nombres}" no suman la cantidad total de la pieza.`, { titulo: '¿Guardar igual?', textoConfirmar: 'Guardar igual' }))) {
        return;
      }
    }

    persistDraft();
    showToast('Cambios guardados con éxito');
    onClose();
  };

  const handleCancelarPedido = async () => {
    if (await confirmar('Va a quedar marcado como cancelado, pero no se borra.', { titulo: '¿Cancelar este pedido?', textoConfirmar: 'Cancelar pedido', textoCancelar: 'Volver', peligro: true })) {
      updatePedido(draft.id, (p) => ({
        ...p,
        estado: 'cancelado',
        fechaCompletado: calcularFechaCompletado(p.estado, p.fechaCompletado, 'cancelado')
      }));
      showToast('Pedido cancelado', 'info');
      onClose();
    }
  };

  // Un G-code de una pieza se mandó a la impresora: queda marcado en la pieza (para no
  // repetirlo por error, ver utils/enviosPieza.js). Se guarda enseguida en el pedido y
  // también en el borrador, así un 'Guardar' posterior no lo pisa.
  const marcarEnvio = (piezaId, marca) => {
    const conMarca = (pz) => (pz.id === piezaId ? { ...pz, gcodeEnvios: [...(pz.gcodeEnvios || []), marca] } : pz);
    setDraft(prev => ({ ...prev, piezas: prev.piezas.map(conMarca) }));
    updatePedido(draft.id, (p) => ({ ...p, piezas: (p.piezas || []).map(conMarca) }));
  };

  const handleFieldChange = (field, val) => {
    setDraft(prev => ({ ...prev, [field]: val }));
  };

  // Al cargar el primer monto abonado (pasa de 0 a >0 y todavía no tiene
  // fecha), se propone hoy como fecha de abono -- es lo más común y evita
  // que se cuente en Ventas/Pendiente sin fecha por olvido. Se puede
  // corregir a mano si el pago fue otro día.
  const handleMontoAbonadoChange = (value) => {
    setDraft(prev => {
      const prevMonto = parseFloat(prev.montoAbonado) || 0;
      const nuevoMonto = parseFloat(value) || 0;
      const necesitaFecha = nuevoMonto > 0 && prevMonto === 0 && !prev.fechaAbonado;
      return {
        ...prev,
        montoAbonado: value,
        fechaAbonado: necesitaFecha ? fechaLocalHoy() : prev.fechaAbonado
      };
    });
  };

  const handleDescuentoMontoChange = (value) => {
    setDraft(prev => {
      const monto = value === '' ? '' : String(Math.round((parseFloat(value) || 0) * 100) / 100);
      const precioVenta = parseFloat(prev.precioVenta) || 0;
      const pct = monto !== '' && precioVenta > 0
        ? String(Math.round((parseFloat(monto) / precioVenta) * 1000) / 10)
        : '';
      return { ...prev, descuentoMonto: monto, descuentoPct: pct };
    });
  };

  const handleDescuentoPctChange = (value) => {
    setDraft(prev => {
      const pctVal = value === '' ? '' : String(Math.max(0, Math.min(100, parseFloat(value) || 0)));
      const precioVenta = parseFloat(prev.precioVenta) || 0;
      const monto = pctVal !== '' && precioVenta > 0
        ? String(Math.round((parseFloat(pctVal) / 100) * precioVenta * 100) / 100)
        : '';
      return { ...prev, descuentoPct: pctVal, descuentoMonto: monto };
    });
  };

  const getNextPedidoEstado = (prevEstado, piezas) => {
    // en_verificacion y enviado son estados manuales del flujo de
    // administración (no de producción) — igual que completado/cancelado,
    // no se tocan solos por marcar piezas como elaboradas.
    if (['completado', 'cancelado', 'en_verificacion', 'enviado'].includes(prevEstado)) {
      return prevEstado;
    }

    const allDone = piezas.every(pz => (pz.elaborados || 0) >= pz.cantidad);
    const someDone = piezas.some(pz => (pz.elaborados || 0) > 0);

    if (allDone && piezas.length > 0) {
      return 'listo';
    }
    if (someDone) {
      return 'progreso';
    }
    return 'pendiente';
  };

  const commitPedidoEstado = (newEstado) => {
    setDraft(prev => ({ ...prev, estado: newEstado }));
  };

  // Piece actions
  const handleUpdatePartQty = (piezaId, qty) => {
    const newQty = parseInt(qty) || 1;
    setDraft(prev => {
      const piezas = prev.piezas.map(pz => {
        if (pz.id === piezaId) {
          // Adjust unit price and subtotal
          const oldElab = pz.elaborados || 0;
          return {
            ...pz,
            cantidad: newQty,
            elaborados: Math.min(oldElab, newQty)
          };
        }
        return pz;
      });

      // Recalculate order sale price
      const newPrecioVenta = piezas.reduce((s, pz) => {
        const unit = pz.precioVenta !== undefined ? pz.precioVenta : (pz.precioEstimado || 0);
        return s + (unit * pz.cantidad);
      }, 0);

      const nextEstado = getNextPedidoEstado(prev.estado, piezas);
      if (nextEstado !== prev.estado) {
        commitPedidoEstado(nextEstado);
      }
      return { ...prev, piezas, precioVenta: newPrecioVenta, estado: nextEstado };
    });
  };

  const handleUpdatePartElaborados = (piezaId, elab) => {
    const newElab = parseInt(elab) || 0;
    setDraft(prev => {
      const piezas = prev.piezas.map(pz => {
        if (pz.id === piezaId) {
          return {
            ...pz,
            elaborados: Math.min(newElab, pz.cantidad),
            completada: newElab >= pz.cantidad
          };
        }
        return pz;
      });

      const nextEstado = getNextPedidoEstado(prev.estado, piezas);
      if (nextEstado === 'listo' && prev.estado !== 'listo') {
        showToast('¡Todas las piezas listas! Pedido listo para entregar.', 'success');
      }
      if (nextEstado === 'progreso' && prev.estado === 'pendiente') {
        showToast('Pedido puesto en progreso.', 'info');
      }
      if (nextEstado !== prev.estado) {
        commitPedidoEstado(nextEstado);
      }

      return { ...prev, piezas, estado: nextEstado };
    });
  };

  const handleUpdatePartVenta = (piezaId, subtotalVal) => {
    const totalVenta = parseFloat(subtotalVal) || 0;
    setDraft(prev => {
      const piezas = prev.piezas.map(pz => {
        if (pz.id === piezaId) {
          return {
            ...pz,
            precioVenta: totalVenta / pz.cantidad
          };
        }
        return pz;
      });

      // Recalculate order sale price
      const newPrecioVenta = piezas.reduce((s, pz) => {
        const unit = pz.precioVenta !== undefined ? pz.precioVenta : (pz.precioEstimado || 0);
        return s + (unit * pz.cantidad);
      }, 0);

      return { ...prev, piezas, precioVenta: newPrecioVenta };
    });
  };

  const handleUpdatePartNotes = (piezaId, text) => {
    setDraft(prev => ({
      ...prev,
      piezas: prev.piezas.map(pz => pz.id === piezaId ? { ...pz, notas: text } : pz)
    }));
  };

  const handleDeletePart = async (piezaId) => {
    if (await confirmar('Se quita la pieza de este pedido.', { titulo: '¿Eliminar esta pieza?', textoConfirmar: 'Eliminar', peligro: true })) {
      setDraft(prev => {
        const piezas = prev.piezas.filter(pz => pz.id !== piezaId);
        
        // Recalculate order sale price
        const newPrecioVenta = piezas.reduce((s, pz) => {
          const unit = pz.precioVenta !== undefined ? pz.precioVenta : (pz.precioEstimado || 0);
          return s + (unit * pz.cantidad);
        }, 0);

        const nextEstado = getNextPedidoEstado(prev.estado, piezas);
        return { ...prev, piezas, precioVenta: newPrecioVenta, estado: nextEstado };
      });
      showToast('Pieza eliminada');
    }
  };

  // Version actions
  const handleUpdateVersion = (piezaId, verId, field, value) => {
    setDraft(prev => {
      const piezas = prev.piezas.map(pz => {
        if (pz.id === piezaId) {
          const versiones = pz.versiones.map(v => {
            if (v.id === verId) {
              // Los atributos min/max de los inputs no impiden tipear
              // valores fuera de rango — se clampa acá: cantidad nunca
              // menor a 1 (y recorta realizados si quedaban por encima),
              // realizados siempre entre 0 y la cantidad de la versión.
              if (field === 'cantidad') {
                const cant = Math.max(1, parseInt(value) || 1);
                return { ...v, cantidad: cant, realizados: Math.min(v.realizados || 0, cant) };
              }
              if (field === 'realizados') {
                const hechos = Math.max(0, Math.min(parseInt(value) || 0, v.cantidad || 0));
                return { ...v, realizados: hechos };
              }
              return { ...v, [field]: value };
            }
            return v;
          });

          const newElab = versiones.reduce((s, v) => s + (v.realizados || 0), 0);

          return {
            ...pz,
            versiones,
            elaborados: newElab,
            completada: newElab >= pz.cantidad
          };
        }
        return pz;
      });

      const nextEstado = getNextPedidoEstado(prev.estado, piezas);
      if (nextEstado !== prev.estado) {
        commitPedidoEstado(nextEstado);
      }
      return { ...prev, piezas, estado: nextEstado };
    });
  };

  // Toma unidades del stock del producto para una pieza (ver utils/usoStock.js). Se guarda ENSEGUIDA, sin esperar a
  // "Guardar cambios": el stock del producto baja ya, y el pedido tiene que reflejarlo aunque se cierre sin guardar.
  // Primero baja el stock: si eso falla, el pedido no se toca.
  const aplicarStock = async (pz, producto, tomas) => {
    try {
      await updateProducto(producto.id, (p) => ({ ...p, stock: descontarStock(p.stock, deStockDeTomas(pz, tomas)) }));
    } catch {
      return; // updateProducto ya avisó del error de guardado
    }
    setDraft((prev) => {
      const piezas = prev.piezas.map((x) => (x.id === pz.id ? tomarDeStockEnPieza(x, tomas) : x));
      return { ...prev, piezas, estado: getNextPedidoEstado(prev.estado, piezas) };
    });
    updatePedido(draft.id, (guardado) => {
      const piezas = (guardado.piezas || []).map((x) => (x.id === pz.id ? tomarDeStockEnPieza(x, tomas) : x));
      return { ...guardado, piezas, estado: getNextPedidoEstado(guardado.estado, piezas) };
    });
    setPiezaStock(null);
    const total = tomas.reduce((s, t) => s + t.unidades, 0);
    showToast(`✓ Se tomaron ${total} unidad${total === 1 ? '' : 'es'} del stock para "${pz.nombre}".`);
  };

  const handleDeleteVersion = (piezaId, verId) => {
    setDraft(prev => {
      const piezas = prev.piezas.map(pz => {
        if (pz.id === piezaId) {
          const versiones = pz.versiones.filter(v => v.id !== verId);
          const newElab = versiones.reduce((s, v) => s + (v.realizados || 0), 0);
          return {
            ...pz,
            versiones,
            elaborados: newElab,
            completada: newElab >= pz.cantidad
          };
        }
        return pz;
      });

      const nextEstado = getNextPedidoEstado(prev.estado, piezas);
      if (nextEstado !== prev.estado) {
        commitPedidoEstado(nextEstado);
      }
      return { ...prev, piezas, estado: nextEstado };
    });
  };

  const handleAddVersion = (piezaId) => {
    setDraft(prev => {
      const piezas = prev.piezas.map(pz => {
        if (pz.id === piezaId) {
          const sumAsignado = (pz.versiones || []).reduce((s, v) => s + v.cantidad, 0);
          const faltanAsignar = pz.cantidad - sumAsignado;
          const newQty = faltanAsignar > 0 ? faltanAsignar : 1;
          const newVer = {
            id: Date.now(),
            cantidad: newQty,
            realizados: 0,
            color: '',
            colorSecundario: '',
            comentario: ''
          };
          return {
            ...pz,
            versiones: [...(pz.versiones || []), newVer]
          };
        }
        return pz;
      });
      return { ...prev, piezas };
    });
  };

  const handleToggleInsumo = (name, price, checked) => {
    setDraft(prev => {
      let insumos = [...(prev.insumos || [])];
      if (checked) {
        if (!insumos.some(i => i.nombre === name)) {
          insumos.push({ nombre: name, precio: price, qty: 1 });
        }
      } else {
        insumos = insumos.filter(i => i.nombre !== name);
      }
      return { ...prev, insumos };
    });
  };

  const handleUpdateInsumoQty = (name, qty) => {
    const newQty = parseFloat(qty) || 1;
    setDraft(prev => ({
      ...prev,
      insumos: (prev.insumos || []).map(i => i.nombre === name ? { ...i, qty: newQty } : i)
    }));
  };

  const colorHexPorNombre = (nombre) => {
    return cfg.colores?.find(c => c.nombre === nombre)?.hex || '';
  };

  // PDF Generation function (jsPDF integration)
  // ---- Resumen de texto para WhatsApp (sólo visible en "En verificación") ----
  // El pedido recién importado del catálogo web todavía no fue chequeado a
  // mano; este resumen es lo que el dueño le manda al cliente para
  // confirmar qué entendió antes de arrancar a producir. A pedido: sin
  // detalle de versiones/colores, sólo cantidad + monto por producto.
  const handleGenerarResumenTexto = () => {
    const lineas = [`Estimado ${draft.cliente} Le remito el detalle del pedido realizado. Por favor, verifique que sea correcto para enviarlo a producción.`, ''];

    draft.piezas.forEach(pz => {
      const unit = pz.precioVenta !== undefined ? pz.precioVenta : (pz.precioEstimado || 0);
      const subtotal = unit * pz.cantidad;
      lineas.push(`- ${pz.cantidad}x ${pz.nombre} — ${fmt(subtotal)}`);
    });

    lineas.push('');
    if (descuentoTotal > 0) {
      const descuentoLabel = descuentoNombre.trim() || `Descuento${descuentoPct > 0 ? ` (${descuentoPct}%)` : ''}`;
      lineas.push(`${descuentoLabel}: -${fmt(descuentoTotal)}`);
    }
    lineas.push(`Total: ${fmt(precioVentaNeto)} (no incluye envío)`);

    const texto = lineas.join('\n');

    navigator.clipboard.writeText(texto).then(() => {
      showToast('✓ Resumen copiado, pegalo donde lo necesites.');
    }).catch(() => {
      pedirTexto('No se pudo copiar solo: seleccioná el texto y copialo a mano.', { titulo: 'Resumen del pedido', valorInicial: texto, soloLectura: true });
    });
  };

  // ---- Link de seguimiento (sólo visible en "Enviado") ----
  // Arma la URL de tracking a partir del método de envío configurado en
  // "Métodos de envío" (con su plantilla de URL) y el número de
  // seguimiento cargado en este pedido, reemplazando el placeholder
  // {codigo} de la plantilla.
  const nombreMetodo = (m) => (typeof m === 'string' ? m : m?.nombre) || '';
  const urlMetodo = (m) => (typeof m === 'string' ? '' : m?.urlSeguimiento) || '';
  // Por defecto se incluye el código en el link (comportamiento histórico).
  // Algunos transportes (ej. Correo Argentino) tienen una única página de
  // seguimiento sin parámetro de código en la URL: ahí conviene mandar el
  // link "pelado" y el código aparte, en vez de pegárselo al final.
  const incluyeCodigoMetodo = (m) => (typeof m === 'string' ? true : m?.incluirCodigo !== false);

  const handleGenerarLinkSeguimiento = () => {
    if (!draft.metodoEnvio) {
      showToast('Elegí primero un método de envío.', 'error');
      return;
    }
    if (!draft.numeroSeguimiento) {
      showToast('Cargá el número de seguimiento primero.', 'error');
      return;
    }

    const metodoCfg = (cfg.metodosEnvio || []).find(m => nombreMetodo(m) === draft.metodoEnvio);
    const plantilla = metodoCfg ? urlMetodo(metodoCfg) : '';

    if (!plantilla) {
      showToast(`"${draft.metodoEnvio}" todavía no tiene una URL de seguimiento configurada (Configuración → Métodos de envío).`, 'error');
      return;
    }

    const link = !incluyeCodigoMetodo(metodoCfg)
      ? plantilla
      : plantilla.includes('{codigo}')
        ? plantilla.replace('{codigo}', encodeURIComponent(draft.numeroSeguimiento))
        : plantilla + encodeURIComponent(draft.numeroSeguimiento);

    const mensaje = [
      'Tu pedido ya fue enviado 📦',
      `Método: ${draft.metodoEnvio}`,
      `N° de seguimiento: ${draft.numeroSeguimiento}`,
      `Seguilo acá: ${link}`
    ].join('\n');

    navigator.clipboard.writeText(mensaje).then(() => {
      showToast('✓ Mensaje con el link de seguimiento copiado.');
    }).catch(() => {
      pedirTexto('No se pudo copiar solo: seleccioná el texto y copialo a mano.', { titulo: 'Mensaje de seguimiento', valorInicial: mensaje, soloLectura: true });
    });
  };

  const generatePdf = async () => {
    // Import dinámico: jsPDF sólo se descarga al generar el PDF.
    const { jsPDF } = await import('jspdf');
    const p = draft;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageW = 210, pageH = 297, marginX = 15, contentW = pageW - marginX * 2;
    const navy = [40, 48, 61], lightGray = [235, 237, 240];
    let y = 18;
    
    function checkPageBreak(neededH) { 
      if (y + neededH > 278) { 
        doc.addPage(); 
        y = 20; 
      } 
    }

    // Logo (if exists) + Title
    let titleX = marginX;
    let logoAlto = 0;
    if (empresa.logo) {
      try {
        // empresa.logo es una URL de Firebase Storage, no base64 — jsPDF
        // necesita los datos ya convertidos, por eso se carga acá (esto
        // es lo que faltaba: antes se le pasaba la URL directo a
        // addImage y fallaba en silencio, el logo nunca aparecía).
        const { dataUrl, width, height } = await loadImageAsBase64(empresa.logo);
        const { w, h } = ajustarLogo(width, height, tamanoLogoPdfDe(empresa));
        doc.addImage(dataUrl, 'JPEG', marginX, y - 2 - h / 2, w, h);
        titleX = marginX + w + 4;
        logoAlto = h;
      } catch (err) {
        console.error('No se pudo cargar el logo para el PDF del pedido:', err);
      }
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(24); doc.setTextColor(30, 33, 40);
    doc.text('PEDIDO', titleX, y);

    // Business details
    let ey = y - 6;
    doc.setFontSize(9);
    if (empresa.nombre) { 
      doc.setFont('helvetica', 'bold'); 
      doc.text(empresa.nombre, pageW - marginX, ey, { align: 'right' }); 
      ey += 4.5; 
      doc.setFont('helvetica', 'normal'); 
    }
    const dirLine = [empresa.direccion, empresa.cp].filter(Boolean).join(', ');
    if (dirLine) { doc.text(dirLine, pageW - marginX, ey, { align: 'right' }); ey += 4.2; }
    if (empresa.telefono) { doc.text(empresa.telefono, pageW - marginX, ey, { align: 'right' }); ey += 4.2; }
    if (empresa.email) { doc.text(empresa.email, pageW - marginX, ey, { align: 'right' }); }

    y += 10 + Math.max(0, logoAlto / 2 - 12);
    doc.setDrawColor(210); doc.setLineWidth(0.3); doc.line(marginX, y, pageW - marginX, y);
    y += 7;

    // Order number and date
    doc.setFontSize(10); doc.setTextColor(30, 33, 40);
    doc.setFont('helvetica', 'bold'); doc.text('N° de pedido:', marginX, y);
    doc.setFont('helvetica', 'normal'); doc.text(String(p.id).padStart(4, '0'), marginX + 30, y);
    doc.setFont('helvetica', 'bold'); doc.text('Fecha:', marginX + 90, y);
    doc.setFont('helvetica', 'normal'); doc.text(p.fechaPedido || new Date().toLocaleDateString('es-AR'), marginX + 105, y);
    y += 10;

    // Seller / Buyer Header
    const boxW = (contentW - 6) / 2, boxX2 = marginX + boxW + 6, headerH = 7;
    doc.setFillColor(...navy);
    doc.rect(marginX, y, boxW, headerH, 'F'); doc.rect(boxX2, y, boxW, headerH, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
    doc.text('VENDEDOR', marginX + 3, y + 5); doc.text('CLIENTE', boxX2 + 3, y + 5);
    y += headerH;

    const cliente = clientes.find(c => c.nombre === p.cliente);
    const vendLines = [empresa.nombre || '—', [empresa.direccion, empresa.cp].filter(Boolean).join(', '), empresa.telefono || '', empresa.email || ''].filter(l => l !== '');
    const cliPisoDepto = cliente ? [cliente.piso ? `Piso ${cliente.piso}` : '', cliente.depto ? `Depto ${cliente.depto}` : ''].filter(Boolean).join(' ') : '';
    const cliDireccion = cliente ? [cliente.calle, cliente.altura].filter(Boolean).join(' ') : '';
    const cliDireccionCompleta = [cliDireccion, cliPisoDepto].filter(Boolean).join(' ');
    const cliLines = [p.cliente || '—', [cliDireccionCompleta, cliente?.loc, cliente?.cp].filter(Boolean).join(', '), cliente?.tel || '', cliente?.email || ''].filter(l => l !== '');

    // Cada entrada de vendLines/cliLines puede envolver a más de una línea
    // visual (ej. una dirección larga con piso/depto). Antes se asumía 1
    // línea por entrada y se listaban con maxWidth: el texto se envolvía
    // igual, pero el alto de la caja y el próximo renglón no lo tenían en
    // cuenta, así que las líneas quedaban superpuestas.
    doc.setTextColor(40, 40, 40); doc.setFontSize(9);
    const wrapLines = (lines) => {
      const out = [];
      lines.forEach((l, i) => {
        doc.splitTextToSize(l, boxW - 6).forEach(w => out.push({ text: w, bold: i === 0 }));
      });
      return out;
    };
    const vendWrapped = wrapLines(vendLines);
    const cliWrapped = wrapLines(cliLines);
    const maxLines = Math.max(vendWrapped.length, cliWrapped.length, 1);
    const boxBodyH = maxLines * 4.7 + 4;
    doc.setDrawColor(220); doc.rect(marginX, y, boxW, boxBodyH); doc.rect(boxX2, y, boxW, boxBodyH);
    vendWrapped.forEach((l, i) => { doc.setFont('helvetica', l.bold ? 'bold' : 'normal'); doc.text(l.text, marginX + 3, y + 4.5 + i * 4.7); });
    cliWrapped.forEach((l, i) => { doc.setFont('helvetica', l.bold ? 'bold' : 'normal'); doc.text(l.text, boxX2 + 3, y + 4.5 + i * 4.7); });
    y += boxBodyH + 6;

    // Products table header
    checkPageBreak(20);
    doc.setFillColor(...navy);
    doc.rect(marginX, y, contentW, 7, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
    doc.text('PRODUCTOS', marginX + 3, y + 5);
    y += 7;

    const colN = 8, colDesc = 86, colCant = 18, colPU = 34, colTot = 32;
    const xN = marginX, xDesc = xN + colN, xCant = xDesc + colDesc, xPU = xCant + colCant, xTot = xPU + colPU;
    doc.setFillColor(...lightGray);
    doc.rect(marginX, y, contentW, 6, 'F');
    doc.setTextColor(40, 40, 40); doc.setFontSize(8.5); doc.setFont('helvetica', 'bold');
    doc.text('N°', xN + 2, y + 4.5);
    doc.text('DESCRIPCIÓN', xDesc + 2, y + 4.5);
    doc.text('CANT.', xCant + colCant - 2, y + 4.5, { align: 'right' });
    doc.text('PRECIO UNIT.', xPU + colPU - 2, y + 4.5, { align: 'right' });
    doc.text('TOTAL', xTot + colTot - 2, y + 4.5, { align: 'right' });
    y += 6;

    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8);
    (p.piezas || []).forEach((pz, i) => {
      const unit = pz.precioVenta !== undefined ? pz.precioVenta : (pz.precioEstimado || 0);
      const subtotal = unit * pz.cantidad;
      let descExtra = '';
      if (pz.versiones && pz.versiones.length) {
        descExtra = pz.versiones.map(v => `${v.cantidad}× ${v.color || 'sin color'}${v.comentario ? ' (' + v.comentario + ')' : ''}`).join(', ');
      }

      // Wrap description and extra lines to compute dynamic height
      const maxDescWidth = colDesc - 4;
      const nameLines = doc.splitTextToSize(pz.nombre || 'Producto', maxDescWidth);
      const extraLines = descExtra ? doc.splitTextToSize(descExtra, maxDescWidth) : [];
      const textLines = [...nameLines, ...extraLines];
      const lineH = 3.6;
      const rowH = Math.max(6.5, textLines.length * lineH + 1.8);

      checkPageBreak(rowH);
      if (i % 2 === 1) { doc.setFillColor(248, 248, 250); doc.rect(marginX, y, contentW, rowH, 'F'); }
      doc.setDrawColor(225); doc.rect(marginX, y, contentW, rowH);

      // Left column: index
      doc.setTextColor(40, 40, 40); doc.setFontSize(8.8); doc.setFont('helvetica', 'normal');
      const topTextY = y + 3.2;
      doc.text(String(i + 1), xN + 2, topTextY + 0.8);

      // Description (name + extra lines)
      doc.setFontSize(8.8); doc.setTextColor(40, 40, 40);
      doc.text(nameLines, xDesc + 2, topTextY);
      if (extraLines.length) {
        doc.setFontSize(7.2); doc.setTextColor(80, 80, 80);
        doc.text(extraLines, xDesc + 2, topTextY + nameLines.length * lineH - 0.6);
      }

      // Numeric columns: right align within fixed widths and vertically center
      const centerY = y + rowH / 2;
      doc.setFontSize(8.8); doc.setTextColor(40, 40, 40);
      doc.text(String(pz.cantidad), xCant + colCant - 2, centerY, { baseline: 'middle', align: 'right' });
      doc.text(fmt(unit), xPU + colPU - 2, centerY, { baseline: 'middle', align: 'right' });
      doc.text(fmt(subtotal), xTot + colTot - 2, centerY, { baseline: 'middle', align: 'right' });

      y += rowH;
    });

    // Totals box (numeric columns right-aligned to avoid overlap with long labels)
    y += 2;
    checkPageBreak(25);
    const descuentoNombrePdf = p.descuentoNombre || '';
    const descuentoMontoPdf = parseFloat(p.descuentoMonto) || 0;
    const descuentoPctPdf = Math.max(0, Math.min(100, parseFloat(p.descuentoPct) || 0));
    const descuentoTotalPdf = descuentoMontoPdf > 0
      ? descuentoMontoPdf
      : ((p.precioVenta || 0) * (descuentoPctPdf / 100));
    const precioVentaNetoPdf = Math.max(0, (p.precioVenta || 0) - descuentoTotalPdf);
    const descuentoLabelPdf = descuentoNombrePdf ? `${descuentoNombrePdf}${descuentoPctPdf > 0 ? ` (${descuentoPctPdf}%)` : ''}` : `Descuento${descuentoPctPdf > 0 ? ` (${descuentoPctPdf}%)` : ''}`;
    const totalAbonarPdf = precioVentaNetoPdf + (parseFloat(p.envio) || 0);
    const montoAbonadoPdf = parseFloat(p.montoAbonado) || 0;
    const saldoPendientePdf = totalAbonarPdf - montoAbonadoPdf;
    const fechaAbonadoPdf = p.fechaAbonado
      ? ` (${p.fechaAbonado.slice(8, 10)}/${p.fechaAbonado.slice(5, 7)}/${p.fechaAbonado.slice(0, 4)})`
      : '';

    // define totals columns anchored to right margin. El ancho de la columna
    // de etiqueta (SUBTOTAL / Descuento / TOTAL, etc.) es dinámico: se calcula
    // en función del texto más largo que va a mostrar esta orden puntual, así
    // un nombre de descuento largo no se sale de su caja y pisa los montos.
    const totalColTot = 36; // ancho fijo de la columna de montos (siempre a la derecha)
    const medirAncho = (texto, bold, size) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      return doc.getTextWidth(texto);
    };
    const anchosCandidatos = [
      medirAncho('SUBTOTAL', true, 9.5),
      medirAncho('SUBTOTAL neto', true, 9.5),
      medirAncho('TOTAL', true, 10.5),
      medirAncho(`MONTO ABONADO${fechaAbonadoPdf}`, false, 9),
      medirAncho('SALDO PENDIENTE', true, 10.5)
    ];
    if (descuentoTotalPdf > 0) anchosCandidatos.push(medirAncho(descuentoLabelPdf, false, 9));
    if (p.envio > 0) anchosCandidatos.push(medirAncho('ENVÍO', false, 9));

    const minColPU = 44; // ancho mínimo, igual al que tenía antes
    const maxColPU = contentW - totalColTot - 20; // deja siempre aire a la izquierda de la tabla
    const totalColPU = Math.min(maxColPU, Math.max(minColPU, Math.max(...anchosCandidatos) + 8));
    const xTotR = pageW - marginX - totalColTot; // rightmost numeric column X
    const xPUR = xTotR - totalColPU; // left numeric/label column X
    const labelWidth = totalColPU; // ancho real disponible para envolver etiquetas largas

    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(40, 40, 40);
    // SUBTOTAL row
    let rowH = 6.5;
    checkPageBreak(rowH);
    doc.setDrawColor(225); doc.rect(xPUR, y, totalColPU, rowH); doc.rect(xTotR, y, totalColTot, rowH);
    doc.text('SUBTOTAL', xPUR + 2, y + 4.5);
    doc.text(fmt(p.precioVenta || 0), xTotR + totalColTot - 2, y + 4.5, { align: 'right' });
    y += rowH;

    if (descuentoTotalPdf > 0) {
      // wrap discount label within available labelWidth
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      const labelLines = doc.splitTextToSize(descuentoLabelPdf, labelWidth - 4);
      const labelLineH = 5; // mm per line approx
      const discRowH = Math.max(7, labelLines.length * labelLineH + 4);
      checkPageBreak(discRowH);

      doc.setDrawColor(225); doc.rect(xPUR, y, totalColPU, discRowH); doc.rect(xTotR, y, totalColTot, discRowH);
      doc.text(labelLines, xPUR + 2, y + 5);
      // amount vertically centered in discount row
      const amountY = y + Math.max(5, discRowH / 2 + 1);
      doc.text(`-${fmt(descuentoTotalPdf)}`, xTotR + totalColTot - 2, amountY, { align: 'right' });
      y += discRowH;

      // SUBTOTAL neto row
      rowH = 7;
      checkPageBreak(rowH);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
      doc.setDrawColor(225); doc.rect(xPUR, y, totalColPU, rowH); doc.rect(xTotR, y, totalColTot, rowH);
      doc.text('SUBTOTAL neto', xPUR + 2, y + 5);
      doc.text(fmt(precioVentaNetoPdf), xTotR + totalColTot - 2, y + 5, { align: 'right' });
      y += rowH;
    }

    if (p.envio > 0) {
      rowH = 7;
      checkPageBreak(rowH);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      doc.setDrawColor(225); doc.rect(xPUR, y, totalColPU, rowH); doc.rect(xTotR, y, totalColTot, rowH);
      doc.text('ENVÍO', xPUR + 2, y + 5);
      doc.text(fmt(p.envio), xTotR + totalColTot - 2, y + 5, { align: 'right' });
      y += rowH;
    }

    // TOTAL final highlighted box
    rowH = 8;
    checkPageBreak(rowH + 10);
    doc.setFillColor(...lightGray);
    doc.rect(xPUR, y, totalColPU, rowH, 'F'); doc.rect(xTotR, y, totalColTot, rowH, 'F');
    doc.setDrawColor(180); doc.rect(xPUR, y, totalColPU, rowH); doc.rect(xTotR, y, totalColTot, rowH);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
    doc.text('TOTAL', xPUR + 2, y + 5.5);
    doc.text(fmt(totalAbonarPdf), xTotR + totalColTot - 2, y + 5.5, { align: 'right' });
    y += rowH;

    // Monto abonado / Saldo pendiente -- para que el cliente vea de un
    // vistazo cuánto ya pagó y cuánto le falta, igual que en el modal.
    rowH = 7;
    checkPageBreak(rowH);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.setDrawColor(225); doc.rect(xPUR, y, totalColPU, rowH); doc.rect(xTotR, y, totalColTot, rowH);
    doc.text(`MONTO ABONADO${fechaAbonadoPdf}`, xPUR + 2, y + 5);
    doc.text(fmt(montoAbonadoPdf), xTotR + totalColTot - 2, y + 5, { align: 'right' });
    y += rowH;

    rowH = 8;
    checkPageBreak(rowH + 10);
    doc.setFillColor(...lightGray);
    doc.rect(xPUR, y, totalColPU, rowH, 'F'); doc.rect(xTotR, y, totalColTot, rowH, 'F');
    doc.setDrawColor(180); doc.rect(xPUR, y, totalColPU, rowH); doc.rect(xTotR, y, totalColTot, rowH);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
    doc.text('SALDO PENDIENTE', xPUR + 2, y + 5.5);
    doc.text(fmt(saldoPendientePdf), xTotR + totalColTot - 2, y + 5.5, { align: 'right' });
    y += rowH + 10;

    // Shipping info
    if (p.metodoEnvio || p.numeroSeguimiento) {
      checkPageBreak(20);
      doc.setFillColor(...navy);
      doc.rect(marginX, y, contentW, 7, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
      doc.text('DATOS DE ENVÍO', marginX + 3, y + 5);
      y += 7;
      const bodyLines = [];
      if (p.metodoEnvio) bodyLines.push(`Método: ${p.metodoEnvio}`);
      if (p.numeroSeguimiento) bodyLines.push(`N° de seguimiento: ${p.numeroSeguimiento}`);
      const bh = bodyLines.length * 6 + 4;
      doc.setDrawColor(220); doc.rect(marginX, y, contentW, bh);
      doc.setTextColor(40, 40, 40); doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
      bodyLines.forEach((l, i) => doc.text(l, marginX + 3, y + 5 + i * 6));
      y += bh + 8;
    }

    // Notes general
    if (p.notaGeneral) {
      checkPageBreak(20);
      doc.setFillColor(...navy);
      doc.rect(marginX, y, contentW, 7, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
      doc.text('COMENTARIOS', marginX + 3, y + 5);
      y += 7;
      doc.setFontSize(9.5); doc.setFont('helvetica', 'normal'); doc.setTextColor(40, 40, 40);
      const lines = doc.splitTextToSize(p.notaGeneral, contentW - 6);
      const bh = lines.length * 5 + 4;
      checkPageBreak(bh);
      doc.setDrawColor(220); doc.rect(marginX, y, contentW, bh);
      doc.text(lines, marginX + 3, y + 5.5);
      y += bh + 8;
    }

    // Datos para transferir (si están cargados en Mi emprendimiento), al
    // pie y sólo si queda algo por pagar.
    if (saldoPendientePdf > 0) {
      dibujarDatosBancarios(doc, empresa, { yContenido: y, marginX, contentW });
    }

    // Footer business details
    doc.setFontSize(9); doc.setTextColor(130, 130, 130); doc.setFont('helvetica', 'normal');
    doc.text(empresa.nombre || '', marginX, pageH - 14);

    const nameFile = `Pedido_${(p.cliente || 'cliente')}_${String(p.id).padStart(4, '0')}`.replace(/[^a-zA-Z0-9_.-]/g, '_');
    doc.save(nameFile + '.pdf');
    showToast('PDF generado correctamente');
  };

  // Textos que se ven con cada sección cerrada, para no tener que abrirla
  // sólo para saber cómo está.
  const nInsumos = (draft.insumos || []).length;
  const resumenPiezas = draft.piezas.length ? `${draft.piezas.length} pieza${draft.piezas.length === 1 ? '' : 's'} · ${totalElaboradas}/${totalUnidades} unidades` : 'sin piezas';
  const resumenInsumos = nInsumos ? `${nInsumos} elegido${nInsumos === 1 ? '' : 's'}` : 'ninguno';
  const resumenCobro = `total ${fmt(totalAbonar)} · saldo ${fmt(saldoPendiente)}`;
  const plataformas = plataformasDe(cfg);
  const liberacion = estadoLiberacion(draft, fechaLocalHoy());
  const resumenPlataforma = draft.plataforma
    ? [draft.plataforma, cargos.total > 0 && `cargos ${fmt(cargos.total)}`, draft.fechaLiberacion && `${liberacion === 'liberado' ? 'liberado' : 'libera'} ${fechaCorta(draft.fechaLiberacion)}`].filter(Boolean).join(' · ')
    : 'venta directa';
  const resumenEnvio = [draft.metodoEnvio, draft.numeroSeguimiento].filter(Boolean).join(' · ') || 'sin especificar';
  const resumenNota = (draft.notaGeneral || '').trim() ? 'con nota' : 'sin nota';

  const tileResumen = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 };
  const rotuloResumen = { fontSize: '10px', fontFamily: 'var(--mono)', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.5px' };

  return (
    <div className="modal-overlay open" {...capaModal}>
      <div className="modal modal-wide" style={{ maxWidth: '1000px' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '16px', gap: '12px' }}>
          <div>
            <div className="modal-title" style={{ fontSize: '18px' }}>
              {draft.cliente} {draft.desc && `— ${draft.desc}`}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text2)', fontFamily: 'var(--mono)', marginTop: '2px' }}>
              Pedido #{String(draft.id).padStart(4, '0')} | Creado: {draft.creado || '—'}
              {getClientContact() && ` | ${getClientContact()}`}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
            {waLinkHeader && (
              <a
                className="btn btn-sm"
                href={waLinkHeader}
                target="_blank"
                rel="noreferrer"
                title={`Enviar WhatsApp a ${draft.cliente}`}
                style={{ color: '#25D366' }}
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '14px', height: '14px', marginRight: '4px', display: 'inline-block', verticalAlign: '-2px' }}>
                  <path d="M10 2.5a7.5 7.5 0 0 0-6.4 11.4L2.5 17.5l3.75-1.05A7.5 7.5 0 1 0 10 2.5z" strokeLinejoin="round" />
                  <path d="M7.2 6.8c.15-.35.3-.35.45-.35h.35c.15 0 .3 0 .45.35.2.45.6 1.5.65 1.6.05.1.1.25 0 .4-.1.15-.15.25-.3.4l-.35.4c-.1.1-.2.2-.1.4.15.3.6 1 1.3 1.6.9.8 1.6 1.05 1.85 1.15.2.1.3.05.4-.05l.5-.55c.15-.15.3-.2.5-.1.2.05 1.25.6 1.45.7.2.1.35.15.4.25.05.15.05.6-.15 1.15-.2.55-1.15 1.05-1.6 1.1-.45.05-.9.25-2.95-.65-2.5-1.1-4.05-3.7-4.15-3.9-.1-.15-.85-1.15-.85-2.15 0-1.05.55-1.5.75-1.7z" fill="currentColor" stroke="none" />
                </svg>
                WhatsApp
              </a>
            )}
            {/* Se pasa el borrador junto con el id: ModalPedido inicializa su
                formulario con estos datos en vez de leer `pedidos` del
                contexto, que puede no haber recibido todavía el eco del
                persistDraft() de recién (misma familia de race que el fix
                de "Evita perder cambios sin guardar al usar Editar"). */}
            <button className="btn btn-sm" onClick={() => { persistDraft(); onClose(); onEditOrder(draft.id, draft); }}>Editar</button>
            {esUnible(draft) && !soloLecturaEnvio && (
              <button className="btn btn-sm" title="Sumar a este pedido otro pedido abierto (por ejemplo, del mismo cliente)" onClick={() => { persistDraft(); setUnirAbierto(true); }}>Unir pedidos</button>
            )}
            <button className="btn btn-ghost btn-sm" onClick={cerrarSinGuardar}>✕</button>
          </div>
        </div>

        {aplicaDeshacer && (
          <div style={{ marginBottom: '14px', padding: '8px 12px', borderRadius: '8px', fontSize: '12px', background: 'var(--accentDim)', border: '1px solid var(--accent)', color: 'var(--text)' }}>
            Acabás de agregar productos a este pedido. <b>Guardar cambios</b> los deja; <b>Cerrar</b> los quita y el pedido vuelve a como estaba.
          </div>
        )}

        <SeccionesPersonalizables
          pantalla="pedido"
          encabezado={(
            <>
        {/* Resumen rápido: lo principal del pedido a la vista, sin abrir nada.
            Las secciones de abajo se abren de a una y recuerdan en este
            navegador si quedaron abiertas. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px 16px', padding: '12px 14px', marginBottom: '12px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--radius2)' }}>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Estado</span>
            <span style={{ fontSize: '14px', fontWeight: 600 }}>{textoEstadoPedido(draft.estado)}</span>
          </div>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Fabricación</span>
            <span style={{ fontSize: '14px', fontWeight: 600, fontFamily: 'var(--mono)', color: pct === 100 ? 'var(--accent)' : 'var(--text)' }}>
              {totalElaboradas}/{totalUnidades} · {pct}%
            </span>
            <div style={{ height: '4px', background: 'var(--bg3)', borderRadius: '2px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${pct}%`, background: 'var(--accent)', transition: 'width .4s ease' }}></div>
            </div>
          </div>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Total a abonar</span>
            <span style={{ fontSize: '16px', fontWeight: 700, fontFamily: 'var(--mono)' }}>{fmt(totalAbonar)}</span>
          </div>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Saldo pendiente</span>
            <span style={{ fontSize: '16px', fontWeight: 700, fontFamily: 'var(--mono)', color: saldoPendiente > 0 ? 'var(--danger)' : 'var(--accent)' }}>{fmt(saldoPendiente)}</span>
          </div>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Ganancia</span>
            <span style={{ fontSize: '14px', fontWeight: 600, fontFamily: 'var(--mono)' }}>{fmt(ganancia)}</span>
          </div>
          <div style={tileResumen}>
            <span style={rotuloResumen}>Envío</span>
            <span style={{ fontSize: '13px', overflowWrap: 'anywhere' }}>{resumenEnvio}</span>
          </div>
        </div>

            </>
          )}
          secciones={[
            {
              id: 'piezas',
              titulo: 'Piezas / G-codes',
              nodo: (
                <>
        {/* Pieces checklist section */}
        <TarjetaColapsable compacta conservar clave="pedido.piezas" titulo="Piezas / G-codes" resumen={resumenPiezas}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginBottom: '10px' }}>
          <button className="btn btn-primary btn-sm" onClick={() => { persistDraft(); onClose(); onAddProduct(draft.id); }}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M10 4v12M4 10h12" />
            </svg>
            Agregar producto
          </button>
        </div>

        <div id="det-piezas">
          {!draft.piezas || !draft.piezas.length ? (
            <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text3)', fontSize: '12px', fontFamily: 'var(--mono)' }}>
              Sin piezas todavía. Usá la calculadora para agregar G-codes.
            </div>
          ) : (
            <>
              {/* Fabrication Progress Bar */}
              <div style={{ marginBottom: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text2)' }}>Progreso de fabricación</span>
                  <span style={{ fontSize: '12px', fontFamily: 'var(--mono)', fontWeight: 600, color: pct === 100 ? 'var(--accent)' : 'var(--text2)' }}>
                    {totalElaboradas}/{totalUnidades} unidades — {pct}%
                  </span>
                </div>
                <div style={{ height: '6px', background: 'var(--bg)', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${pct}%`, background: 'var(--accent)', borderRadius: '3px', transition: 'width .4s ease' }}></div>
                </div>
              </div>

              {/* Pieces cards list */}
              {draft.piezas.map(pz => {
                const isCompletada = (pz.elaborados || 0) >= pz.cantidad;
                const faltan = pz.cantidad - (pz.elaborados || 0);

                const tieneVersiones = true;
                // Producto de la Biblioteca y sus archivos listos para mandar a una impresora.
                const productoPz = productoDePieza(pz, biblioteca);
                const archivosPz = productoPz ? archivosListosDe(productoPz.id, fichasGcode) : [];
                const enviadosPz = archivosPz.filter(a => (pz.gcodeEnvios || []).some(m => m.archivoId === a.id)).length;
                // Unidades de este producto que hay en stock y todavía faltan hacer en el pedido.
                const tomablesPz = productoPz && !['cancelado', 'completado', 'enviado'].includes(draft.estado)
                  ? opcionesDeToma(productoPz.stock, pz).reduce((s, o) => s + o.propuesta, 0)
                  : 0;
                const precioVentaUnit = pz.precioVenta !== undefined ? pz.precioVenta : (pz.precioEstimado || 0);
                const ventaSubtotal = precioVentaUnit * pz.cantidad;

                return (
                  <div key={pz.id} className={`pieza-card ${isCompletada ? 'completada' : ''}`}>
                    <div className="pieza-header">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 500, fontSize: '13px', textDecoration: isCompletada ? 'line-through' : 'none', color: isCompletada ? 'var(--text3)' : 'var(--text)' }}>
                          {pz.nombre}
                        </div>
                        {pz.precioEstimado > 0 && (
                          <div style={{ fontSize: '11px', fontFamily: 'var(--mono)', color: 'var(--text3)', marginTop: '2px' }}>
                            Precio est. {fmt(pz.precioEstimado)}/u
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                        <CampoMoneda 
                          type="number" 
                          value={Math.round(ventaSubtotal)} 
                          min="0" 
                          step="1"
                          title="Precio de venta (editable)"
                          style={{
                            fontFamily: 'var(--mono)',
                            fontSize: '14px',
                            fontWeight: 700,
                            color: 'var(--accent)',
                            background: 'transparent',
                            border: 'none',
                            textAlign: 'right',
                            width: '90px',
                            padding: '2px 0',
                            outline: 'none'
                          }}
                          onChange={(e) => handleUpdatePartVenta(pz.id, e.target.value)}
                        />
                        {String(productoPz?.notasInternas || '').trim() && (
                          <button className="btn btn-sm" title="Ver las notas internas de este producto (filamento, detalles de la impresión…)" onClick={() => setProductoNotas(productoPz)}>
                            📝 Notas
                          </button>
                        )}
                        {tomablesPz > 0 && (
                          <button
                            className="btn btn-sm"
                            title="Hay unidades de este producto en stock: tomalas para este pedido sin volver a fabricarlas"
                            onClick={() => setPiezaStock({ pieza: pz, producto: productoPz })}
                          >
                            📦 Usar stock · {tomablesPz}
                          </button>
                        )}
                        {archivosPz.length > 0 && (
                          <button
                            className="btn btn-sm"
                            title={`Mandar ${archivosPz.length === 1 ? 'el archivo G-code' : 'un archivo G-code'} de este producto a una impresora`}
                            onClick={() => setPiezaEnvio({ pieza: pz, producto: productoPz, archivos: archivosPz })}
                          >
                            🖨 Enviar{enviadosPz > 0 ? ` · ✓ ${enviadosPz}/${archivosPz.length}` : ''}
                          </button>
                        )}
                        <button className="btn btn-danger btn-sm" onClick={() => handleDeletePart(pz.id)}>✕</button>
                      </div>
                    </div>

                    {/* Production controls */}
                    {tieneVersiones && pz.versiones && pz.versiones.length > 0 ? (
                      <div className="prod-control">
                        <label>Cantidad</label>
                        <CampoNumero 
                          value={pz.cantidad} 
                          min="1" 
                          onChange={(e) => handleUpdatePartQty(pz.id, e.target.value)} 
                        />
                        <label>Realizados</label>
                        <span style={{ fontFamily: 'var(--mono)', fontSize: '13px', fontWeight: 600, padding: '0 4px' }}>
                          {pz.elaborados}/{pz.cantidad}
                        </span>
                        {isCompletada ? (
                          <div className="prod-status prod-status-ok">✓ COMPLETADO</div>
                        ) : (
                          faltan > 0 && <div className="prod-status prod-status-faltan">FALTAN {faltan}</div>
                        )}
                      </div>
                    ) : (
                      <div className="prod-control">
                        <label>Cantidad</label>
                        <CampoNumero 
                          value={pz.cantidad} 
                          min="1" 
                          onChange={(e) => handleUpdatePartQty(pz.id, e.target.value)} 
                        />
                        <label>Elaborados</label>
                        <CampoNumero 
                          value={pz.elaborados || 0} 
                          min="0" 
                          max={pz.cantidad} 
                          onChange={(e) => handleUpdatePartElaborados(pz.id, e.target.value)} 
                        />
                        {isCompletada ? (
                          <div className="prod-status prod-status-ok">✓ COMPLETADO</div>
                        ) : (
                          faltan > 0 && <div className="prod-status prod-status-faltan">FALTAN {faltan}</div>
                        )}
                      </div>
                    )}

                    {/* Versions list */}
                    {tieneVersiones && (
                      <div style={{ marginTop: '10px', padding: '8px 10px', background: 'var(--bg)', borderRadius: '8px', border: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                          <span style={{ fontSize: '10px', color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.5px', fontFamily: 'var(--mono)' }}>
                            Versiones
                          </span>
                          <span style={{ fontSize: '11px', fontFamily: 'var(--mono)', color: 'var(--text2)' }}>
                            Realizadas: <strong>{(pz.versiones || []).reduce((s, v) => s + (v.realizados || 0), 0)}/{pz.cantidad}</strong>
                          </span>
                        </div>
                        
                        {(() => {
                          const sumAsignado = (pz.versiones || []).reduce((s, v) => s + v.cantidad, 0);
                          const faltanAsignar = pz.cantidad - sumAsignado;
                          return (
                            <>
                              <div style={{ marginBottom: '6px', fontSize: '11px', fontFamily: 'var(--mono)', color: faltanAsignar === 0 ? 'var(--accent)' : 'var(--warn)' }}>
                                {faltanAsignar === 0 ? '✓ Cantidades asignadas completas' : `⚠ Faltan asignar ${faltanAsignar} unidad(es) entre versiones`}
                              </div>
                              
                              <div style={{ fontSize: '10px', color: 'var(--text3)', fontFamily: 'var(--mono)', marginBottom: '4px', display: 'grid', gridTemplateColumns: '132px 1fr 1fr 1fr auto', gap: '6px' }}>
                                <span>Real / Total</span>
                                <span>Color</span>
                                <span>Color 2</span>
                                <span>Comentario</span>
                                <span></span>
                              </div>

                              {(pz.versiones || []).map(v => {
                                const hex = colorHexPorNombre(v.color);
                                const hexSecundario = colorHexPorNombre(v.colorSecundario);
                                const vDone = (v.realizados || 0) >= v.cantidad;
                                return (
                                  <div key={v.id} className="det-ver-row">
                                    <div className="det-ver-realizados">
                                      <CampoNumero 
                                        value={v.realizados || 0} 
                                        min="0" 
                                        max={v.cantidad}
                                        onChange={(e) => handleUpdateVersion(pz.id, v.id, 'realizados', e.target.value)} 
                                      />
                                      <span>
                                        / <CampoNumero 
                                          value={v.cantidad} 
                                          min="1" 
                                          max={pz.cantidad - (pz.versiones || []).filter(x => x.id !== v.id).reduce((s, x) => s + x.cantidad, 0)} 
                                          style={{ width: '54px', fontSize: '11px', padding: '2px 3px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text)', textAlign: 'center' }}
                                          onChange={(e) => handleUpdateVersion(pz.id, v.id, 'cantidad', e.target.value)} 
                                        />
                                      </span>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                      {hex && (
                                        <span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '50%', background: hex, border: '1px solid var(--border)', flexShrink: 0, marginRight: '3px' }}></span>
                                      )}
                                      <select
                                        value={v.color || ''}
                                        style={{ flex: 1, fontSize: '11px', padding: '3px 4px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text)' }}
                                        onChange={(e) => {
                                          // Una combinación predefinida carga los dos colores a la vez.
                                          const combo = combinacionElegida(e.target.value, cfg.combinacionesColores);
                                          if (combo) {
                                            handleUpdateVersion(pz.id, v.id, 'color', combo.color);
                                            handleUpdateVersion(pz.id, v.id, 'colorSecundario', combo.colorSecundario);
                                          } else {
                                            handleUpdateVersion(pz.id, v.id, 'color', e.target.value);
                                          }
                                        }}
                                      >
                                        <option value="">Sin color</option>
                                        {/* El color guardado en la versión puede ya no existir en
                                            cfg.colores (se renombró o borró en Configuración). Sin
                                            esta opción extra el select mostraba "Sin color" aunque
                                            el dato seguía guardado — parecía que el pedido había
                                            perdido sus colores. */}
                                        {v.color && !(cfg.colores || []).some(col => col.nombre === v.color) && (
                                          <option value={v.color}>{v.color} (ya no está en Configuración)</option>
                                        )}
                                        {(cfg.colores || []).map((col, ci) => (
                                          <option key={ci} value={col.nombre}>{col.nombre}</option>
                                        ))}
                                        <OpcionesCombinaciones combinaciones={cfg.combinacionesColores} />
                                      </select>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                      {hexSecundario && (
                                        <span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '50%', background: hexSecundario, border: '1px solid var(--border)', flexShrink: 0, marginRight: '3px' }}></span>
                                      )}
                                      <select
                                        value={v.colorSecundario || ''}
                                        style={{ flex: 1, fontSize: '11px', padding: '3px 4px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text)' }}
                                        onChange={(e) => handleUpdateVersion(pz.id, v.id, 'colorSecundario', e.target.value)}
                                      >
                                        <option value="">Sin combinar</option>
                                        {v.colorSecundario && !(cfg.colores || []).some(col => col.nombre === v.colorSecundario) && (
                                          <option value={v.colorSecundario}>{v.colorSecundario} (ya no está en Configuración)</option>
                                        )}
                                        {(cfg.colores || []).map((col, ci) => (
                                          <option key={ci} value={col.nombre}>{col.nombre}</option>
                                        ))}
                                      </select>
                                    </div>
                                    <input
                                      type="text"
                                      value={v.comentario || ''}
                                      placeholder="Comentario..."
                                      style={{ fontSize: '11px', padding: '3px 6px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text)', width: '100%' }}
                                      onChange={(e) => handleUpdateVersion(pz.id, v.id, 'comentario', e.target.value)} 
                                    />
                                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                      {vDone ? (
                                        <span className="det-ver-badge ok">✓ LISTO</span>
                                      ) : (
                                        <span className="det-ver-badge pend">{v.realizados || 0}/{v.cantidad}</span>
                                      )}
                                      <button className="btn btn-danger btn-sm" style={{ padding: '1px 5px', fontSize: '11px' }} onClick={() => handleDeleteVersion(pz.id, v.id)}>✕</button>
                                    </div>
                                  </div>
                                );
                              })}

                              {faltanAsignar > 0 && (
                                <button className="btn btn-sm" style={{ marginTop: '8px', width: '100%', fontSize: '11px' }} onClick={() => handleAddVersion(pz.id)}>
                                  + Agregar versión (faltan {faltanAsignar})
                                </button>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    )}

                    <div style={{ marginTop: '8px' }}>
                      <input 
                        type="text" 
                        className="pieza-nota-input" 
                        placeholder="Añadir nota a esta pieza (color, detalle...)" 
                        value={pz.notas || ''} 
                        onChange={(e) => handleUpdatePartNotes(pz.id, e.target.value)} 
                      />
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>

        </TarjetaColapsable>
                </>
              )
            },
            {
              id: 'insumos',
              titulo: 'Insumos del pedido',
              nodo: (
                <>
        {/* Consumables (Insumos) checklist section */}
        <TarjetaColapsable compacta conservar clave="pedido.insumos" titulo="Insumos del pedido" resumen={resumenInsumos}>
        <div id="det-insumos" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', columnGap: '24px' }}>
          {!cfg.insumos || !cfg.insumos.length ? (
            <div className="empty">Sin insumos configurados.</div>
          ) : (
            cfg.insumos.map((ins, i) => {
              const matchedDraft = (draft.insumos || []).find(x => x.nombre === ins.nombre);
              const isChecked = !!matchedDraft;
              const quantity = matchedDraft ? matchedDraft.qty : 1;

              return (
                <div key={i} className="insumo-row">
                  <input 
                    type="checkbox" 
                    checked={isChecked} 
                    onChange={(e) => handleToggleInsumo(ins.nombre, ins.precio, e.target.checked)} 
                  />
                  <span style={{ flex: 1 }}>{ins.nombre} <span style={{ color: 'var(--text3)', fontFamily: 'var(--mono)', fontSize: '11px' }}>({fmt(ins.precio)})</span></span>
                  {isChecked && (
                    <CampoNumero 
                      className="insumo-qty det-ins-qty" 
                      min="0.1" 
                      step="0.1" 
                      value={quantity} 
                      onChange={(e) => handleUpdateInsumoQty(ins.nombre, e.target.value)} 
                    />
                  )}
                </div>
              );
            })
          )}
        </div>

        </TarjetaColapsable>
                </>
              )
            },
            {
              id: 'cobro',
              titulo: 'Totales, descuento y cobro',
              nodo: (
                <>
        {/* Totals Summary */}
        <TarjetaColapsable compacta conservar clave="pedido.cobro" titulo="Totales, descuento y cobro" resumen={resumenCobro}>
        <div className="total-section">
          <div className="cost-line">
            <span>Costo piezas</span>
            <span>{fmt(costoPiezasTotal)}</span>
          </div>
          <div className="cost-line">
            <span>Insumos</span>
            <span>{fmt(costoInsumosTotal)}</span>
          </div>
          <div className="cost-line strong">
            <span>Costo total</span>
            <span>{fmt(costoTotal)}</span>
          </div>
          {cargos.total > 0 && (
            <div className="cost-line">
              <span>Cargos de {draft.plataforma}</span>
              <span>{fmt(cargos.total)}</span>
            </div>
          )}

          <div style={{ display: 'grid', gap: '10px', marginTop: '12px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)', gap: '10px' }}>
              <div>
                <label className="fl" style={{ marginTop: 0 }}>Nombre del descuento</label>
                <input 
                  type="text" 
                  value={descuentoNombre} 
                  placeholder="Ej: Cliente VIP, Mayorista" 
                  onChange={(e) => handleFieldChange('descuentoNombre', e.target.value)} 
                />
              </div>
              <div>
                <label className="fl" style={{ marginTop: 0 }}>Monto ($)</label>
                <CampoMoneda 
                  type="number" 
                  min="0" 
                  step="0.01" 
                  value={draft.descuentoMonto || ''} 
                  placeholder="0" 
                  onChange={(e) => handleDescuentoMontoChange(e.target.value)} 
                />
              </div>
              <div>
                <label className="fl" style={{ marginTop: 0 }}>Porcentaje (%)</label>
                <CampoNumero 
                  min="0" 
                  max="100" 
                  step="0.1" 
                  value={draft.descuentoPct || ''} 
                  placeholder="0" 
                  onChange={(e) => handleDescuentoPctChange(e.target.value)} 
                />
              </div>
            </div>
          </div>

          {descuentoTotal > 0 && (
            <>
              <div className="cost-line" style={{ marginTop: '6px' }}>
                <span>{descuentoNombre.trim() || 'Descuento aplicado'}</span>
                <span>-{fmt(descuentoTotal)}</span>
              </div>
              <div className="cost-line" style={{ marginTop: '6px' }}>
                <span>Precio neto</span>
                <span>{fmt(precioVentaNeto)}</span>
              </div>
            </>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px', alignItems: 'center', marginTop: '12px' }}>
            <div>
              <label className="fl" style={{ marginTop: 0 }}>
                Ganancia ($)
              </label>
              <input 
                type="text" 
                readOnly 
                value={fmt(ganancia)}
                style={{ background: 'var(--bg)', color: 'var(--text2)', cursor: 'not-allowed' }} 
              />
            </div>
            <div style={{ textAlign: 'right', paddingTop: '14px' }}>
              <div style={{ fontSize: '10px', color: 'var(--text3)', fontFamily: 'var(--mono)', textTransform: 'uppercase' }}>
                Precio de venta neto
              </div>
              <div id="det-ganancia" style={{ fontSize: '22px', fontWeight: 700, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>
                {fmt(precioVentaNeto)}
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px', alignItems: 'start', marginTop: '10px' }}>
            <div>
              <label className="fl" style={{ marginTop: 0 }}>
                Envío ($) <span style={{ color: 'var(--text3)', textTransform: 'none' }}>opcional, no se cuenta como venta</span>
              </label>
              <CampoMoneda
                type="number"
                value={draft.envio || ''}
                placeholder="0"
                onChange={(e) => handleFieldChange('envio', e.target.value)}
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label className="fl">Monto abonado ($)</label>
                  <CampoMoneda
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft.montoAbonado || ''}
                    placeholder="0"
                    onChange={(e) => handleMontoAbonadoChange(e.target.value)}
                  />
                </div>
                <div>
                  <label className="fl">Fecha de abono</label>
                  <input
                    type="date"
                    value={draft.fechaAbonado || ''}
                    onChange={(e) => handleFieldChange('fechaAbonado', e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div style={{ textAlign: 'right', paddingTop: '10px' }}>
              <div style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.5px' }}>
                Total a abonar (c/envío)
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, fontFamily: 'var(--mono)', color: 'var(--text)' }}>
                {fmt(totalAbonar)}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text3)', fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '.5px', marginTop: '6px' }}>
                Saldo pendiente de abonar
              </div>
              <div style={{ fontSize: '28px', fontWeight: 700, fontFamily: 'var(--mono)', color: saldoPendiente > 0 ? 'var(--danger)' : 'var(--accent)' }}>
                {fmt(saldoPendiente)}
              </div>
            </div>
          </div>
        </div>
        </TarjetaColapsable>
                </>
              )
            },
            {
              id: 'plataforma',
              titulo: 'Plataforma de venta',
              nodo: (
                <>
        <TarjetaColapsable compacta conservar clave="pedido.plataforma" titulo="Plataforma de venta" resumen={resumenPlataforma}>
          <div style={{ fontSize: '11px', color: 'var(--text3)', marginBottom: '8px' }}>
            Si la venta se hizo por una plataforma, cargá lo que te cobra: baja la ganancia del pedido y del Resumen. La fecha de
            liberación es el día en que te acredita el dinero.
          </div>
          <label className="fl" style={{ marginTop: 0 }}>Plataforma</label>
          <select value={draft.plataforma || ''} onChange={(e) => handleFieldChange('plataforma', e.target.value)}>
            <option value="">— Venta directa (sin plataforma) —</option>
            {plataformas.map((n) => <option key={n} value={n}>{n}</option>)}
            {draft.plataforma && !plataformas.includes(draft.plataforma) && <option value={draft.plataforma}>{draft.plataforma}</option>}
          </select>
          {draft.plataforma && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginTop: '4px' }}>
                <div>
                  <label className="fl">Costo de venta ($)</label>
                  <CampoMoneda type="number" min="0" step="0.01" value={draft.costoPlataforma || ''} placeholder="0" onChange={(e) => handleFieldChange('costoPlataforma', e.target.value)} />
                </div>
                <div>
                  <label className="fl">Impuestos ($)</label>
                  <CampoMoneda type="number" min="0" step="0.01" value={draft.impuestosPlataforma || ''} placeholder="0" onChange={(e) => handleFieldChange('impuestosPlataforma', e.target.value)} />
                </div>
                <div>
                  <label className="fl">Envío a tu cargo ($)</label>
                  <CampoMoneda type="number" min="0" step="0.01" value={draft.envioPlataforma || ''} placeholder="0" onChange={(e) => handleFieldChange('envioPlataforma', e.target.value)} />
                </div>
                <div>
                  <label className="fl">Liberación del dinero</label>
                  <input type="date" value={draft.fechaLiberacion || ''} onChange={(e) => handleFieldChange('fechaLiberacion', e.target.value)} />
                </div>
              </div>
              <div className="cost-line" style={{ marginTop: '10px' }}>
                <span>Total de cargos</span>
                <span>{fmt(cargos.total)}</span>
              </div>
              <div className="cost-line strong">
                <span>Ganancia después de costos y cargos</span>
                <span style={{ color: ganancia >= 0 ? 'var(--accent)' : 'var(--danger)' }}>{fmt(ganancia)}</span>
              </div>
              {liberacion && (
                <div style={{ fontSize: '12px', marginTop: '6px', color: liberacion === 'pendiente' ? 'var(--warn)' : 'var(--accent)' }}>
                  {liberacion === 'pendiente'
                    ? `El dinero se libera el ${draft.fechaLiberacion.split('-').reverse().join('/')}.`
                    : `El dinero se liberó el ${draft.fechaLiberacion.split('-').reverse().join('/')}.`}
                </div>
              )}
            </>
          )}
        </TarjetaColapsable>
                </>
              )
            },
            {
              id: 'factura',
              titulo: 'Factura electrónica',
              fija: true,
              nodo: (
                <>
        <SeccionFacturaPedido
          pedido={draft}
          cliente={clienteDelPedido}
          precioVentaNeto={precioVentaNeto}
          persistirBorrador={persistDraft}
          cerrarPedido={onClose}
        />
                </>
              )
            },
            {
              id: 'inventario',
              titulo: 'Inventario',
              fija: true,
              nodo: (
                <>
        <SeccionInventarioPedido pedido={draft} />
                </>
              )
            },
            {
              id: 'envio',
              titulo: 'Datos de envío',
              nodo: (
                <>
        {/* Shipping details */}
        <TarjetaColapsable compacta conservar clave="pedido.envio" titulo="Datos de envío" resumen={resumenEnvio}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div>
            <label className="fl" style={{ marginTop: 0 }}>Método de envío</label>
            <select 
              value={draft.metodoEnvio || ''} 
              onChange={(e) => handleFieldChange('metodoEnvio', e.target.value)}
            >
              <option value="">— Sin especificar —</option>
              {(cfg.metodosEnvio || []).map((metodo, mi) => (
                <option key={mi} value={nombreMetodo(metodo)}>{nombreMetodo(metodo)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="fl" style={{ marginTop: 0 }}>Número de seguimiento</label>
            <input 
              type="text" 
              value={draft.numeroSeguimiento || ''} 
              placeholder="Ej: AR123456789" 
              onChange={(e) => handleFieldChange('numeroSeguimiento', e.target.value)} 
            />
          </div>
        </div>
        </TarjetaColapsable>
                </>
              )
            },
            {
              id: 'nota',
              titulo: 'Nota general del pedido',
              nodo: (
                <>
        {/* Comment general */}
        <TarjetaColapsable compacta conservar clave="pedido.nota" titulo="Nota general del pedido" resumen={resumenNota}>
        <textarea
          placeholder="Ej: Envío por correo, abonó seña 50%, pagar con transferencia..." 
          value={draft.notaGeneral || ''}
          style={{
            width: '100%',
            background: 'var(--bg3)',
            border: '1px solid var(--border2)',
            borderRadius: 'var(--radius)',
            color: 'var(--text)',
            fontFamily: 'var(--sans)',
            fontSize: '13px',
            padding: '8px 10px',
            outline: 'none',
            resize: 'vertical',
            minHeight: '70px',
            transition: 'border-color .15s',
            lineHeight: '1.5'
          }}
          onChange={(e) => handleFieldChange('notaGeneral', e.target.value)}
        />
        </TarjetaColapsable>
                </>
              )
            }
          ]}
        />

        <div className="modal-footer">
          {draft.estado !== 'cancelado' && (
            <button className="btn btn-danger btn-sm" onClick={handleCancelarPedido}>Cancelar pedido</button>
          )}

          {draft.estado === 'en_verificacion' && (
            <button className="btn" onClick={handleGenerarResumenTexto} title="Copia un resumen en texto con cantidad, producto, monto y total (sin envío)">
              Generar Resumen
            </button>
          )}

          {draft.estado === 'enviado' && (
            <button className="btn" onClick={handleGenerarLinkSeguimiento} title="Copia un mensaje con el link de seguimiento del envío">
              Link de seguimiento
            </button>
          )}

          <button className="btn" onClick={generatePdf} title="Generar PDF para enviar por WhatsApp">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: '14px', height: '14px', marginRight: '4px', display: 'inline-block', verticalAlign: '-2px' }}>
              <path d="M5 2h7l3 3v12a1 1 0 01-1 1H5a1 1 0 01-1-1V3a1 1 0 011-1z" />
              <path d="M12 2v3h3M7 11h6M7 14h4" />
            </svg>
            Generar PDF
          </button>
          
          <button className="btn" onClick={cerrarSinGuardar}>Cerrar</button>
          
          <button className="btn btn-primary" onClick={handleSave}>Guardar cambios</button>
        </div>
      </div>

      {/* Tomar unidades del stock de un producto para una pieza. */}
      {piezaStock && (
        <ModalUsarStock
          pieza={piezaStock.pieza}
          producto={piezaStock.producto}
          onConfirmar={(tomas) => aplicarStock(piezaStock.pieza, piezaStock.producto, tomas)}
          onClose={() => setPiezaStock(null)}
        />
      )}

      {/* Unir otro pedido abierto en este. */}
      {unirAbierto && (
        <ModalUnirPedido
          pedido={pedidos.find(p => p.id === draft.id) || draft}
          onClose={() => setUnirAbierto(false)}
          onUnido={() => { setUnirAbierto(false); onClose(); }}
        />
      )}

      {/* Notas internas del producto de una pieza (sólo si tiene). */}
      {productoNotas && <ModalNotasProducto producto={productoNotas} onClose={() => setProductoNotas(null)} />}

      {/* Mandar el G-code de una pieza a la impresora (sólo si su producto tiene archivos). */}
      {piezaEnvio && (
        <ModalEnviarPieza
          pieza={draft.piezas.find(p => p.id === piezaEnvio.pieza.id) || piezaEnvio.pieza}
          producto={piezaEnvio.producto}
          archivos={piezaEnvio.archivos}
          soloLectura={soloLecturaEnvio}
          onEnviado={(marca) => marcarEnvio(piezaEnvio.pieza.id, marca)}
          onClose={() => setPiezaEnvio(null)}
        />
      )}
    </div>
  );
}
