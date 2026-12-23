import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { resolveAppFile } from './utils/appPaths.js';

dotenv.config({ path: resolveAppFile('.env') });

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 3306,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  timezone: '+06:00',
  connectTimeout: 8000,
  enableKeepAlive: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

const mysqlState: {
  ok: boolean | null;
  error: string | null;
  latencyMs: number | null;
  lastCheckedAt: string | null;
} = {
  ok: null,
  error: null,
  latencyMs: null,
  lastCheckedAt: null,
};

// Stored MySQL TIMESTAMP values (e.g. orders.created_at) hold Bangladesh (+06:00) wall-clock times under UTC session
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'");
});

/**
 * Verifies MySQL connectivity without creating or altering any tables.
 * Strict project rule: never create new tables in MySQL; only write to `products`, `orders`, and `order_details`.
 */
export async function initDb() {
  const startedAt = Date.now();
  try {
    const connection = await pool.getConnection();
    try {
      await connection.ping();
      mysqlState.ok = true;
      mysqlState.error = null;
      mysqlState.latencyMs = Date.now() - startedAt;
      mysqlState.lastCheckedAt = new Date().toISOString();
    } finally {
      connection.release();
    }
  } catch (error: any) {
    mysqlState.ok = false;
    mysqlState.error = error?.code ? `${error.code}: ${error.message}` : (error?.message || String(error));
    mysqlState.latencyMs = Date.now() - startedAt;
    mysqlState.lastCheckedAt = new Date().toISOString();
    console.warn('MySQL database initialization notice:', mysqlState.error);
  }
}

export function getMysqlDiagnostics() {
  return { ...mysqlState };
}

export default pool;
