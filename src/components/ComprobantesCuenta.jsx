import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { useConfig, useCuenta, usePedidos, useUi } from '../context/contextos';
import { PestanasTienda } from './SelectorTienda';
import { VISTA_TODAS, tiendaDe } from '../utils/tiendas';
import TablaComprobantes from './TablaComprobantes';
import TarjetaColapsable from './TarjetaColapsable';

// Comprobantes de la cuenta (facturas de sus pedidos y sus notas de
// crédito), en la pestaña "Facturación ARCA" de "Mi emprendimiento". Mismo
// listado que el panel admin, con las funciones de la cuenta.

// Se trabaja sobre los últimos MAX_COMPROBANTES y se filtra en la tabla,
// sin índices compuestos en Firestore.
const MAX_COMPROBANTES = 500;

const ORIGENES = { pedido: 'Pedido', notaCredito: 'Anulación' };

const FUNCIONES = {
  pdf: 'descargarFacturaCuentaPDF',
  mail: 'enviarFacturaCuentaMail',
  anular: 'anularFacturaCuenta',
  reintentar: 'reintentarFacturaCuenta'
};

// "Pedido #0012 · Juana Pérez": la nota de crédito guarda el pedido de la
// factura que anula.
const referenciaDe = (f) => {
  const pedidoId = f.origen?.pedidoId;
  if (!pedidoId) return '';
  return [`Pedido #${String(pedidoId).padStart(4, '0')}`, f.origen?.cliente].filter(Boolean).join(' · ');
};

// Columna "Pedido" de la tabla y del Excel.
const COLUMNA_PEDIDO = {
  titulo: 'Pedido',
  valor: (f) => (f.origen?.pedidoId ? `#${String(f.origen.pedidoId).padStart(4, '0')}` : '')
};

export default function ComprobantesCuenta() {
  const { cuentaId } = useCuenta();
  const { showToast } = useUi();
  const [todas, setFacturas] = useState([]);
  const { tiendaVista } = useConfig();
  const { pedidosTodos } = usePedidos();

  // El CUIT y el punto de venta son de la cuenta, pero cada comprobante pertenece a la tienda de su pedido
  // (la nota de crédito guarda el pedido de la factura que anula). Si el pedido ya no se encuentra, es de la principal.
  const facturas = useMemo(() => {
    if (tiendaVista === VISTA_TODAS) return todas;
    const tiendaDePedido = new Map(pedidosTodos.map((p) => [String(p.id), tiendaDe(p)]));
    return todas.filter((f) => (tiendaDePedido.get(String(f.origen?.pedidoId)) || tiendaDe(null)) === tiendaVista);
  }, [todas, pedidosTodos, tiendaVista]);

  useEffect(() => {
    if (!cuentaId) return undefined;
    const q = query(collection(db, 'users', cuentaId, 'facturas'), orderBy('creadoEl', 'desc'), limit(MAX_COMPROBANTES));
    return onSnapshot(q,
      (snap) => setFacturas(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.error('Error al escuchar los comprobantes de la cuenta:', err));
  }, [cuentaId]);

  return (
    <TarjetaColapsable titulo="Comprobantes" resumen={facturas.length ? `${facturas.length} comprobante${facturas.length === 1 ? '' : 's'}` : ''} clave="arca.comprobantes">
      <PestanasTienda />
      <TablaComprobantes
        facturas={facturas}
        origenes={ORIGENES}
        referenciaDe={referenciaDe}
        funciones={FUNCIONES}
        nombreExcel="comprobantes"
        columnaExtra={COLUMNA_PEDIDO}
        showToast={showToast}
      />
    </TarjetaColapsable>
  );
}
