import { readFileSync, appendFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { logger } from "./logger.js";
import { config } from "./config.js";
import { AWSBrowser } from "./aws/browser.js";

function loadLines(filePath: string): string[] {
  if (!existsSync(filePath)) return [];
  return readFileSync(filePath, "utf-8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

function appendToFile(filePath: string, repo: string): void {
  appendFileSync(resolve(filePath), `${repo}\n`, "utf-8");
}

async function main(): Promise<void> {
  logger.info("🚀 Iniciando script de creación de ramas...");

  const allRepos = loadLines(resolve(config.reposFile));
  if (allRepos.length === 0) {
    logger.error(`❌ No se encontraron repositorios en '${config.reposFile}'`);
    process.exit(1);
  }

  // Filtrar repos ya completados y no encontrados
  const completed = new Set(loadLines(resolve(config.completedFile)));
  const notFound = new Set(loadLines(resolve(config.notFoundFile)));
  const alreadyProcessed = new Set([...completed, ...notFound]);
  const repos = allRepos.filter((r) => !alreadyProcessed.has(r));

  if (repos.length === 0) {
    logger.info("✅ Todos los repositorios ya fueron procesados.");
    logger.info(`   ✅ Completados: ${completed.size}`);
    logger.info(`   🔍 No encontrados: ${notFound.size}`);
    process.exit(0);
  }

  const skipped = allRepos.length - repos.length;
  if (skipped > 0) {
    logger.info(`⏭️  ${skipped} repos ya procesados, se omiten.`);
  }

  logger.info(`📋 Repositorios pendientes (${repos.length}):`);
  repos.forEach((r, i) => logger.info(`   ${i + 1}. ${r}`));
  logger.info(`🌿 Rama a crear: '${config.branch.name}' desde '${config.branch.from}'`);

  const awsBrowser = new AWSBrowser();
  const results = await awsBrowser.fullBranchFlow(
    repos,
    (repo) => {
      appendToFile(config.completedFile, repo);
      logger.info(`📝 '${repo}' agregado a completed.txt`);
    },
    (repo) => {
      appendToFile(config.notFoundFile, repo);
      logger.info(`📝 '${repo}' agregado a not-found.txt`);
    },
  );

  // Resumen
  const ok = results.filter((r) => r.success).length;
  const notFoundCount = results.filter((r) => r.error === "REPO_NOT_FOUND").length;
  const fail = results.filter((r) => !r.success && r.error !== "REPO_NOT_FOUND").length;

  logger.info("\n" + "═".repeat(60));
  logger.info("📊 RESUMEN");
  logger.info("═".repeat(60));
  logger.info(`   ✅ Exitosos: ${ok}`);
  logger.info(`   🔍 No encontrados: ${notFoundCount}`);
  logger.info(`   ❌ Fallidos: ${fail}`);
  for (const r of results) {
    const icon = r.success ? "✅" : r.error === "REPO_NOT_FOUND" ? "🔍" : "❌";
    const detail = r.error === "REPO_NOT_FOUND" ? "repo no encontrado" : r.error ?? "";
    logger.info(`   ${icon} ${r.repo}${detail ? ` — ${detail}` : ""}`);
  }
  logger.info("═".repeat(60));

  if (notFoundCount > 0) {
    logger.info(`\n⚠️  Revisa '${config.notFoundFile}' para los repos no encontrados.`);
  }

  logger.info("\n🌐 Browser abierto. Presiona Ctrl+C para cerrar.");

  const shutdown = async (signal: string) => {
    logger.info(`\n⛔ ${signal} recibido, cerrando browser...`);
    await awsBrowser.close();
    logger.info("✅ Proceso finalizado");
    process.exit(0);
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await new Promise(() => {});
}

main().catch((err) => {
  logger.error(`Fatal: ${err}`);
  process.exit(1);
});
