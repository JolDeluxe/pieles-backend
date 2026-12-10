import { describe, expect, it, mock } from "bun:test";
import {
  construirContadoresListados,
  calcularSemaforoListado,
  type GrupoListadoContador,
  type LineaListadoContador,
} from "../src/modules/listados/utils/listados-counters";
import { listListadosQuerySchema } from "../src/modules/listados/listados.schema";
import { PERMISOS } from "../src/config/permissions";
import { requirePermission } from "../src/middlewares/auth";

describe("contadores agregados de listados", () => {
  it("aplica los límites de rojo, amarillo, verde y descontado por fecha calendario", () => {
    expect(calcularSemaforoListado("2026-12-07", 3, "2026-12-10")).toBe("ROJO");
    expect(calcularSemaforoListado("2026-12-08", 3, "2026-12-10")).toBe("AMARILLO");
    expect(calcularSemaforoListado("2026-12-09", 3, "2026-12-10")).toBe("VERDE");
    expect(calcularSemaforoListado("2026-12-01", 3, "2026-12-10", true)).toBe("VERDE");
  });

  it("suma grupos por área, línea y estado sin duplicar registros", () => {
    const lineas: LineaListadoContador[] = [
      { id: 1, codigo: "B1", nombre: "Bota Uno", area: "BOTA", orden: 1, diasTolerancia: 3 },
      { id: 2, codigo: "A1", nombre: "Accesorios Uno", area: "ACCESORIOS", orden: 2, diasTolerancia: 2 },
      { id: 3, codigo: "X1", nombre: "Sin área", area: null, orden: 3, diasTolerancia: 3 },
    ];
    const grupos: GrupoListadoContador[] = [
      { lineaProduccionId: 1, fechaRequerida: new Date("2026-12-07T00:00:00.000Z"), estado: "PENDIENTE", _count: { _all: 2 } },
      { lineaProduccionId: 1, fechaRequerida: new Date("2026-12-08T00:00:00.000Z"), estado: "SEPARADO", _count: { _all: 1 } },
      { lineaProduccionId: 2, fechaRequerida: new Date("2026-12-07T00:00:00.000Z"), estado: "DESCONTADO", _count: { _all: 1 } },
      { lineaProduccionId: 3, fechaRequerida: new Date("2026-12-10T00:00:00.000Z"), estado: "PENDIENTE", _count: { _all: 1 } },
    ];

    const result = construirContadoresListados(grupos, lineas, "2026-12-10");

    expect(result.general).toEqual({ total: 5, rojo: 2, amarillo: 1, verde: 2 });
    expect(result.porEstado.PENDIENTE).toBe(3);
    expect(result.porEstado.DESCONTADO).toBe(1);
    expect(result.porArea.BOTA).toEqual({ total: 3, rojo: 2, amarillo: 1, verde: 0 });
    expect(result.porArea.ACCESORIOS).toEqual({ total: 1, rojo: 0, amarillo: 0, verde: 1 });
    expect(result.porArea.SIN_CLASIFICAR.total).toBe(1);
    expect(result.porLinea).toHaveLength(3);
    expect(result.porLinea[0]?.total).toBe(3);
  });

  it("devuelve ceros cuando los filtros no encuentran listados", () => {
    const result = construirContadoresListados([], [], "2026-12-10");
    expect(result.general).toEqual({ total: 0, rojo: 0, amarillo: 0, verde: 0 });
    expect(result.porArea.BOTA.total).toBe(0);
    expect(result.porArea.ACCESORIOS.total).toBe(0);
    expect(result.porLinea).toEqual([]);
  });

  it("valida la fecha de referencia y la vista del contador sin alterar los filtros de paginación", () => {
    const parsed = listListadosQuerySchema.parse({
      page: "3",
      limit: "60",
      estado: "PENDIENTE,SEPARADO",
      fechaReferencia: "2026-12-10",
      vistaContador: "PENDIENTES",
    });
    expect(parsed.page).toBe(3);
    expect(parsed.limit).toBe(60);
    expect(parsed.vistaContador).toBe("PENDIENTES");
    expect(() => listListadosQuerySchema.parse({ fechaReferencia: "2026-02-31" })).toThrow();
  });

  it("protege la consulta con el permiso efectivo listado:ver", () => {
    const middleware = requirePermission(PERMISOS.LISTADO_VER);
    const nextWithPermission = mock(() => {});
    middleware(
      { user: { permisos: [PERMISOS.LISTADO_VER] } } as never,
      {} as never,
      nextWithPermission,
    );
    expect(nextWithPermission).toHaveBeenCalledTimes(1);
    expect(nextWithPermission).toHaveBeenCalledWith();

    const nextWithoutPermission = mock(() => {});
    expect(() => middleware({ user: { permisos: [] } } as never, {} as never, nextWithoutPermission))
      .toThrow("listado:ver");
    expect(nextWithoutPermission).not.toHaveBeenCalled();
  });
});
