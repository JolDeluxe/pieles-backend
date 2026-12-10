import type { AreaProduccion, EstadoListado } from "@prisma/client";

export type EstadoSemaforoListado = "ROJO" | "AMARILLO" | "VERDE";

export interface ContadorSemaforoListado {
  total: number;
  rojo: number;
  amarillo: number;
  verde: number;
}

export interface LineaContadorListado extends ContadorSemaforoListado {
  lineaProduccionId: number;
  codigo: string;
  nombre: string;
  area: AreaProduccion | null;
  orden: number;
}

export interface ContadoresListados {
  fechaReferencia: string;
  general: ContadorSemaforoListado;
  porEstado: Record<EstadoListado, number>;
  porArea: Record<AreaProduccion | "SIN_CLASIFICAR", ContadorSemaforoListado>;
  porLinea: LineaContadorListado[];
}

export interface GrupoListadoContador {
  lineaProduccionId: number;
  fechaRequerida: Date;
  estado: EstadoListado;
  _count: { _all: number };
}

export interface LineaListadoContador {
  id: number;
  codigo: string;
  nombre: string;
  area: AreaProduccion | null;
  orden: number;
  diasTolerancia: number;
}

function dayNumber(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Math.floor(Date.UTC(year!, month! - 1, day!) / 86_400_000);
}

export function calcularSemaforoListado(
  fechaRequerida: string,
  diasTolerancia: number,
  fechaReferencia: string,
  estaDescontado = false,
): EstadoSemaforoListado {
  if (estaDescontado) return "VERDE";

  const diasTranscurridos = dayNumber(fechaReferencia) - dayNumber(fechaRequerida.slice(0, 10));
  if (diasTranscurridos >= diasTolerancia) return "ROJO";
  if (diasTranscurridos === diasTolerancia - 1) return "AMARILLO";
  return "VERDE";
}

function createBucket(): ContadorSemaforoListado {
  return { total: 0, rojo: 0, amarillo: 0, verde: 0 };
}

function increment(bucket: ContadorSemaforoListado, estado: EstadoSemaforoListado, count: number): void {
  bucket.total += count;
  bucket[estado.toLowerCase() as "rojo" | "amarillo" | "verde"] += count;
}

export function construirContadoresListados(
  grupos: GrupoListadoContador[],
  lineas: LineaListadoContador[],
  fechaReferencia: string,
): ContadoresListados {
  const lineasPorId = new Map(lineas.map((linea) => [linea.id, linea]));
  const general = createBucket();
  const porEstado: Record<EstadoListado, number> = {
    PENDIENTE: 0,
    EN_PROCESO: 0,
    SEPARADO: 0,
    ENTREGADO_A_PRODUCCION: 0,
    CANCELADO: 0,
    DESCONTADO: 0,
  };
  const porArea: Record<AreaProduccion | "SIN_CLASIFICAR", ContadorSemaforoListado> = {
    BOTA: createBucket(),
    ACCESORIOS: createBucket(),
    SIN_CLASIFICAR: createBucket(),
  };
  const porLinea = new Map<number, LineaContadorListado>();

  for (const grupo of grupos) {
    const linea = lineasPorId.get(grupo.lineaProduccionId);
    if (!linea) continue;

    const count = grupo._count._all;
    const esDescontado = grupo.estado === "DESCONTADO";
    const fechaReq = grupo.fechaRequerida.toISOString().slice(0, 10);
    const estadoSemaforo = calcularSemaforoListado(
      fechaReq,
      linea.diasTolerancia,
      fechaReferencia,
      esDescontado,
    );

    increment(general, estadoSemaforo, count);
    porEstado[grupo.estado] += count;
    increment(porArea[linea.area ?? "SIN_CLASIFICAR"], estadoSemaforo, count);

    let contadorLinea = porLinea.get(linea.id);
    if (!contadorLinea) {
      contadorLinea = {
        lineaProduccionId: linea.id,
        codigo: linea.codigo,
        nombre: linea.nombre,
        area: linea.area,
        orden: linea.orden,
        ...createBucket(),
      };
      porLinea.set(linea.id, contadorLinea);
    }
    increment(contadorLinea, estadoSemaforo, count);
  }

  return {
    fechaReferencia,
    general,
    porEstado,
    porArea,
    porLinea: [...porLinea.values()].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es")),
  };
}
