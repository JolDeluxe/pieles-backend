import { prisma } from "../src/config/database";
import { securityService } from "../src/modules/auth/services/security.service";
import { PERMISOS, PERMISOS_METADATA } from "../src/config/permissions";
import { syncHistorico } from "../scripts/sync-historico";

/**
 * Seed Oficial para Producción y Desarrollo.
 *
 * Configuración:
 * 1. Limpieza de datos (purgado seguro) si se requiere reiniciar la BD o ejecutar múltiples veces.
 * 2. Departamento base: PIELES (único departamento operativo).
 * 3. Líneas de Producción oficiales (definidas en catálogo base).
 * 4. Matriz completa de permisos y roles del sistema.
 * 5. Usuarios Iniciales: SUPER_ADMIN ("admin" configurable vía .env) y VISUALIZADOR ("visualizador").
 * 6. Sincronización automática del histórico de listados (backend/scripts/sync-historico.ts).
 */
async function main() {
  console.log("==================================================");
  console.log("Iniciando Seed Oficial de Base de Datos");
  console.log("==================================================");

  // 0. Limpieza previa para permitir re-ejecución limpia (Idempotencia / Reset)
  console.log("0. Limpiando datos operativos previos...");
  // Purgar en orden inverso a dependencias de clave foránea
  await prisma.historialEstadoVale.deleteMany();
  await prisma.valeMaterial.deleteMany();
  await prisma.usuarioAutorizacionValeDepartamento.deleteMany();
  await prisma.usuarioAutorizacionValeArea.deleteMany();
  await prisma.historialEstadoFrente.deleteMany();
  await prisma.historialEstadoListado.deleteMany();
  await prisma.listadoSurtidoFrente.deleteMany();
  await prisma.listadoMaterial.deleteMany();
  await prisma.registroAuditoria.deleteMany();
  await prisma.sesion.deleteMany();
  await prisma.usuarioLineaProduccion.deleteMany();
  await prisma.excepcionPermisoUsuario.deleteMany();
  await prisma.usuario.deleteMany();
  console.log("   -> Tablas operativas y usuarios limpiados correctamente.");

  // 1. Departamento inicial (PIELES es el único departamento del sistema)
  console.log("1. Sincronizando departamento base...");
  const deptoPieles = await prisma.departamento.upsert({
    where: { codigo: "PIELES" },
    update: { nombre: "Pieles", estado: "ACTIVO" },
    create: {
      codigo: "PIELES",
      nombre: "Pieles",
      estado: "ACTIVO",
    },
  });

  // 2. Líneas de Producción institucionales (Almacén de Pieles)
  console.log("2. Sincronizando líneas de producción institucionales...");
  const lineasPielesBase: Array<{ codigo: string; nombre: string; area: "BOTA" | "ACCESORIOS"; orden: number; diasTolerancia: number }> = [
    // BOTA:
    { codigo: "BOTA", nombre: "BOTA", area: "BOTA", orden: 1, diasTolerancia: 3 },
    { codigo: "ALTA_CALIDAD", nombre: "ALTA CALIDAD", area: "BOTA", orden: 2, diasTolerancia: 7 },
    { codigo: "LAGARTO", nombre: "LAGARTO", area: "BOTA", orden: 3, diasTolerancia: 7 },
    { codigo: "BETA_7", nombre: "BETA 7", area: "BOTA", orden: 4, diasTolerancia: 7 },

    // ACCESORIOS:
    { codigo: "CINTOS", nombre: "CINTOS", area: "ACCESORIOS", orden: 1, diasTolerancia: 4 },
    { codigo: "CINTOS_MAQ", nombre: "CINTOS MAQ", area: "ACCESORIOS", orden: 2, diasTolerancia: 7 },
    { codigo: "BILLETERAS", nombre: "BILLETERAS", area: "ACCESORIOS", orden: 3, diasTolerancia: 7 },
    { codigo: "CHAMARRAS", nombre: "CHAMARRAS", area: "ACCESORIOS", orden: 4, diasTolerancia: 7 },
    { codigo: "BOLSAS", nombre: "BOLSA", area: "ACCESORIOS", orden: 5, diasTolerancia: 7 },
    { codigo: "CHARMS", nombre: "CHARMS", area: "ACCESORIOS", orden: 6, diasTolerancia: 7 },
    { codigo: "PEQUENA_MARROQUINERIA", nombre: "PEQUEÑA MARROQUINERIA", area: "ACCESORIOS", orden: 7, diasTolerancia: 7 },
  ];

  for (const lin of lineasPielesBase) {
    await prisma.lineaProduccion.upsert({
      where: { codigo: lin.codigo },
      update: {
        nombre: lin.nombre,
        departamentoId: deptoPieles.id,
        area: lin.area,
        orden: lin.orden,
        diasTolerancia: lin.diasTolerancia,
        estado: "ACTIVO",
      },
      create: {
        codigo: lin.codigo,
        nombre: lin.nombre,
        departamentoId: deptoPieles.id,
        area: lin.area,
        orden: lin.orden,
        diasTolerancia: lin.diasTolerancia,
        estado: "ACTIVO",
      },
    });
  }

  // 3. Sincronizar Catálogo de Permisos
  console.log("3. Sincronizando catálogo de capacidades (permisos)...");
  const permisosCreados: Record<string, { id: number; codigo: string }> = {};

  for (const meta of PERMISOS_METADATA) {
    const permiso = await prisma.permiso.upsert({
      where: { codigo: meta.codigo },
      update: {
        modulo: meta.modulo,
        descripcion: meta.descripcion,
        estado: "ACTIVO",
      },
      create: {
        codigo: meta.codigo,
        modulo: meta.modulo,
        descripcion: meta.descripcion,
        estado: "ACTIVO",
      },
    });
    permisosCreados[permiso.codigo] = permiso;
  }
  console.log(`   ${Object.keys(permisosCreados).length} permisos sincronizados.`);

  // 4. Roles y Asignación de Permisos Default
  console.log("4. Sincronizando roles y asignando permisos default...");
  const rolesDefinicion = [
    {
      codigo: "SUPER_ADMIN",
      nombre: "Super Administrador",
      permisosDefault: Object.values(PERMISOS), // Todos los permisos
    },
    {
      codigo: "ADMIN",
      nombre: "Administrador",
      permisosDefault: [
        PERMISOS.USUARIO_VER,
        PERMISOS.USUARIO_CREAR,
        PERMISOS.USUARIO_EDITAR,
        PERMISOS.DEPARTAMENTO_VER,
        PERMISOS.ROL_VER,
        PERMISOS.PERMISO_VER,
        PERMISOS.LISTADO_VER,
        PERMISOS.LISTADO_CREAR,
        PERMISOS.LISTADO_EDITAR,
        PERMISOS.LISTADO_CANCELAR,
        PERMISOS.LISTADO_SEPARAR,
        PERMISOS.LISTADO_ENTREGAR,
        PERMISOS.LISTADO_DESCONTAR,
        PERMISOS.LISTADO_RETROCEDER,
        PERMISOS.VALE_VER,
        PERMISOS.VALE_CREAR,
        PERMISOS.VALE_EDITAR,
        PERMISOS.VALE_CANCELAR,
        PERMISOS.VALE_SEPARAR,
        PERMISOS.VALE_ENTREGAR,
        PERMISOS.VALE_DESCONTAR,
        PERMISOS.VALE_RETROCEDER,
        PERMISOS.VALE_RETROCEDER_DESCUENTO,
      ],
    },
    {
      codigo: "ALMACENISTA",
      nombre: "Almacenista de Material",
      permisosDefault: [
        PERMISOS.DEPARTAMENTO_VER,
        PERMISOS.LISTADO_VER,
        PERMISOS.LISTADO_ENTREGAR,
        PERMISOS.VALE_VER,
        PERMISOS.VALE_SEPARAR,
        PERMISOS.VALE_ENTREGAR,
      ],
    },
    {
      codigo: "AUDITOR",
      nombre: "Auditor de Operaciones",
      permisosDefault: [
        PERMISOS.DEPARTAMENTO_VER,
        PERMISOS.ROL_VER,
        PERMISOS.PERMISO_VER,
        PERMISOS.LISTADO_VER,
        PERMISOS.LISTADO_CREAR,
        PERMISOS.LISTADO_EDITAR,
        PERMISOS.LISTADO_CANCELAR,
        PERMISOS.LISTADO_SEPARAR,
        PERMISOS.LISTADO_DESCONTAR,
        PERMISOS.LISTADO_RETROCEDER,
        PERMISOS.VALE_VER,
        PERMISOS.VALE_CREAR,
        PERMISOS.VALE_EDITAR,
        PERMISOS.VALE_CANCELAR,
        PERMISOS.VALE_DESCONTAR,
        PERMISOS.VALE_RETROCEDER,
        PERMISOS.VALE_RETROCEDER_DESCUENTO,
        PERMISOS.REGISTRO_SISTEMA_VER,
      ],
    },
    {
      codigo: "VISUALIZADOR",
      nombre: "Visualizador",
      permisosDefault: [
        PERMISOS.DEPARTAMENTO_VER,
        PERMISOS.ROL_VER,
        PERMISOS.PERMISO_VER,
        PERMISOS.USUARIO_VER,
        PERMISOS.LISTADO_VER,
        PERMISOS.VALE_VER,
        PERMISOS.REGISTRO_SISTEMA_VER,
      ],
    },
  ];

  const rolesRegistrados: Record<string, { id: number; codigo: string }> = {};

  for (const rolDef of rolesDefinicion) {
    const rol = await prisma.rol.upsert({
      where: { codigo: rolDef.codigo },
      update: {
        nombre: rolDef.nombre,
        estado: "ACTIVO",
      },
      create: {
        codigo: rolDef.codigo,
        nombre: rolDef.nombre,
        estado: "ACTIVO",
      },
    });
    rolesRegistrados[rolDef.codigo] = rol;

    // Limpiar permisos previos del rol para garantizar sincronización exacta con permisosDefault
    await prisma.rolPermiso.deleteMany({
      where: { rolId: rol.id },
    });

    // Asignar permisos default para el rol
    for (const codPermiso of rolDef.permisosDefault) {
      const p = permisosCreados[codPermiso];
      if (p) {
        await prisma.rolPermiso.upsert({
          where: {
            rolId_permisoId: {
              rolId: rol.id,
              permisoId: p.id,
            },
          },
          update: { estado: "ACTIVO" },
          create: {
            rolId: rol.id,
            permisoId: p.id,
            estado: "ACTIVO",
          },
        });
      }
    }
  }

  // 5. Usuario Inicial: Único Super Administrador
  console.log("5. Creando usuario Super Administrador inicial...");
  const adminUsuario = process.env.SUPER_ADMIN_USUARIO || "admin";
  const adminPassword = process.env.SUPER_ADMIN_PASSWORD || "Deadmau6";
  const adminPasswordHash = securityService.hashPassword(adminPassword);
  const adminPasswordEncrypted = securityService.encryptPassword(adminPassword);

  const rolSuperAdmin = rolesRegistrados["SUPER_ADMIN"]!;

  const superAdminUsuario = await prisma.usuario.upsert({
    where: { usuario: adminUsuario },
    update: {
      passwordHash: adminPasswordHash,
      passwordEncrypted: adminPasswordEncrypted,
      rolId: rolSuperAdmin.id,
      departamentoId: deptoPieles.id,
      estado: "ACTIVO",
    },
    create: {
      usuario: adminUsuario,
      nombre: "Super Administrador",
      passwordHash: adminPasswordHash,
      passwordEncrypted: adminPasswordEncrypted,
      rolId: rolSuperAdmin.id,
      departamentoId: deptoPieles.id,
      estado: "ACTIVO",
    },
  });
  console.log(`   -> Super Admin creado: "${adminUsuario}" (Clave configurada)`);

  const rolVisualizador = rolesRegistrados["VISUALIZADOR"];
  if (rolVisualizador) {
    await prisma.usuario.upsert({
      where: { usuario: "visualizador" },
      update: {
        nombre: "Visualizador",
        passwordHash: adminPasswordHash,
        passwordEncrypted: adminPasswordEncrypted,
        rolId: rolVisualizador.id,
        departamentoId: deptoPieles.id,
        estado: "ACTIVO",
      },
      create: {
        usuario: "visualizador",
        nombre: "Visualizador",
        passwordHash: adminPasswordHash,
        passwordEncrypted: adminPasswordEncrypted,
        rolId: rolVisualizador.id,
        departamentoId: deptoPieles.id,
        estado: "ACTIVO",
      },
    });
    console.log(`   -> Usuario Visualizador creado: "visualizador"`);
  }

  // 6. Registro de auditoría
  await prisma.registroAuditoria.create({
    data: {
      usuarioId: superAdminUsuario.id,
      accion: "SEED_INICIAL",
      entidad: "Sistema",
      entidadId: superAdminUsuario.id,
      detalle: "Inicialización oficial de departamentos, líneas, permisos y super administrador.",
    },
  });

  // 7. Sincronizar Histórico de Listados (backend/scripts/sync-historico.ts)
  console.log("7. Ejecutando sincronización de histórico de listados...");
  await syncHistorico();

  console.log("==================================================");
  console.log("✅ Seed oficial completado exitosamente!");
  console.log("==================================================");
}

main()
  .catch((e) => {
    console.error("❌ Error al ejecutar seed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });