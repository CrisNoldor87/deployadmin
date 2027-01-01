import nodemailer from 'nodemailer';
import { CONFIG } from './config.js';

export interface AdvisoryConfirmationInput {
  registrationCode: string;
  applicantName: string;
  email: string;
  whatsapp: string;
  academicLevel: string;
  institution: string;
  topic: string;
  preferredSchedule: string;
  details: string;
}

export interface EmailSendResult {
  sent: boolean;
  provider: 'resend' | 'smtp' | 'ethereal_preview' | 'html_outbox';
  previewUrl: string;
  html: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildAdvisoryConfirmationHtml(data: AdvisoryConfirmationInput): string {
  const safeName = escapeHtml(data.applicantName);
  const safeCode = escapeHtml(data.registrationCode);
  const safeTopic = escapeHtml(data.topic);
  const safeLevel = escapeHtml(data.academicLevel);
  const safeInstitution = escapeHtml(data.institution || 'No especificada');
  const safeSchedule = escapeHtml(data.preferredSchedule || 'Por coordinar');
  const safeDetails = escapeHtml(data.details);

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Confirmación de Registro · Asesorías Académicas Deploy</title>
</head>
<body style="margin:0;padding:0;background-color:#0a0e1a;font-family:'Segoe UI',Inter,Arial,sans-serif;color:#f8fafc;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0a0e1a;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background-color:#111827;border:1px solid rgba(0,212,255,0.25);border-radius:18px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px;background:linear-gradient(135deg,#0a0e1a 0%,#162038 100%);border-bottom:1px solid rgba(0,212,255,0.2);">
              <span style="display:inline-block;padding:4px 12px;border-radius:20px;background:rgba(0,212,255,0.14);color:#00d4ff;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">
                Registro Confirmado
              </span>
              <h1 style="margin:14px 0 6px;font-size:22px;color:#ffffff;font-weight:800;">
                ¡Hola, ${safeName}! Recibimos tu inscripción
              </h1>
              <p style="margin:0;font-size:14px;color:#94a3b8;line-height:1.5;">
                Servicio de Asesorías Académicas y Tecnológicas Personalizadas — <strong style="color:#ffffff;">Deploy</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <div style="background:#0a0e1a;border:1px solid rgba(99,102,241,0.35);border-radius:12px;padding:16px 20px;margin-bottom:22px;">
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#94a3b8;">Código de Registro</div>
                <div style="font-size:20px;font-weight:800;color:#00d4ff;margin-top:4px;">${safeCode}</div>
              </div>

              <p style="font-size:14px;color:#cbd5e1;line-height:1.65;margin:0 0 18px;">
                Tu solicitud quedó registrada exitosamente. En breve revisaremos los detalles de tu proyecto o tema académico para contactarte y confirmar nuestra primera sesión personalizada.
              </p>

              <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin-bottom:22px;">
                <tr>
                  <td style="padding:8px 0;color:#94a3b8;border-bottom:1px solid rgba(255,255,255,0.07);width:38%;">Área / Tema:</td>
                  <td style="padding:8px 0;color:#ffffff;font-weight:600;border-bottom:1px solid rgba(255,255,255,0.07);">${safeTopic}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0;color:#94a3b8;border-bottom:1px solid rgba(255,255,255,0.07);">Nivel académico:</td>
                  <td style="padding:8px 0;color:#ffffff;border-bottom:1px solid rgba(255,255,255,0.07);">${safeLevel} (${safeInstitution})</td>
                </tr>
                <tr>
                  <td style="padding:8px 0;color:#94a3b8;border-bottom:1px solid rgba(255,255,255,0.07);">Horario preferido:</td>
                  <td style="padding:8px 0;color:#ffffff;border-bottom:1px solid rgba(255,255,255,0.07);">${safeSchedule}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0 4px;color:#94a3b8;vertical-align:top;">Resumen enviado:</td>
                  <td style="padding:10px 0 4px;color:#cbd5e1;line-height:1.5;">${safeDetails}</td>
                </tr>
              </table>

              <div style="text-align:center;margin:26px 0 10px;">
                <a href="https://wa.me/573137733408?text=${encodeURIComponent(
                  `Hola Deploy, acabo de registrarme en Asesorías Académicas con el código ${data.registrationCode} (${data.topic}).`
                )}" style="display:inline-block;padding:12px 26px;border-radius:30px;background:linear-gradient(135deg,#0284c7,#0ea5e9,#6366f1);color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;">
                  Agilizar atención por WhatsApp
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background:#0b101d;border-top:1px solid rgba(255,255,255,0.06);font-size:12px;color:#64748b;text-align:center;">
              Deploy · San Juan de Pasto, Colombia · crisaguirredev@gmail.com · +57 313 773 3408
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

let cachedEtherealAccount: nodemailer.TestAccount | null = null;

export function getConfiguredEmailMode(): 'resend' | 'smtp' | 'ethereal_preview' {
  if (CONFIG.resendApiKey) return 'resend';
  if (CONFIG.smtp.user && CONFIG.smtp.pass) return 'smtp';
  return 'ethereal_preview';
}

export async function sendAdvisoryConfirmationEmail(
  data: AdvisoryConfirmationInput
): Promise<EmailSendResult> {
  const html = buildAdvisoryConfirmationHtml(data);
  const subject = `Confirmación de registro [${data.registrationCode}] · Asesorías Académicas Deploy`;

  // 1. Resend API (ideal cuando conectes tu dominio propio a finales de enero)
  if (CONFIG.resendApiKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${CONFIG.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: CONFIG.smtp.from,
          to: [data.email],
          bcc: [CONFIG.adminEmail],
          subject,
          html,
        }),
      });
      if (resp.ok) {
        return { sent: true, provider: 'resend', previewUrl: '', html };
      }
      console.error('Resend API error:', await resp.text());
    } catch (err) {
      console.error('Resend fetch exception:', err);
    }
  }

  // 2. Real SMTP (Gmail App Password o servidor SMTP propio)
  if (CONFIG.smtp.user && CONFIG.smtp.pass) {
    try {
      const transporter = nodemailer.createTransport({
        host: CONFIG.smtp.host,
        port: CONFIG.smtp.port,
        secure: CONFIG.smtp.secure,
        auth: {
          user: CONFIG.smtp.user,
          pass: CONFIG.smtp.pass,
        },
      });

      await transporter.sendMail({
        from: CONFIG.smtp.from,
        to: data.email,
        bcc: CONFIG.adminEmail,
        replyTo: CONFIG.adminEmail,
        subject,
        html,
      });

      return { sent: true, provider: 'smtp', previewUrl: '', html };
    } catch (err) {
      console.error('SMTP delivery error:', err);
    }
  }

  // 3. Ethereal SMTP Test Sandbox (funciona sin credenciales durante pruebas locales y genera link de vista previa real)
  try {
    if (!cachedEtherealAccount) {
      cachedEtherealAccount = await nodemailer.createTestAccount();
    }
    const testTransporter = nodemailer.createTransport({
      host: cachedEtherealAccount.smtp.host,
      port: cachedEtherealAccount.smtp.port,
      secure: cachedEtherealAccount.smtp.secure,
      auth: {
        user: cachedEtherealAccount.user,
        pass: cachedEtherealAccount.pass,
      },
    });

    const info = await testTransporter.sendMail({
      from: CONFIG.smtp.from,
      to: data.email,
      subject,
      html,
    });

    const previewUrl = nodemailer.getTestMessageUrl(info) || '';
    return {
      sent: true,
      provider: 'ethereal_preview',
      previewUrl: typeof previewUrl === 'string' ? previewUrl : '',
      html,
    };
  } catch (err) {
    console.error('Ethereal fallback error:', err);
    return {
      sent: false,
      provider: 'html_outbox',
      previewUrl: '',
      html,
    };
  }
}
