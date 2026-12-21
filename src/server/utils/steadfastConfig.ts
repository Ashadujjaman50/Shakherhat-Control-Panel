import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { getDb } from '../sqlite.js';
import { resolveAppFile } from './appPaths.js';

export function readCurrentEnv(): Record<string, string | undefined> {
  const envPath = resolveAppFile('.env');
  let currentEnv: Record<string, string | undefined> = { ...process.env };
  if (fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath));
    currentEnv = { ...currentEnv, ...parsed };
  }
  return currentEnv;
}

export function getSteadfastCredentials(): { apiKey: string; secretKey: string; baseUrl: string } {
  const env = readCurrentEnv();
  const db = getDb();
  const sf = db.prepare("SELECT * FROM courier_configs WHERE provider = 'steadfast'").get() as any;

  const apiKey = String(env.STEADFAST_API_KEY || sf?.api_key || '').trim();
  const secretKey = String(env.STEADFAST_SECRET_KEY || sf?.secret_key || '').trim();
  const baseUrl = String(env.STEADFAST_BASE_URL || sf?.base_url || 'https://portal.packzy.com/api/v1')
    .trim()
    .replace(/\/+$/, '');

  return { apiKey, secretKey, baseUrl };
}

export function getSmsGatewayCredentials(): { apiKey: string; baseUrl: string; senderId: string } {
  const env = readCurrentEnv();
  const db = getDb();
  const def = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get() as any;

  const apiKey = String(env.SMS_API_KEY || def?.api_key || '').trim();
  const baseUrl = String(env.SMS_GATEWAY_URL || def?.base_url || 'https://api.shakherhat.com')
    .trim()
    .replace(/\/+$/, '');
  const senderId = String(def?.sender_id || 'SHAKHERHAT').trim();

  return { apiKey, baseUrl, senderId };
}
