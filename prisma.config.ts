import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Le CLI (migrations, studio) passe par la connexion directe Neon (sans pooler).
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL },
});
