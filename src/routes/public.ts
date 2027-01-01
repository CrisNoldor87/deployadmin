import { Router } from 'express';
import { z } from 'zod';
import { queryAll, queryOne, execute, newId } from '../db.js';
import { sendAdvisoryConfirmationEmail } from '../mailer.js';

export const publicRouter = Router();

publicRouter.get('/products', async (_req, res) => {
  try {
    const products = await queryAll(
      'SELECT slug, name, vertical, tagline, description, setup_price, recurring_price, billing_cycle, demo_url, launch_window FROM products WHERE active = 1 ORDER BY created_at ASC'
    );
    res.json({ products });
  } catch (err) {
    console.error('Error listing public products:', err);
    res.status(500).json({ error: 'Error cargando catálogo de productos' });
  }
});

const advisoryRegisterSchema = z.object({
  applicantName: z.string().trim().min(2, 'Ingresa tu nombre completo'),
  email: z.string().trim().email('Ingresa un correo electrónico válido'),
  whatsapp: z.string().trim().min(7, 'Ingresa un número de contacto / WhatsApp'),
  academicLevel: z.string().trim().min(2, 'Selecciona tu nivel o perfil académico'),
  institution: z.string().trim().optional().default(''),
  topic: z.string().trim().min(2, 'Selecciona el área o tema de asesoría'),
  preferredSchedule: z.string().trim().optional().default(''),
  details: z.string().trim().min(10, 'Cuéntanos brevemente en qué necesitas apoyo (mín. 10 caracteres)'),
});

publicRouter.post('/advisories/register', async (req, res) => {
  try {
    const parsed = advisoryRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || 'Datos de registro incompletos';
      res.status(400).json({ error: firstIssue });
      return;
    }

    const data = parsed.data;
    const countRow = await queryOne<{ total: number }>(
      'SELECT COUNT(*) as total FROM academic_advisories'
    );
    const seq = String((Number(countRow?.total || 0) + 1)).padStart(4, '0');
    const suffix = Math.random().toString(36).substring(2, 5).toUpperCase();
    const registrationCode = `ASE-2027-${seq}-${suffix}`;
    const now = new Date().toISOString();

    const mailResult = await sendAdvisoryConfirmationEmail({
      registrationCode,
      applicantName: data.applicantName,
      email: data.email,
      whatsapp: data.whatsapp,
      academicLevel: data.academicLevel,
      institution: data.institution,
      topic: data.topic,
      preferredSchedule: data.preferredSchedule,
      details: data.details,
    });

    await execute(
      `INSERT INTO academic_advisories
       (id, registration_code, applicant_name, email, whatsapp, academic_level, institution, topic, preferred_schedule, details, status, quoted_price, email_sent, email_provider, email_preview_url, email_html, admin_notes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'REGISTRADO', 70000, $11, $12, $13, $14, '', $15)`,
      [
        newId(),
        registrationCode,
        data.applicantName,
        data.email.toLowerCase(),
        data.whatsapp,
        data.academicLevel,
        data.institution,
        data.topic,
        data.preferredSchedule,
        data.details,
        mailResult.sent ? 1 : 0,
        mailResult.provider,
        mailResult.previewUrl,
        mailResult.html,
        now,
      ]
    );

    // Crear tarea comercial automática en "Mi Día" para no dejar enfriar al aspirante
    const today = now.slice(0, 10);
    await execute(
      `INSERT INTO daily_tasks
       (id, title, kind, priority, status, due_date, linked_entity, created_at)
       VALUES ($1, $2, 'COMERCIAL', 'ALTA', 'PENDIENTE', $3, $4, $5)`,
      [
        newId(),
        `Contactar aspirante de asesoría [${registrationCode}]: ${data.applicantName} (${data.topic})`,
        today,
        registrationCode,
        now,
      ]
    );

    res.status(201).json({
      ok: true,
      registrationCode,
      emailSent: mailResult.sent,
      emailProvider: mailResult.provider,
      emailPreviewUrl: mailResult.previewUrl,
      message:
        '¡Registro completado! Hemos enviado la confirmación con tu código de radicado a tu correo electrónico.',
    });
  } catch (err) {
    console.error('Advisory registration error:', err);
    res.status(500).json({ error: 'No pudimos procesar tu registro en este momento.' });
  }
});

const publicLeadSchema = z.object({
  name: z.string().trim().min(2),
  email: z.string().trim().email(),
  phone: z.string().trim().optional().default(''),
  organization: z.string().trim().optional().default(''),
  vertical: z.enum(['RESTAURANTE', 'OPTICA', 'EDUCACION', 'MEDIDA', 'ASESORIA']).optional().default('MEDIDA'),
  productSlug: z.string().trim().optional().default(''),
  service: z.string().trim().optional().default('Consulta Web'),
  message: z.string().trim().min(5),
  source: z.string().trim().optional().default('WEB_DEPLOY'),
});

publicRouter.post('/leads', async (req, res) => {
  try {
    const parsed = publicLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Por favor verifica los campos del formulario' });
      return;
    }

    const d = parsed.data;
    const now = new Date().toISOString();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const defaultExpected =
      d.vertical === 'EDUCACION'
        ? 1800000
        : d.vertical === 'RESTAURANTE'
        ? 1200000
        : d.vertical === 'OPTICA'
        ? 850000
        : 1200000;

    await execute(
      `INSERT INTO deals
       (id, client_name, organization, vertical, product_slug, title, stage, expected_value, probability, whatsapp, email, source, next_action, next_followup_at, notes, updated_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'NUEVO_LEAD', $7, 35, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        newId(),
        d.name,
        d.organization || d.name,
        d.vertical,
        d.productSlug,
        `${d.service} — ${d.organization || d.name}`,
        defaultExpected,
        d.phone,
        d.email.toLowerCase(),
        d.source,
        'Responder en menos de 24h y agendar demo en vivo',
        tomorrow,
        d.message,
        now,
        now,
      ]
    );

    await execute(
      `INSERT INTO daily_tasks
       (id, title, kind, priority, status, due_date, linked_entity, created_at)
       VALUES ($1, $2, 'COMERCIAL', 'ALTA', 'PENDIENTE', $3, $4, $5)`,
      [
        newId(),
        `Atender nuevo lead web: ${d.name} (${d.service})`,
        now.slice(0, 10),
        d.email,
        now,
      ]
    );

    res.status(201).json({ ok: true, message: 'Lead registrado en Deploy OS CRM' });
  } catch (err) {
    console.error('Public lead capture error:', err);
    res.status(500).json({ error: 'Error registrando solicitud' });
  }
});
