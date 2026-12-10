import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { prisma } from "../src/config/database";
import { usersService } from "../src/modules/users/users.service";
import { createUserSchema, updateUserSchema } from "../src/modules/users/users.schema";
import { listadosService } from "../src/modules/listados/services/listados.service";
import { listadosQueryService } from "../src/modules/listados/services/listados-query.service";
import { PERMISOS } from "../src/config/permissions";

describe("Validación Precommit Fases 1, 2 y 3 (Datos Sintéticos Aislados)", () => {
  const tag = `PRECOMMIT_${Date.now()}`;
  let deptoPielesId: number;
  let lineaBotaId: number;
  let lineaDiasTolerancia: number;

  const createdUserIds: number[] = [];
  const createdListadoIds: number[] = [];

  let superAdminId: number;
  let adminId: number;
  let auditor1Id: number;
  let auditor2Id: number;
  let almacenistaId: number;

  beforeAll(async () => {
    const depto = await prisma.departamento.findUniqueOrThrow({ where: { codigo: "PIELES" } });
    deptoPielesId = depto.id;

    const linea = await prisma.lineaProduccion.findFirstOrThrow({
      where: { departamentoId: deptoPielesId, estado: "ACTIVO" },
      orderBy: { id: "asc" },
    });
    lineaBotaId = linea.id;
    lineaDiasTolerancia = linea.diasTolerancia ?? 3;

    const [rolSuperAdmin, rolAdmin, rolAuditor, rolAlmacenista] = await Promise.all([
      prisma.rol.findUniqueOrThrow({ where: { codigo: "SUPER_ADMIN" } }),
      prisma.rol.findUniqueOrThrow({ where: { codigo: "ADMIN" } }),
      prisma.rol.findUniqueOrThrow({ where: { codigo: "AUDITOR" } }),
      prisma.rol.findUniqueOrThrow({ where: { codigo: "ALMACENISTA" } }),
    ]);

    const uSuper = await prisma.usuario.create({
      data: {
        usuario: `${tag}_super`,
        nombre: `${tag} SuperAdmin`,
        passwordHash: "hash",
        rolId: rolSuperAdmin.id,
        departamentoId: deptoPielesId,
        estado: "ACTIVO",
      },
    });
    superAdminId = uSuper.id;
    createdUserIds.push(uSuper.id);

    const uAdmin = await prisma.usuario.create({
      data: {
        usuario: `${tag}_admin`,
        nombre: `${tag} Admin`,
        passwordHash: "hash",
        rolId: rolAdmin.id,
        departamentoId: deptoPielesId,
        estado: "ACTIVO",
      },
    });
    adminId = uAdmin.id;
    createdUserIds.push(uAdmin.id);

    const uAud1 = await prisma.usuario.create({
      data: {
        usuario: `${tag}_aud1`,
        nombre: `${tag} Auditor 1`,
        passwordHash: "hash",
        rolId: rolAuditor.id,
        departamentoId: deptoPielesId,
        tipoMaterialAuditor: "TODOS",
        estado: "ACTIVO",
      },
    });
    auditor1Id = uAud1.id;
    createdUserIds.push(uAud1.id);

    const uAud2 = await prisma.usuario.create({
      data: {
        usuario: `${tag}_aud2`,
        nombre: `${tag} Auditor 2`,
        passwordHash: "hash",
        rolId: rolAuditor.id,
        departamentoId: deptoPielesId,
        tipoMaterialAuditor: "TODOS",
        estado: "ACTIVO",
      },
    });
    auditor2Id = uAud2.id;
    createdUserIds.push(uAud2.id);

    const uAlm = await prisma.usuario.create({
      data: {
        usuario: `${tag}_alm`,
        nombre: `${tag} Almacenista`,
        passwordHash: "hash",
        rolId: rolAlmacenista.id,
        departamentoId: deptoPielesId,
        tipoSurtidoAlmacen: "TODOS",
        estado: "ACTIVO",
        lineasAsignadas: {
          create: { lineaProduccionId: lineaBotaId, tipoAsignacion: "TITULAR", estado: "ACTIVO" },
        },
      },
    });
    almacenistaId = uAlm.id;
    createdUserIds.push(uAlm.id);
  });

  afterAll(async () => {
    if (createdListadoIds.length > 0) {
      await prisma.historialFechaRequerida.deleteMany({ where: { listadoMaterialId: { in: createdListadoIds } } });
      await prisma.historialEstadoFrente.deleteMany({
        where: { frente: { listadoMaterialId: { in: createdListadoIds } } },
      });
      await prisma.historialEstadoListado.deleteMany({ where: { listadoMaterialId: { in: createdListadoIds } } });
      await prisma.listadoSurtidoFrente.deleteMany({ where: { listadoMaterialId: { in: createdListadoIds } } });
      await prisma.listadoMaterial.deleteMany({ where: { id: { in: createdListadoIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.registroAuditoria.deleteMany({ where: { usuarioId: { in: createdUserIds } } });
      await prisma.usuarioLineaProduccion.deleteMany({ where: { usuarioId: { in: createdUserIds } } });
      await prisma.usuario.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  // ─── FASE 1: CUMPLEAÑOS ───────────────────────────────────────────────────

  it("Fase 1: valida fechas reales de nacimiento y campo opcional en Zod schemas", () => {
    const valid = createUserSchema.safeParse({
      usuario: `${tag}_zod1`,
      nombre: "Usuario Valido",
      password: "Password123!",
      rolId: 1,
      departamentoId: deptoPielesId,
      fechaDeNacimiento: "1995-05-15",
    });
    expect(valid.success).toBe(true);

    const optionalNull = updateUserSchema.safeParse({ fechaDeNacimiento: null });
    expect(optionalNull.success).toBe(true);

    const invalidFeb30 = createUserSchema.safeParse({
      usuario: `${tag}_zod2`,
      nombre: "Usuario Invalido",
      password: "Password123!",
      rolId: 1,
      departamentoId: deptoPielesId,
      fechaDeNacimiento: "2026-02-30",
    });
    expect(invalidFeb30.success).toBe(false);
  });

  it("Fase 1: getBirthdays incluye activos de PIELES con fecha y excluye inactivos", async () => {
    await prisma.usuario.update({
      where: { id: auditor1Id },
      data: { fechaDeNacimiento: new Date("1992-07-10T00:00:00.000Z") },
    });

    const uInactivo = await prisma.usuario.create({
      data: {
        usuario: `${tag}_inact`,
        nombre: `${tag} Inactivo`,
        passwordHash: "hash",
        rolId: (await prisma.rol.findUniqueOrThrow({ where: { codigo: "AUDITOR" } })).id,
        departamentoId: deptoPielesId,
        fechaDeNacimiento: new Date("1990-07-10T00:00:00.000Z"),
        estado: "INACTIVO",
      },
    });
    createdUserIds.push(uInactivo.id);

    const birthdays = await usersService.getBirthdays();
    const foundActive = birthdays.find((b) => b.id === auditor1Id);
    const foundInactive = birthdays.find((b) => b.id === uInactivo.id);

    expect(foundActive).toBeDefined();
    expect(foundActive?.fechaDeNacimiento).toBe("1992-07-10");
    expect(foundInactive).toBeUndefined();
  });

  // ─── FASE 2: FECHA REQUERIDA, HISTORIAL Y BLOQUEO POR AUDITOR ────────────

  it("Fase 2: inicializa fechaRequeridaOriginal, limita a AUDITOR a 1 cambio y bloquea el segundo", async () => {
    const creado = await listadosService.createListado(
      {
        numeroListado: `${tag}_L1`,
        fechaRequerida: "2026-12-20",
        lineaProduccionId: lineaBotaId,
      },
      adminId,
    );
    createdListadoIds.push(creado.id);

    expect(creado.fechaRequerida.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(creado.fechaRequeridaOriginal.toISOString().slice(0, 10)).toBe("2026-12-20");

    // Antes de cambiar: AUDITOR1 ve fechaRequeridaBloqueada = false
    const detAntesAud1 = await listadosQueryService.getListadoById(creado.id, auditor1Id);
    expect((detAntesAud1 as { fechaRequeridaBloqueada?: boolean }).fechaRequeridaBloqueada).toBe(false);
    expect("historialFechasRequeridas" in detAntesAud1).toBe(false);

    // 1er cambio de AUDITOR1 -> permitido
    const actualizado1 = await listadosService.updateListado(
      creado.id,
      { fechaRequerida: "2026-12-22" },
      auditor1Id,
    );
    expect(actualizado1.fechaRequerida.toISOString().slice(0, 10)).toBe("2026-12-22");

    // Ahora AUDITOR1 ve fechaRequeridaBloqueada = true tanto en getListados como en getListadoById
    const detDespuesAud1 = await listadosQueryService.getListadoById(creado.id, auditor1Id);
    expect((detDespuesAud1 as { fechaRequeridaBloqueada?: boolean }).fechaRequeridaBloqueada).toBe(true);

    const listaAud1 = await listadosQueryService.getListados(auditor1Id, {
      numeroListado: `${tag}_L1`,
    });
    expect(listaAud1.items[0]?.fechaRequeridaBloqueada).toBe(true);

    // 2do intento de AUDITOR1 -> rechazado por backend (ConflictError) sin crear otro historial
    let errSegundoIntento: unknown = null;
    try {
      await listadosService.updateListado(creado.id, { fechaRequerida: "2026-12-25" }, auditor1Id);
    } catch (err) {
      errSegundoIntento = err;
    }
    expect(errSegundoIntento).toBeInstanceOf(Error);
    expect((errSegundoIntento as Error).message).toContain(
      "Ya utilizó su único cambio de fecha requerida para este listado",
    );

    const historialCountTrasRechazo = await prisma.historialFechaRequerida.count({
      where: { listadoMaterialId: creado.id, usuarioId: auditor1Id },
    });
    expect(historialCountTrasRechazo).toBe(1);

    // AUDITOR2 conserva su propio límite independiente
    const detAud2 = await listadosQueryService.getListadoById(creado.id, auditor2Id);
    expect((detAud2 as { fechaRequeridaBloqueada?: boolean }).fechaRequeridaBloqueada).toBe(false);

    const actualizadoAud2 = await listadosService.updateListado(
      creado.id,
      { fechaRequerida: "2026-12-24" },
      auditor2Id,
    );
    expect(actualizadoAud2.fechaRequerida.toISOString().slice(0, 10)).toBe("2026-12-24");

    // ADMIN y SUPER_ADMIN pueden seguir editando sin bloqueo y ven actividad completa
    const detAdmin = await listadosQueryService.getListadoById(creado.id, adminId);
    expect((detAdmin as { fechaRequeridaBloqueada?: boolean }).fechaRequeridaBloqueada).toBe(false);
    expect((detAdmin as { historialFechasRequeridas?: unknown[] }).historialFechasRequeridas?.length).toBe(2);

    await listadosService.updateListado(creado.id, { fechaRequerida: "2026-12-26" }, adminId);
    await listadosService.updateListado(creado.id, { fechaRequerida: "2026-12-28" }, superAdminId);

    const historialTotal = await prisma.historialFechaRequerida.findMany({
      where: { listadoMaterialId: creado.id },
      orderBy: { id: "asc" },
    });
    expect(historialTotal.length).toBe(4);
    expect(historialTotal[0]?.fechaRequeridaAnterior.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(historialTotal[0]?.fechaRequeridaNueva.toISOString().slice(0, 10)).toBe("2026-12-22");

    // ALMACENISTA no tiene permiso para editar
    let errAlmacenista: unknown = null;
    try {
      await listadosService.updateListado(creado.id, { fechaRequerida: "2026-12-30" }, almacenistaId);
    } catch (err) {
      errAlmacenista = err;
    }
    expect(errAlmacenista).toBeInstanceOf(Error);
  }, 15000);

  // ─── FASE 3: CONTADORES, PAGINACIÓN Y SEMÁFORO ───────────────────────────

  it("Fase 3: getContadores y getAuditoriaCount calculan totales exactos y semáforo sin paginación", async () => {
    // Crear listado vencido (ROJO) en estado PENDIENTE y otro vencido pero DESCONTADO (VERDE)
    const hoyMs = Date.UTC(2026, 11, 10);
    const fechaVencida = new Date(hoyMs - (lineaDiasTolerancia + 2) * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const rojoPendiente = await listadosService.createListado(
      {
        numeroListado: `${tag}_ROJO`,
        fechaRequerida: fechaVencida,
        lineaProduccionId: lineaBotaId,
      },
      adminId,
    );
    createdListadoIds.push(rojoPendiente.id);

    const descontado = await listadosService.createListado(
      {
        numeroListado: `${tag}_DESC`,
        fechaRequerida: fechaVencida,
        lineaProduccionId: lineaBotaId,
      },
      adminId,
    );
    createdListadoIds.push(descontado.id);

    await prisma.listadoMaterial.update({
      where: { id: descontado.id },
      data: { estado: "DESCONTADO" },
    });
    await prisma.listadoSurtidoFrente.updateMany({
      where: { listadoMaterialId: descontado.id },
      data: { estado: "DESCONTADO" },
    });

    const contadores = await listadosQueryService.getContadores(adminId, {
      numeroListado: tag,
      fechaReferencia: "2026-12-10",
    });
    expect(contadores.general.total).toBeGreaterThanOrEqual(2);
    expect(contadores.general.rojo).toBeGreaterThanOrEqual(1);
    expect(contadores.porEstado.DESCONTADO).toBeGreaterThanOrEqual(1);

    // El descontado NO debe contarse como rojo en vista ADMIN_TODO
    const contadoresTodo = await listadosQueryService.getContadores(adminId, {
      numeroListado: `${tag}_DESC`,
      vistaContador: "ADMIN_TODO",
      fechaReferencia: "2026-12-10",
    });
    expect(contadoresTodo.general.rojo).toBe(0);
    expect(contadoresTodo.general.total).toBe(0);

    // Contadores de auditoría (porAfectar / porDescontar)
    const audCounts = await listadosQueryService.getAuditoriaCount(auditor1Id, [
      PERMISOS.LISTADO_SEPARAR,
      PERMISOS.LISTADO_DESCONTAR,
    ]);
    expect(audCounts.porAfectar).toBeGreaterThanOrEqual(1);
    expect(audCounts.count).toBe(audCounts.porAfectar + audCounts.porDescontar);
  });
});
