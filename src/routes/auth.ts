import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { queryOne, execute } from '../db.js';
import {
  signAdminToken,
  requireAdminAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

interface AdminUserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
}

authRouter.post('/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Credenciales inválidas' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await queryOne<AdminUserRow>(
      'SELECT id, email, password_hash, name FROM admin_users WHERE email = $1',
      [email]
    );

    if (!user) {
      res.status(401).json({ error: 'Correo o contraseña incorrectos' });
      return;
    }

    const valid = await bcrypt.compare(parsed.data.password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Correo o contraseña incorrectos' });
      return;
    }

    const token = signAdminToken({
      userId: user.id,
      email: user.email,
      name: user.name,
    });

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
      },
    });
  } catch (err) {
    console.error('Auth login error:', err);
    res.status(500).json({ error: 'Error interno al iniciar sesión' });
  }
});

authRouter.get('/me', requireAdminAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.adminUser });
});

const changePassSchema = z.object({
  currentPassword: z.string().min(4),
  newPassword: z.string().min(6),
});

authRouter.put('/password', requireAdminAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = changePassSchema.safeParse(req.body);
    if (!parsed.success || !req.adminUser) {
      res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres' });
      return;
    }

    const user = await queryOne<AdminUserRow>(
      'SELECT id, email, password_hash, name FROM admin_users WHERE id = $1',
      [req.adminUser.userId]
    );

    if (!user || !(await bcrypt.compare(parsed.data.currentPassword, user.password_hash))) {
      res.status(401).json({ error: 'La contraseña actual no coincide' });
      return;
    }

    const nextHash = await bcrypt.hash(parsed.data.newPassword, 10);
    await execute('UPDATE admin_users SET password_hash = $1 WHERE id = $2', [
      nextHash,
      user.id,
    ]);

    res.json({ ok: true, message: 'Contraseña actualizada correctamente' });
  } catch (err) {
    console.error('Password update error:', err);
    res.status(500).json({ error: 'No se pudo actualizar la contraseña' });
  }
});
