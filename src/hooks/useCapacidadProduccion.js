import { useMemo } from 'react';
import { usePedidos, useConfig } from '../context/contextos';
import { simularCapacidadProduccion } from '../utils/capacidadProduccion';

// Devuelve { [pedidoId]: { etaEstimada, piezasDetalle } } recalculado cada
// vez que cambian los pedidos o la config de capacidad. No se persiste: es
// derivable y depende de datos que cambian todo el tiempo.
export function useCapacidadProduccion() {
  // Las impresoras son de toda la cuenta: la fila de producción cuenta los pedidos de todas las tiendas.
  const { pedidosTodos: pedidos } = usePedidos();
  const { cfg } = useConfig();
  return useMemo(
    () => simularCapacidadProduccion(pedidos, cfg.capacidadProduccion),
    [pedidos, cfg.capacidadProduccion]
  );
}
