/**
 * Creates the first administrator from ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD
 * (in .env.local or the environment). Refuses to overwrite an existing account.
 * Stop `npm run dev` first when using the embedded development database.
 */
import "./env";
import bcrypt from "bcryptjs";
import { query, queryOne } from "../src/lib/db";

const name = process.env.ADMIN_NAME?.trim();
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? "";

if (!name || !email || !password) {
  console.error("Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD in .env.local first.");
  process.exit(1);
}
if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
  console.error("ADMIN_PASSWORD must be at least 10 characters and contain letters and numbers.");
  process.exit(1);
}
const existing = await queryOne("SELECT id FROM users WHERE email = $1", [email]);
if (existing) {
  console.error(`An account for ${email} already exists. Nothing changed.`);
  process.exit(1);
}
await query("INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin')", [
  email,
  name,
  await bcrypt.hash(password, 12),
]);
console.log(`Administrator ${email} created. You can remove ADMIN_PASSWORD from .env.local now.`);
process.exit(0);
