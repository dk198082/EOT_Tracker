import { readFile } from "node:fs/promises";
import { pool, ETO_DATABASE } from "@workspace/db";
import { logger } from "../lib/logger";

async function main() {
  const client = await pool.connect();
  try {
    const { rows } = await client.query("SELECT current_database() = $1 AS correct", [ETO_DATABASE]);
    if (!rows[0]?.correct) throw new Error("Unexpected database target; migration refused");
    const sql = await readFile(new URL("../../../../lib/db/migrations/20261120_entity_formulas_and_exchange_rate.sql", import.meta.url), "utf8");
    await client.query(sql);
    logger.info("Entity pricing columns are ready in crm");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

main().catch((error) => {
  logger.error({ err: error }, "Entity pricing migration failed");
  process.exitCode = 1;
}).finally(() => pool.end());
