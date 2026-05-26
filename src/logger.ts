import winston from "winston";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

// Crear carpeta de logs si no existe
const logsDir = resolve("logs");
mkdirSync(logsDir, { recursive: true });

// Nombre del archivo basado en fecha/hora de ejecución
const timestamp = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
const logFile = resolve(logsDir, `execution_${timestamp}.txt`);

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
  winston.format.printf(
    ({ timestamp, level, message }) =>
      `${timestamp} [${level.toUpperCase()}] ${message}`,
  ),
);

export const logger = winston.createLogger({
  level: "info",
  format: logFormat,
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: logFile }),
  ],
});

logger.info(`📄 Logs guardados en: ${logFile}`);
