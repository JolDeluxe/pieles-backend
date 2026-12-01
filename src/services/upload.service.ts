import multer from "multer";
import * as path from "path";
import * as fs from "fs";
import sharp from "sharp";
import { BadRequestError } from "../utils/errors";

/**
 * Directorio raíz para archivos subidos en backend/uploads
 */
export const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");
export const USERS_UPLOADS_DIR = path.join(UPLOADS_DIR, "users");

// Asegurar que las carpetas existan de forma segura al iniciar
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(USERS_UPLOADS_DIR)) {
  fs.mkdirSync(USERS_UPLOADS_DIR, { recursive: true });
}

// Configuración de Multer usando MemoryStorage para procesar y optimizar con Sharp antes de escribir a disco
const memoryStorage = multer.memoryStorage();

/**
 * Middleware Multer universal para subir foto de usuario (admite cualquier formato de imagen, HEIC, JPEG, PNG, etc. y sin restricciones de MIME artificiales)
 * Límite amplio de 50MB por si suben fotos de cámaras de alta resolución o móviles modernos
 */
export const uploadUserAvatar = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB máx entrada
  },
}).single("foto");

/**
 * Procesa y comprime la imagen subida con Sharp:
 * - Soporta JPEG, PNG, WEBP, AVIF, HEIC/HEIF, TIFF, GIF, SVG, etc.
 * - Auto-rota según metadatos EXIF del teléfono (orientación vertical/horizontal)
 * - Redimensiona a un avatar cuadrado de 400x400 px con recorte inteligente
 * - Convierte a formato WebP optimizado (~15-30 KB)
 * - Nombra el archivo con formato user_<id_usuario>.webp
 * - Retorna la ruta relativa para consumo público (/uploads/users/user_<id>.webp)
 */
export async function processAndSaveUserAvatar(
  userId: number,
  buffer: Buffer,
): Promise<{ fileName: string; relativeUrl: string; filePath: string }> {
  const fileName = `user_${userId}.webp`;
  const filePath = path.join(USERS_UPLOADS_DIR, fileName);

  try {
    await sharp(buffer, { failOn: "none" })
      .rotate() // Respeta orientación EXIF de fotos tomadas con móviles (iPhone/Android)
      .resize(400, 400, {
        fit: "cover",
        position: "center",
      })
      .webp({ quality: 80, effort: 4 })
      .toFile(filePath);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Error al procesar la imagen";
    throw new BadRequestError(`No fue posible procesar la imagen proporcionada: ${msg}`);
  }

  const relativeUrl = `/uploads/users/${fileName}`;

  return {
    fileName,
    relativeUrl,
    filePath,
  };
}

/**
 * Elimina la foto de un usuario si existe físicamente en disco
 */
export async function deleteUserAvatarFile(fotoUrl?: string | null): Promise<void> {
  if (!fotoUrl) return;

  try {
    // Si la URL es relativa (/uploads/users/user_1.webp)
    const baseName = path.basename(fotoUrl);
    if (!baseName) return;

    const fullPath = path.join(USERS_UPLOADS_DIR, baseName);
    if (fs.existsSync(fullPath)) {
      await fs.promises.unlink(fullPath);
    }
  } catch {
    // Ignorar errores de borrado si el archivo ya no existía
  }
}
