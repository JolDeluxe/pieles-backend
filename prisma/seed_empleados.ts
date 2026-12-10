import fs from "node:fs";
import path from "node:path";
import { prisma } from "../src/config/database";
import { securityService } from "../src/modules/auth/services/security.service";

interface EmpleadoSeedDef {
  empleado: string;
  usuario: string;
  nombre: string;
  rolCodigo: "ADMIN" | "AUDITOR" | "ALMACENISTA" | "VISUALIZADOR";
  fechaNacimiento: string;
  lineasCodigos: string[];
}

const EMPLEADOS_PIELES: EmpleadoSeedDef[] = [
  {
    empleado: "37106",
    usuario: "moises.lugo",
    nombre: "Moises Lugo Martinez",
    rolCodigo: "AUDITOR",
    fechaNacimiento: "1990-09-10",
    lineasCodigos: [],
  },
  {
    empleado: "22051",
    usuario: "oscar.murillo",
    nombre: "Oscar Ricardo Murillo Medrano",
    rolCodigo: "ADMIN",
    fechaNacimiento: "1985-05-03",
    lineasCodigos: [],
  },
  {
    empleado: "39458",
    usuario: "paulo.reynoso",
    nombre: "Paulo De Jesus Reynoso Ramirez",
    rolCodigo: "ADMIN",
    fechaNacimiento: "1993-03-25",
    lineasCodigos: [],
  },
  {
    empleado: "39653",
    usuario: "oscar.meza",
    nombre: "Oscar Daniel Meza Muñoz",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "2000-10-15",
    lineasCodigos: ["CHAMARRAS", "BOLSAS"],
  },
  {
    empleado: "41572",
    usuario: "jose.rios",
    nombre: "Jose Israel Rios Reyes",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "1995-11-10",
    lineasCodigos: ["BOTA", "LAGARTO", "BETA_7"],
  },
  {
    empleado: "42426",
    usuario: "luis.manriquez",
    nombre: "Luis Manuel Manriquez Avalos",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "2002-12-17",
    lineasCodigos: ["ALTA_CALIDAD", "BILLETERAS", "CINTOS", "CINTOS_MAQ"],
  },
  {
    empleado: "10027",
    usuario: "alfonso.avalos",
    nombre: "Alfonso Avalos Rosas",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "1980-06-15",
    lineasCodigos: [],
  },
  {
    empleado: "41532",
    usuario: "juan.munoz",
    nombre: "Juan Jesus Muñoz Muñoz",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "1999-01-31",
    lineasCodigos: [],
  },
  {
    empleado: "41924",
    usuario: "jose.rocha",
    nombre: "Jose Eduardo Rocha Zuñiga",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "1986-10-13",
    lineasCodigos: [],
  },
  {
    empleado: "41962",
    usuario: "juan.silva",
    nombre: "Juan Carlos Noe Silva Hernandez",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "2001-11-23",
    lineasCodigos: [],
  },
  {
    empleado: "42435",
    usuario: "edith.sanchez",
    nombre: "Edith Del Rosario Sanchez Ramirez",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "1994-07-31",
    lineasCodigos: [],
  },
  {
    empleado: "42462",
    usuario: "francisco.hernandez",
    nombre: "Francisco Leonardo Hernandez Becerra",
    rolCodigo: "ALMACENISTA",
    fechaNacimiento: "2008-08-05",
    lineasCodigos: [],
  },
  {
    empleado: "26008",
    usuario: "jaime.meza",
    nombre: "Jaime Meza Muñoz",
    rolCodigo: "VISUALIZADOR",
    fechaNacimiento: "1985-02-06",
    lineasCodigos: [],
  },
  {
    empleado: "26014",
    usuario: "carlos.espinoza",
    nombre: "Carlos Ramon Espinoza Velez",
    rolCodigo: "VISUALIZADOR",
    fechaNacimiento: "1986-04-01",
    lineasCodigos: [],
  },
  {
    empleado: "40297",
    usuario: "juan.rangel",
    nombre: "Juan Pedro Rangel Reyes",
    rolCodigo: "VISUALIZADOR",
    fechaNacimiento: "1997-05-11",
    lineasCodigos: [],
  },
  {
    empleado: "40735",
    usuario: "cesar.hernandez",
    nombre: "Cesar Oswaldo Hernandez Zuñiga",
    rolCodigo: "VISUALIZADOR",
    fechaNacimiento: "2003-07-20",
    lineasCodigos: [],
  },
  {
    empleado: "41726",
    usuario: "karime.terriquez",
    nombre: "Karime Terriquez Zamora",
    rolCodigo: "VISUALIZADOR",
    fechaNacimiento: "2001-12-03",
    lineasCodigos: [],
  },
];

const IMG_DIR = path.resolve(__dirname, "../uploads/img");
const ALLOWED_EXTS = [".jpg", ".jpeg", ".png", ".webp"];

function resolveEmpleadoFotoUrl(numeroEmpleado: string): string | null {
  if (!fs.existsSync(IMG_DIR)) return null;
  const files = fs.readdirSync(IMG_DIR);
  const match = files.find((f) => {
    const ext = path.extname(f).toLowerCase();
    const base = path.basename(f, path.extname(f));
    return base === numeroEmpleado && ALLOWED_EXTS.includes(ext);
  });
  return match ? `/uploads/img/${match}` : null;
}

async function main() {
  console.log("==================================================");
  console.log("Iniciando Seed de Empleados de Pieles");
  console.log(`Directorio de imágenes: ${IMG_DIR}`);
  console.log("==================================================");

  const superAdmin = await prisma.usuario.findFirstOrThrow({
    where: { rol: { codigo: "SUPER_ADMIN" }, estado: "ACTIVO" },
  });
  const deptoPieles = await prisma.departamento.findUniqueOrThrow({
    where: { codigo: "PIELES" },
  });
  const roles = await prisma.rol.findMany();
  const rolMap = new Map(roles.map((r) => [r.codigo, r.id]));

  const lineas = await prisma.lineaProduccion.findMany({
    where: { departamentoId: deptoPieles.id },
  });
  const lineaMap = new Map(lineas.map((l) => [l.codigo, l.id]));

  // 1. Borrar TODOS los usuarios excepto SUPER_ADMIN y VISUALIZADOR
  const usuariosABorrar = await prisma.usuario.findMany({
    where: {
      rol: {
        codigo: { notIn: ["SUPER_ADMIN", "VISUALIZADOR"] },
      },
    },
    select: { id: true, usuario: true },
  });
  const idsABorrar = usuariosABorrar.map((u) => u.id);

  if (idsABorrar.length > 0) {
    await prisma.listadoMaterial.updateMany({
      where: { creadoPorUsuarioId: { in: idsABorrar } },
      data: { creadoPorUsuarioId: superAdmin.id },
    });
    await prisma.historialEstadoListado.updateMany({
      where: { cambiadoPorUsuarioId: { in: idsABorrar } },
      data: { cambiadoPorUsuarioId: superAdmin.id },
    });
    await prisma.historialEstadoFrente.updateMany({
      where: { cambiadoPorUsuarioId: { in: idsABorrar } },
      data: { cambiadoPorUsuarioId: superAdmin.id },
    });
    await prisma.historialFechaRequerida.updateMany({
      where: { usuarioId: { in: idsABorrar } },
      data: { usuarioId: superAdmin.id },
    });
    await prisma.listadoSurtidoFrente.updateMany({
      where: { separadoPorId: { in: idsABorrar } },
      data: { separadoPorId: null },
    });
    await prisma.listadoSurtidoFrente.updateMany({
      where: { entregadoPorId: { in: idsABorrar } },
      data: { entregadoPorId: null },
    });
    await prisma.listadoSurtidoFrente.updateMany({
      where: { validadoPorId: { in: idsABorrar } },
      data: { validadoPorId: null },
    });
    await prisma.listadoSurtidoFrente.updateMany({
      where: { descontadoPorId: { in: idsABorrar } },
      data: { descontadoPorId: null },
    });
    await prisma.registroAuditoria.deleteMany({ where: { usuarioId: { in: idsABorrar } } });
    await prisma.sesion.deleteMany({ where: { usuarioId: { in: idsABorrar } } });
    await prisma.usuarioLineaProduccion.deleteMany({ where: { usuarioId: { in: idsABorrar } } });
    await prisma.excepcionPermisoUsuario.deleteMany({ where: { usuarioId: { in: idsABorrar } } });
    await prisma.usuarioAutorizacionValeArea.deleteMany({ where: { usuarioId: { in: idsABorrar } } });
    await prisma.usuarioAutorizacionValeDepartamento.deleteMany({ where: { usuarioId: { in: idsABorrar } } });

    const deleted = await prisma.usuario.deleteMany({ where: { id: { in: idsABorrar } } });
    console.log(`1. Usuarios previos eliminados (excepto SUPER_ADMIN y VISUALIZADOR): ${deleted.count}`);
  } else {
    console.log("1. Sin usuarios previos que eliminar.");
  }

  // 2. Insertar / actualizar los 17 empleados con contraseña 123456789 y foto desde uploads/img
  const defaultPassword = "123456789";
  const passwordHash = securityService.hashPassword(defaultPassword);
  const passwordEncrypted = securityService.encryptPassword(defaultPassword);

  let conFoto = 0;
  let sinFoto = 0;

  for (const emp of EMPLEADOS_PIELES) {
    const rolId = rolMap.get(emp.rolCodigo);
    if (!rolId) throw new Error(`Rol no encontrado: ${emp.rolCodigo}`);

    const fotoUrl = resolveEmpleadoFotoUrl(emp.empleado);
    if (fotoUrl) conFoto++;
    else {
      sinFoto++;
      console.warn(`   ⚠️ Sin imagen en uploads/img para empleado ${emp.empleado} (${emp.nombre})`);
    }

    const tipoSurtidoAlmacen =
      emp.rolCodigo === "ALMACENISTA"
        ? emp.lineasCodigos.length > 0
          ? "TODOS"
          : "SIN_LINEAS"
        : null;
    const tipoMaterialAuditor = emp.rolCodigo === "AUDITOR" ? "TODOS" : null;

    const user = await prisma.usuario.upsert({
      where: { usuario: emp.usuario },
      update: {
        nombre: emp.nombre,
        passwordHash,
        passwordEncrypted,
        rolId,
        departamentoId: deptoPieles.id,
        fechaDeNacimiento: new Date(`${emp.fechaNacimiento}T00:00:00.000Z`),
        fotoUrl,
        tipoSurtidoAlmacen,
        tipoMaterialAuditor,
        estado: "ACTIVO",
      },
      create: {
        usuario: emp.usuario,
        nombre: emp.nombre,
        passwordHash,
        passwordEncrypted,
        rolId,
        departamentoId: deptoPieles.id,
        fechaDeNacimiento: new Date(`${emp.fechaNacimiento}T00:00:00.000Z`),
        fotoUrl,
        tipoSurtidoAlmacen,
        tipoMaterialAuditor,
        estado: "ACTIVO",
      },
    });

    await prisma.usuarioLineaProduccion.deleteMany({ where: { usuarioId: user.id } });
    for (const codigoLinea of emp.lineasCodigos) {
      const lineaId = lineaMap.get(codigoLinea);
      if (!lineaId) throw new Error(`Línea no encontrada: ${codigoLinea}`);
      await prisma.usuarioLineaProduccion.create({
        data: {
          usuarioId: user.id,
          lineaProduccionId: lineaId,
          tipoAsignacion: "TITULAR",
          estado: "ACTIVO",
        },
      });
    }
  }

  console.log(`2. Empleados procesados: ${EMPLEADOS_PIELES.length} (con foto: ${conFoto}, sin foto: ${sinFoto})`);
  console.log("✅ Seed de empleados completado.");
}

main()
  .catch((err) => {
    console.error("❌ Error en seed_empleados:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
