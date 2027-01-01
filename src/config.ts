import 'dotenv/config';

export const CONFIG = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || 'deploy_os_default_secret_change_in_prod_2027',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,https://deploydevs.vercel.app')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  adminEmail: (process.env.ADMIN_EMAIL || 'crisaguirredev@gmail.com').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'Deploy2027!',
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_SECURE !== 'false',
    user: (process.env.SMTP_USER || 'crisaguirredev@gmail.com').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    from: process.env.MAIL_FROM || 'Deploy · Asesorías Académicas <crisaguirredev@gmail.com>',
  },
  resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
};
