/**
 * Resets the password of the account in ADMIN_EMAIL to ADMIN_PASSWORD (from .env.local),
 * reactivates it and signs out its existing sessions.
 * Stop `npm run dev` first when using the embedded development database.
 */
import "./env";
import bcrypt from "bcryptjs";
import { query, queryOne } from "../src/lib/db";

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? "";

if (!email || !password) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env.local first.");
  process.exit(1);
}
if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
  console.error("ADMIN_PASSWORD must be at least 10 characters and contain letters and numbers.");
  process.exit(1);
}
const user = await queryOne<{ id: string }>("SELECT id FROM users WHERE email = $1", [email]);
if (!user) {
  console.error(`No account found for ${email}. Use \`npm run create-admin\` to create it.`);
  process.exit(1);
}
await query("UPDATE users SET password_hash = $1, is_active = true WHERE id = $2", [await bcrypt.hash(password, 12), user.id]);
await query("DELETE FROM auth_sessions WHERE user_id = $1", [user.id]);
console.log(`Password for ${email} has been reset. Remove ADMIN_PASSWORD from .env.local now.`);
process.exit(0);
