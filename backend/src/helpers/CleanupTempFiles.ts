import fs from "fs";
import path from "path";
import { logger } from "../utils/logger";

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

/**
 * Elimina archivos temporales huérfanos (`temp_*`) con más de 2 horas de antigüedad
 * dentro de la carpeta `public/` sin tocar archivos multimedia reales de usuarios.
 */
export const cleanupOrphanTempFiles = async (): Promise<number> => {
  const publicDir = path.resolve(__dirname, "..", "..", "public");
  if (!fs.existsSync(publicDir)) return 0;

  let removedCount = 0;
  const cutoff = Date.now() - TWO_HOURS_MS;

  const walkAndClean = async (dir: string): Promise<void> => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walkAndClean(fullPath);
      } else if (entry.isFile() && entry.name.startsWith("temp_")) {
        try {
          const stat = await fs.promises.stat(fullPath);
          if (stat.mtimeMs < cutoff) {
            await fs.promises.unlink(fullPath);
            removedCount++;
          }
        } catch {
          // Ignorar archivos bloqueados o eliminados concurrentemente
        }
      }
    }
  };

  await walkAndClean(publicDir);
  if (removedCount > 0) {
    logger.info(`[CleanupTempFiles] Eliminados ${removedCount} archivo(s) temporal(es) huérfano(s).`);
  }
  return removedCount;
};

export default cleanupOrphanTempFiles;
