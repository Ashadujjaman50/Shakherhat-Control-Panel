import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { getDb } from '../sqlite.js';
import pool from '../db.js';

const router = express.Router();

async function getAvatarUrl(connection: any, avatarOriginalId: any) {
  if (!avatarOriginalId) return null;
  try {
    const [uploadRows]: any = await connection.query(
      'SELECT `file_name` FROM `uploads` WHERE `id` = ?',
      [avatarOriginalId]
    );
    if (uploadRows.length > 0 && uploadRows[0].file_name) {
      const fileName = uploadRows[0].file_name;
      if (fileName.startsWith('http://') || fileName.startsWith('https://')) {
        return fileName;
      }
      const cleanPath = fileName.startsWith('/') ? fileName.slice(1) : fileName;
      return `https://shakherhat.com/public/${cleanPath}`;
    }
  } catch (e) {
    console.error("Error fetching user avatar from uploads table:", e);
  }
  return null;
}

router.post('/login', async (req, res) => {
  const { email, password, rememberMe } = req.body;

  try {
    const connection = await pool.getConnection();
    try {
      const [userRows] = await connection.query<any[]>('SELECT * FROM users WHERE email = ?', [email]);

      if (userRows.length === 0) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const user = userRows[0];
      const isMatch = await bcrypt.compare(password, user.password);

      if (!isMatch) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      // STEP 3: Check user_type
      if (user.user_type !== 'admin') {
        return res.status(403).json({ error: 'Access denied. Only Admin users can access this Admin Panel.' });
      }

      // Additional checks for banned users
      if (user.banned === 1) {
        return res.status(403).json({ error: 'Access denied. Your account is banned.' });
      }

      const avatarUrl = await getAvatarUrl(connection, user.avatar_original);

      // STEP 6: Create session
      const token = crypto.randomBytes(32).toString('hex');
      const safeUser = {
        id: String(user.id),
        email: user.email,
        name: user.name || 'Shakherhat Admin',
        user_type: user.user_type,
        role_id: user.role_id,
        avatar: avatarUrl
      };

      const db = getDb();
      const now = new Date();
      const expirationDays = rememberMe ? 30 : 1;
      now.setDate(now.getDate() + expirationDays);
      const expiresAt = now.toISOString();

      db.prepare('INSERT INTO sessions (token, user_id, email, name, expires_at) VALUES (?, ?, ?, ?, ?)').run(token, safeUser.id, safeUser.email, safeUser.name, expiresAt);

      const cookieOptions: express.CookieOptions = {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/'
      };

      if (rememberMe) {
        cookieOptions.maxAge = 30 * 24 * 60 * 60 * 1000;
      }

      res.cookie('auth_token', token, cookieOptions);
      res.json({ user: safeUser, token });

    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/me', async (req, res) => {
  const token = req.cookies.auth_token;
  if (!token) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const db = getDb();
  const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token) as any;

  if (session && new Date(session.expires_at) > new Date()) {
    let name = session.name || 'Shakherhat Admin';
    let userType = session.user_type || 'admin';
    let avatarUrl: string | null = null;

    try {
      const connection = await pool.getConnection();
      try {
        const [userRows] = await connection.query<any[]>('SELECT * FROM users WHERE id = ?', [session.user_id]);
        if (userRows.length > 0) {
          const user = userRows[0];
          name = user.name || name;
          userType = user.user_type || userType;
          avatarUrl = await getAvatarUrl(connection, user.avatar_original);
        }
      } finally {
        connection.release();
      }
    } catch (e) {
      console.error("Error loading user info in /me:", e);
    }

    res.json({
      user: {
        id: session.user_id,
        email: session.email,
        name: name,
        user_type: userType,
        avatar: avatarUrl
      }
    });
  } else {
    if (session) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    }
    res.clearCookie('auth_token', { path: '/' });
    res.status(401).json({ error: 'Session expired' });
  }
});

router.post('/logout', (req, res) => {
  const token = req.cookies.auth_token;
  if (token) {
    const db = getDb();
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  res.clearCookie('auth_token', {
    httpOnly: true,
    secure: false,
    sameSite: 'lax',
    path: '/'
  });
  res.json({ success: true });
});

export default router;
