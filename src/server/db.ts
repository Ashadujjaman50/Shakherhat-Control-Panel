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
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// Stored MySQL TIMESTAMP values (e.g. orders.created_at) hold Bangladesh (+06:00) wall-clock times under UTC session
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'");
});

/**
 * Verifies MySQL connectivity without creating or altering any tables.
 * Strict project rule: never create new tables in MySQL; only write to `products`, `orders`, and `order_details`.
 */
export async function initDb() {
  try {
    const connection = await pool.getConnection();
    try {
      await connection.ping();
    } finally {
      connection.release();
    }
  } catch (error: any) {
    console.warn('MySQL database initialization notice:', error.message || error);
  }
}

export default pool;
