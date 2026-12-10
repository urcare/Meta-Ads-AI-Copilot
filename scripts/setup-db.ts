import "./env";
import { getDb, query } from "../src/lib/db";

const db = await getDb();
const experts = await query<{ slug: string; name: string }>("SELECT slug, name FROM experts ORDER BY name");
const users = await query<{ n: number }>("SELECT count(*)::int AS n FROM users");
console.log(`Database ready (${db.kind}).`);
console.log(`AI experts: ${experts.map((e) => e.name).join(", ")}`);
console.log(`User accounts: ${users[0].n}${users[0].n === 0 ? " — run `npm run create-admin` next." : ""}`);
process.exit(0);
