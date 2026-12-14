import fs from "node:fs";
import path from "node:path";

/**
 * Return .env file precedence order matching Next.js (@next/env) loadEnvConfig.
 * Highest priority file appears first; existing process.env keys always win.
 */
export function getEnvLoadOrder(nodeEnv: string = process.env.NODE_ENV ?? "development"): string[] {
  const normalized =
    nodeEnv === "production" || nodeEnv === "test" ? nodeEnv : "development";
  return normalized === "test"
    ? [`.env.${normalized}.local`, `.env.${normalized}`, ".env"]
    : [`.env.${normalized}.local`, ".env.local", `.env.${normalized}`, ".env"];
}

function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

/**
 * Load missing variables from .env* files in exact Next.js priority order:
 * existing targetEnv > .env.<NODE_ENV>.local > .env.local (except test) > .env.<NODE_ENV> > .env
 */
export function loadNextCompatibleEnv(options?: {
  cwd?: string;
  nodeEnv?: string;
  targetEnv?: Record<string, string | undefined>;
}): string[] {
  const cwd = options?.cwd ?? process.cwd();
  const nodeEnv = options?.nodeEnv ?? options?.targetEnv?.NODE_ENV ?? process.env.NODE_ENV ?? "development";
  const targetEnv = options?.targetEnv ?? process.env;
  const loadedFiles: string[] = [];

  for (const filename of getEnvLoadOrder(nodeEnv)) {
    const fullPath = path.resolve(cwd, filename);
    if (!fs.existsSync(fullPath)) continue;
    const parsed = parseEnvContent(fs.readFileSync(fullPath, "utf8"));
    for (const [key, val] of Object.entries(parsed)) {
      if (targetEnv[key] === undefined) {
        targetEnv[key] = val;
      }
    }
    loadedFiles.push(filename);
  }

  return loadedFiles;
}
