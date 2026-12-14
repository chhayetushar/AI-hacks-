import path from "node:path";
import { defineConfig } from "prisma/config";
import { loadNextCompatibleEnv } from "./lib/env-loader";

loadNextCompatibleEnv();

// Allow single-URL local Postgres setups (e.g. Docker Compose) without duplicating DIRECT_URL
if (process.env.DATABASE_URL && !process.env.DIRECT_URL) {
  process.env.DIRECT_URL = process.env.DATABASE_URL;
}

export default defineConfig({
  schema: path.join("prisma", "schema.prisma"),
  migrations: {
    path: path.join("prisma", "migrations"),
    seed: "tsx prisma/seed.ts",
  },
});
