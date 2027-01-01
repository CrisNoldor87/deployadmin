import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { CONFIG } from '../config.js';

export interface AuthPayload {
  userId: string;
  email: string;
  name: string;
}

export interface AuthenticatedRequest extends Request {
  adminUser?: AuthPayload;
}

export function signAdminToken(payload: AuthPayload): string {
  return jwt.sign(payload, CONFIG.jwtSecret, { expiresIn: '7d' });
}

export function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No autorizado: token requerido' });
    return;
  }

  const token = header.slice(7).trim();
  try {
    const decoded = jwt.verify(token, CONFIG.jwtSecret) as AuthPayload;
    req.adminUser = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Sesión expirada o inválida' });
  }
}
