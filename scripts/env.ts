import fs from "node:fs";

/** Load .env.local / .env for CLI scripts (Next.js does this itself for the app). */
for (const file of [".env.local", ".env"]) {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
