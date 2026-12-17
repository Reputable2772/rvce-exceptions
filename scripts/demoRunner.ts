/** Deterministic CLI Demo Runner for Dunder Mifflin Supply Chain Recovery. */

import { createDb } from "../backend/src/db/client.js";
import { seedDatabase } from "../backend/src/db/seed.js";

async function main(): Promise<void> {
  process.env.DEMO_MODE = process.env.DEMO_MODE ?? "true";
  const db = await createDb();
  try {
    const seeded = await seedDatabase(db, { reset: true });
    console.log("Demo seed ready:", seeded);
  } finally {
    await db.close();
  }
}

void main();
