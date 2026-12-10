import { prisma } from "../../../config/database";
import { Prisma, type TipoFrenteMaterial } from "@prisma/client";
import { scopeService } from "../../auth/services/scope.service";
import { NotFoundError, ForbiddenError } from "../../../utils/errors";
import { PERMISOS } from "../../../config/permissions";
import type { ListListadosQuery } from "../listados.schema";
import {
  construirContadoresListados,
  type GrupoListadoContador,
  type LineaListadoContador,
} from "../utils/listados-counters";

export class ListadosQueryService {
  private async buildListadosWhere(usuarioId: number, filtros: Partial<ListListadosQuery> = {}) {
    const scope = await scopeService.resolveUserScope(usuarioId);

    if (filtros.departamentoId !== undefined && !scope.esGlobal && filtros.departamentoId !== scope.departamentoId) {
      throw new ForbiddenError("No tiene autorización para consultar listados de otro departamento");
    }

    const scopeWhere = filtros.modoGlobal
      ? (scope.esGlobal ? {} : { departamentoId: scope.departamentoId })
      : scopeService.buildScopeWhere(scope, filtros.lineaProduccionId);

    const where: Prisma.ListadoMaterialWhereInput = {
      ...scopeWhere,
      departamento: { estado: "ACTIVO" },
      lineaProduccion: { estado: "ACTIVO" },
      ...(scope.esGlobal && filtros.departamentoId ? { departamentoId: filtros.departamentoId } : {}),
      ...(filtros.estado ? {
        estado: (() => {
          if (Array.isArray(filtros.estado)) {
            return { in: filtros.estado as Prisma.EnumEstadoListadoFilter["in"] };
          }
          if (typeof filtros.estado === "string" && filtros.estado.includes(",")) {
            const list = filtros.estado.split(",").map((s) => s.trim()) as Prisma.EnumEstadoListadoFilter["in"];
            return { in: list };
          }
          return filtros.estado as Prisma.EnumEstadoListadoFilter["equals"];
        })(),
      } : (filtros.excludeEstado ? {
        estado: { not: filtros.excludeEstado as Prisma.EnumEstadoListadoFilter["equals"] },
      } : {})),
      ...(filtros.numeroListado && { numeroListado: { contains: filtros.numeroListado } }),
      ...((filtros.fechaDesde || filtros.fechaHasta) && {
        fechaRequerida: {
          ...(filtros.fechaDesde && {
            gte: new Date(filtros.fechaDesde.includes("T") ? filtros.fechaDesde : `${filtros.fechaDesde}T00:00:00.000Z`),
          }),
          ...(filtros.fechaHasta && {
            lte: new Date(filtros.fechaHasta.includes("T") ? filtros.fechaHasta : `${filtros.fechaHasta}T23:59:59.999Z`),
          }),
        },
      }),
    };

    if (!scope.esGlobal && !filtros.modoGlobal) {
      if (scope.tipoSurtidoAlmacen) {
        const permitidos = scope.tipoSurtidoAlmacen
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter((s) => s === "DIRECTOS" || s === "INDIRECTOS" || s === "BOLSAS") as ("DIRECTOS" | "INDIRECTOS" | "BOLSAS")[];
        if (!scope.tipoSurtidoAlmacen.includes("TODOS") && permitidos.length > 0) {
          const isConsultandoPendientes = filtros.estado && (
            (typeof filtros.estado === "string" && (filtros.estado.includes("PENDIENTE") || filtros.estado.includes("EN_PROCESO"))) ||
            (Array.isArray(filtros.estado) && filtros.estado.some((e) => e === "PENDIENTE" || e === "EN_PROCESO"))
          );

          where.frentes = isConsultandoPendientes
            ? { some: { tipoFrente: { in: permitidos }, estado: { in: ["PENDIENTE", "SEPARADO"] } } }
            : { some: { tipoFrente: { in: permitidos } } };
        }
      } else if (scope.tipoMaterialAuditor && !scope.tipoMaterialAuditor.toUpperCase().includes("TODOS")) {
        const frentesAud = scope.tipoMaterialAuditor
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter((s) => s === "DIRECTOS" || s === "INDIRECTOS" || s === "BOLSAS") as ("DIRECTOS" | "INDIRECTOS" | "BOLSAS")[];
        where.frentes = { some: { tipoFrente: { in: frentesAud } } };
      }
    }

    return { scope, where };
  }

  /**
   * Consulta paginada y filtrada incorporando directamente el alcance bidimensional (departamento + línea).
   * Respeta activos en departamento y línea tanto en conteo como en registros devueltos.
   */
  async getListados(usuarioId: number, filtros: Partial<ListListadosQuery> = {}) {
    const { where, scope } = await this.buildListadosWhere(usuarioId, filtros);

    const page = filtros.page ?? filtros.pagina ?? 1;
    const limit = filtros.limit ?? filtros.porPagina ?? 60;
    const skip = (page - 1) * limit;

    const [total, listados] = await prisma.$transaction([
      prisma.listadoMaterial.count({ where }),
      prisma.listadoMaterial.findMany({
        where,
        include: {
          lineaProduccion: { select: { id: true, codigo: true, nombre: true, area: true, orden: true, diasTolerancia: true } },
          departamento: { select: { id: true, codigo: true, nombre: true } },
          creadoPorUsuario: { select: { id: true, usuario: true, nombre: true } },
          frentes: {
            select: {
              id: true,
              tipoFrente: true,
              estado: true,
            },
          },
          ...(scope.rolCodigo === "AUDITOR"
            ? {
                historialFechasRequeridas: {
                  where: { usuarioId },
                  select: { id: true },
                  take: 1,
                },
              }
            : {}),
        },
        orderBy: [{ fechaRequerida: "asc" }, { id: "asc" }],
        skip,
        take: limit,
      }),
    ]);

    const items = listados.map((item) => {
      const { historialFechasRequeridas, ...rest } = item as typeof item & {
        historialFechasRequeridas?: Array<{ id: number }>;
      };
      return {
        ...rest,
        fechaRequeridaBloqueada:
          scope.rolCodigo === "AUDITOR" &&
          Array.isArray(historialFechasRequeridas) &&
          historialFechasRequeridas.length > 0,
      };
    });

    const totalPages = Math.ceil(total / limit) || 1;
    const hasNextPage = page < totalPages;
    const hasPreviousPage = page > 1;

    const pagination = {
      page,
      limit,
      total,
      totalPages,
      hasNextPage,
      hasPreviousPage,
    };

    return {
      items,
      data: items, // compatibilidad con clientes existentes
      pagination,
      meta: {
        pagina: page,
        porPagina: limit,
        totalPaginas: totalPages,
        ...pagination,
      },
    };
  }

  /**
   * Cuenta el conjunto completo que cumple los mismos filtros y alcance que getListados.
   * Agrupa en base de datos por línea, fecha y estado para evitar descargar registros
   * individuales o ejecutar una consulta por cada listado.
   */
  async getContadores(usuarioId: number, filtros: Partial<ListListadosQuery> = {}) {
    const { where } = await this.buildListadosWhere(usuarioId, filtros);
    const whereVista: Prisma.ListadoMaterialWhereInput | undefined = (() => {
      switch (filtros.vistaContador) {
        case "ADMIN_POR_AFECTAR":
          return {
            estado: "PENDIENTE",
            frentes: { none: { estado: { in: ["SEPARADO", "ENTREGADO", "DESCONTADO"] } } },
          };
        case "ADMIN_POR_DESCONTAR":
          return {
            estado: { notIn: ["CANCELADO", "DESCONTADO"] },
            frentes: { some: { estado: "ENTREGADO" } },
          };
        case "ALMACEN":
          return {
            OR: [
              { frentes: { some: { estado: { in: ["PENDIENTE", "SEPARADO"] } } } },
              { frentes: { none: {} }, estado: { in: ["PENDIENTE", "EN_PROCESO", "SEPARADO"] } },
            ],
          };
        case "PENDIENTES":
          return {
            OR: [
              { frentes: { some: { estado: { not: "DESCONTADO" } } } },
              { frentes: { none: {} } },
            ],
          };
        case "MONITOR":
          return {
            OR: [
              { frentes: { some: { estado: { in: ["PENDIENTE", "SEPARADO"] } } } },
              { frentes: { none: {} }, estado: { in: ["PENDIENTE", "EN_PROCESO"] } },
            ],
          };
        case "PROYECCION":
          return {
            estado: { notIn: ["CANCELADO", "DESCONTADO"] },
            OR: [
              { frentes: { some: { estado: { not: "DESCONTADO" } } } },
              { frentes: { none: {} } },
            ],
          };
        case "ADMIN_TODO":
          return { estado: { notIn: ["CANCELADO", "DESCONTADO"] } };
        default:
          return undefined;
      }
    })();
    const whereContadores: Prisma.ListadoMaterialWhereInput = whereVista
      ? { AND: [where, whereVista] }
      : where;
    const fechaReferencia = filtros.fechaReferencia ?? new Date().toISOString().slice(0, 10);

    return prisma.$transaction(async (tx) => {
      const grupos = await tx.listadoMaterial.groupBy({
        by: ["lineaProduccionId", "fechaRequerida", "estado"],
        where: whereContadores,
        _count: { _all: true },
      });
      const lineaIds = [...new Set(grupos.map((grupo) => grupo.lineaProduccionId))];
      const lineas = lineaIds.length > 0
        ? await tx.lineaProduccion.findMany({
          where: { id: { in: lineaIds } },
          select: { id: true, codigo: true, nombre: true, area: true, orden: true, diasTolerancia: true },
        })
        : [];

      return construirContadoresListados(
        grupos as GrupoListadoContador[],
        lineas as LineaListadoContador[],
        fechaReferencia,
      );
    });
  }

  /**
   * Obtiene un listado por ID garantizando que pertenezca al departamento del usuario.
   * Si el usuario tiene líneas asignadas, se le permite visualizar el detalle informativo
   * (sin bloquearlo por línea), mientras que las operaciones de mutación validan su línea correspondiente.
   */
  async getListadoById(id: number, usuarioId: number) {
    const scope = await scopeService.resolveUserScope(usuarioId);
    const scopeWhere = scope.esGlobal ? {} : { departamentoId: scope.departamentoId };

    const listado = await prisma.listadoMaterial.findFirst({
      where: {
        id,
        ...scopeWhere,
        departamento: { estado: "ACTIVO" },
        lineaProduccion: { estado: "ACTIVO" },
      },
      include: {
        lineaProduccion: { select: { id: true, codigo: true, nombre: true, area: true, orden: true, diasTolerancia: true, estado: true } },
        departamento: { select: { id: true, codigo: true, nombre: true, estado: true } },
        creadoPorUsuario: { select: { id: true, usuario: true, nombre: true } },
        historialFechasRequeridas: {
          include: { usuario: { select: { id: true, usuario: true, nombre: true } } },
          orderBy: { fechaCambio: "asc" },
        },
        frentes: {
          include: {
            separadoPor: { select: { id: true, usuario: true, nombre: true } },
            entregadoPor: { select: { id: true, usuario: true, nombre: true } },
            validadoPor: { select: { id: true, usuario: true, nombre: true } },
            descontadoPor: { select: { id: true, usuario: true, nombre: true } },
          },
        },
        historialEstados: {
          include: {
            cambiadoPorUsuario: { select: { id: true, usuario: true, nombre: true } },
          },
          orderBy: { fechaCambio: "asc" },
        },
      },
    });

    if (!listado) {
      throw new NotFoundError(`Listado con ID ${id} no encontrado o fuera de su alcance autorizado`);
    }

    if (scope.rolCodigo === "ADMIN" || scope.rolCodigo === "SUPER_ADMIN") {
      return {
        ...listado,
        fechaRequeridaBloqueada: false,
      };
    }

    const fechaRequeridaBloqueada =
      scope.rolCodigo === "AUDITOR" &&
      listado.historialFechasRequeridas.some((h) => h.usuarioId === usuarioId);
    const { fechaRequeridaOriginal: _fechaOriginal, historialFechasRequeridas: _historial, ...listadoSinActividad } = listado;
    return {
      ...listadoSinActividad,
      fechaRequeridaBloqueada,
    };
  }

  /**
   * Obtiene la lista ordenada descendente de años reales que tienen registros
   * de listados de material en la base de datos dentro del alcance autorizado del usuario.
   */
  async getAniosDisponibles(usuarioId: number): Promise<number[]> {
    const scope = await scopeService.resolveUserScope(usuarioId);
    const scopeWhere = scopeService.buildScopeWhere(scope);

    const listados = await prisma.listadoMaterial.findMany({
      where: {
        ...scopeWhere,
        departamento: { estado: "ACTIVO" },
        lineaProduccion: { estado: "ACTIVO" },
      },
      select: {
        fechaRequerida: true,
      },
    });

    const aniosSet = new Set<number>();
    for (const item of listados) {
      if (item.fechaRequerida) {
        const y = new Date(item.fechaRequerida).getFullYear();
        if (y >= 2020 && y <= 2030) {
          aniosSet.add(y);
        }
      }
    }

    const anios = Array.from(aniosSet).sort((a, b) => b - a);

    // Si aún no hubiese registros, retornar el año en curso como mínimo por defecto
    if (anios.length === 0) {
      anios.push(new Date().getFullYear());
    }

    return anios;
  }

  /**
   * Conteo exacto de listados elegibles para auditoría:
   * - porAfectar: con al menos un frente en PENDIENTE (requiere permiso listado:separar)
   * - porDescontar: con al menos un frente en ENTREGADO (requiere permiso listado:descontar)
   */
  async getAuditoriaCount(
    usuarioId: number,
    permisosUsuario: string[],
  ): Promise<{ porAfectar: number; porDescontar: number; count: number }> {
    const canSeparar = Boolean(permisosUsuario?.includes(PERMISOS.LISTADO_SEPARAR));
    const canDescontar = Boolean(permisosUsuario?.includes(PERMISOS.LISTADO_DESCONTAR));

    if (!canSeparar && !canDescontar) {
      return { porAfectar: 0, porDescontar: 0, count: 0 };
    }

    const scope = await scopeService.resolveUserScope(usuarioId);
    const authorizedFrentes = scopeService.getAuthorizedAuditFrentes(scope);

    // Deny-by-default para usuarios sin alcance autorizado de auditoría
    if (!authorizedFrentes) {
      return { porAfectar: 0, porDescontar: 0, count: 0 };
    }

    const frentesPermitidos: TipoFrenteMaterial[] | null =
      authorizedFrentes === "TODOS" ? null : authorizedFrentes;

    const scopeWhere = scopeService.buildScopeWhere(scope);
    const baseWhere: Prisma.ListadoMaterialWhereInput = {
      ...scopeWhere,
      departamento: { estado: "ACTIVO" },
      lineaProduccion: { estado: "ACTIVO" },
      estado: { not: "CANCELADO" },
    };

    const [porAfectar, porDescontar] = await Promise.all([
      canSeparar
        ? prisma.listadoMaterial.count({
            where: {
              ...baseWhere,
              frentes: {
                some: {
                  estado: "PENDIENTE",
                  ...(frentesPermitidos ? { tipoFrente: { in: frentesPermitidos } } : {}),
                },
              },
            },
          })
        : Promise.resolve(0),
      canDescontar
        ? prisma.listadoMaterial.count({
            where: {
              ...baseWhere,
              frentes: {
                some: {
                  estado: "ENTREGADO",
                  ...(frentesPermitidos ? { tipoFrente: { in: frentesPermitidos } } : {}),
                },
              },
            },
          })
        : Promise.resolve(0),
    ]);

    return {
      porAfectar,
      porDescontar,
      count: porAfectar + porDescontar,
    };
  }

  /**
   * Obtiene los usuarios activos con rol ALMACENISTA junto con sus líneas de producción asignadas.
   * Usado por la pantalla de Proyección y el submódulo "Por Almacenistas" para agrupar programas por almacenista.
   */
  async getAlmacenistasConLineas() {
    const almacenistas = await prisma.usuario.findMany({
      where: {
        estado: "ACTIVO",
        rol: { codigo: "ALMACENISTA", estado: "ACTIVO" },
      },
      select: {
        id: true,
        usuario: true,
        nombre: true,
        fotoUrl: true,
        departamento: {
          select: { id: true, codigo: true, nombre: true },
        },
        lineasAsignadas: {
          where: {
            estado: "ACTIVO",
            lineaProduccion: { estado: "ACTIVO" },
          },
          select: {
            tipoAsignacion: true,
            lineaProduccion: {
              select: {
                id: true,
                codigo: true,
                nombre: true,
                area: true,
                orden: true,
              },
            },
          },
        },
      },
      orderBy: { id: "asc" },
    });

    const AREA_ORDER: Record<string, number> = { BOTA: 1, ACCESORIOS: 2 };

    const formatted = almacenistas.map((alm) => {
      const lineas = alm.lineasAsignadas
        .map((la) => ({
          ...la.lineaProduccion,
          tipoAsignacion: la.tipoAsignacion,
        }))
        .sort((a, b) => {
          if (a.tipoAsignacion !== b.tipoAsignacion) {
            return a.tipoAsignacion === "TITULAR" ? -1 : 1;
          }
          const areaA = AREA_ORDER[a.area] ?? 99;
          const areaB = AREA_ORDER[b.area] ?? 99;
          if (areaA !== areaB) return areaA - areaB;
          return (a.orden ?? 0) - (b.orden ?? 0);
        });

      return {
        id: alm.id,
        usuario: alm.usuario,
        nombre: alm.nombre,
        fotoUrl: alm.fotoUrl,
        departamento: alm.departamento,
        lineasAsignadas: lineas,
      };
    });

    // Ordenar almacenistas por área y orden de su primera línea titular asignada
    formatted.sort((a, b) => {
      const firstA = a.lineasAsignadas.find((l) => l.tipoAsignacion === "TITULAR") ?? a.lineasAsignadas[0];
      const firstB = b.lineasAsignadas.find((l) => l.tipoAsignacion === "TITULAR") ?? b.lineasAsignadas[0];
      const areaA = firstA ? (AREA_ORDER[firstA.area] ?? 99) : 99;
      const areaB = firstB ? (AREA_ORDER[firstB.area] ?? 99) : 99;
      if (areaA !== areaB) return areaA - areaB;
      const ordA = firstA?.orden ?? 999;
      const ordB = firstB?.orden ?? 999;
      if (ordA !== ordB) return ordA - ordB;
      return a.nombre.localeCompare(b.nombre, "es");
    });

    return formatted;
  }
}

export const listadosQueryService = new ListadosQueryService();
