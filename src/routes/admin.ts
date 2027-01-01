import { Router } from 'express';
import { z } from 'zod';
import { queryAll, queryOne, execute, newId } from '../db.js';
import { requireAdminAuth } from '../middleware/auth.js';
import {
  sendAdvisoryConfirmationEmail,
  getConfiguredEmailMode,
} from '../mailer.js';

export const adminRouter = Router();
adminRouter.use(requireAdminAuth);

interface ObligationRow {
  id: string;
  name: string;
  category: string;
  sub_detail: string;
  amount: number;
  paid_current_month: number;
  funded_by: string;
  sort_order: number;
  active: number;
}

interface ReceivableRow {
  id: string;
  client_name: string;
  concept: string;
  allocated_to: string;
  amount: number;
  status: string;
  due_note: string;
  collected_at: string | null;
  created_at: string;
}

interface DebtRow {
  id: string;
  creditor_name: string;
  notes: string;
  original_amount: number;
  paid_amount: number;
  status: string;
  created_at: string;
}

interface TransactionRow {
  id: string;
  scope: string;
  type: string;
  revenue_kind: string;
  category: string;
  description: string;
  amount: number;
  occurred_at: string;
  created_at: string;
}

interface SalesTargetRow {
  id: string;
  year_month: string;
  revenue_goal: number;
  domain_reserve_goal: number;
  opticas_target_closes: number;
  edu_ra_target_closes: number;
  advisories_target_closes: number;
  demo_to_close_rate: number;
  contact_to_demo_rate: number;
  notes: string;
}

interface DealRow {
  id: string;
  client_name: string;
  organization: string;
  vertical: string;
  product_slug: string;
  title: string;
  stage: string;
  expected_value: number;
  probability: number;
  whatsapp: string;
  email: string;
  source: string;
  next_action: string;
  next_followup_at: string;
  notes: string;
  updated_at: string;
  created_at: string;
}

interface AdvisoryRow {
  id: string;
  registration_code: string;
  applicant_name: string;
  email: string;
  whatsapp: string;
  academic_level: string;
  institution: string;
  topic: string;
  preferred_schedule: string;
  details: string;
  status: string;
  quoted_price: number;
  email_sent: number;
  email_provider: string;
  email_preview_url: string;
  email_html: string;
  admin_notes: string;
  created_at: string;
}

adminRouter.get('/dashboard', async (_req, res) => {
  try {
    const [
      obligations,
      receivables,
      debts,
      transactions,
      products,
      salesTarget,
      deals,
      advisories,
      projects,
      tasks,
    ] = await Promise.all([
      queryAll<ObligationRow>(
        'SELECT * FROM monthly_obligations WHERE active = 1 ORDER BY sort_order ASC, name ASC'
      ),
      queryAll<ReceivableRow>('SELECT * FROM receivables ORDER BY status DESC, created_at DESC'),
      queryAll<DebtRow>('SELECT * FROM flexible_debts ORDER BY created_at ASC'),
      queryAll<TransactionRow>(
        'SELECT * FROM transactions ORDER BY occurred_at DESC, created_at DESC LIMIT 60'
      ),
      queryAll('SELECT * FROM products ORDER BY created_at ASC'),
      queryOne<SalesTargetRow>('SELECT * FROM sales_targets WHERE year_month = $1', ['2027-01']),
      queryAll<DealRow>('SELECT * FROM deals ORDER BY updated_at DESC'),
      queryAll<AdvisoryRow>('SELECT * FROM academic_advisories ORDER BY created_at DESC'),
      queryAll('SELECT * FROM projects ORDER BY created_at ASC'),
      queryAll(
        "SELECT * FROM daily_tasks ORDER BY CASE WHEN status = 'PENDIENTE' THEN 0 ELSE 1 END, CASE WHEN kind = 'COMERCIAL' THEN 0 ELSE 1 END, due_date ASC"
      ),
    ]);

    const totalFixedMonthly = obligations.reduce((acc, o) => acc + Number(o.amount), 0);
    const paidFixedMonthly = obligations
      .filter((o) => Number(o.paid_current_month) === 1)
      .reduce((acc, o) => acc + Number(o.amount), 0);
    const pendingFixedMonthly = Math.max(0, totalFixedMonthly - paidFixedMonthly);

    const pendingReceivablesTotal = receivables
      .filter((r) => r.status === 'PENDIENTE')
      .reduce((acc, r) => acc + Number(r.amount), 0);
    const collectedReceivablesTotal = receivables
      .filter((r) => r.status === 'COBRADO')
      .reduce((acc, r) => acc + Number(r.amount), 0);

    const remainingFlexibleDebt = debts.reduce(
      (acc, d) => acc + Math.max(0, Number(d.original_amount) - Number(d.paid_amount)),
      0
    );

    const monthIncome = transactions
      .filter((t) => t.type === 'INCOME' && t.occurred_at.startsWith('2027-01'))
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const monthExpenses = transactions
      .filter((t) => t.type === 'EXPENSE' && t.occurred_at.startsWith('2027-01'))
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const mrrIncome = transactions
      .filter((t) => t.type === 'INCOME' && t.revenue_kind === 'MRR')
      .reduce((acc, t) => acc + Number(t.amount), 0);

    const openDeals = deals.filter(
      (d) => d.stage !== 'GANADO' && d.stage !== 'PERDIDO'
    );
    const pipelineTotal = openDeals.reduce((acc, d) => acc + Number(d.expected_value), 0);
    const weightedPipelineTotal = openDeals.reduce(
      (acc, d) => acc + Math.round((Number(d.expected_value) * Number(d.probability)) / 100),
      0
    );

    const today = new Date().toISOString().slice(0, 10);
    const overdueFollowups = openDeals.filter(
      (d) => d.next_followup_at && d.next_followup_at <= today
    ).length;

    // Ingeniería inversa comercial
    const target = salesTarget || {
      id: '',
      year_month: '2027-01',
      revenue_goal: 2800000,
      domain_reserve_goal: 80000,
      opticas_target_closes: 2,
      edu_ra_target_closes: 1,
      advisories_target_closes: 4,
      demo_to_close_rate: 25,
      contact_to_demo_rate: 30,
      notes: '',
    };

    const demoRate = Math.max(5, Number(target.demo_to_close_rate)) / 100;
    const contactRate = Math.max(5, Number(target.contact_to_demo_rate)) / 100;
    const totalAppClosesNeeded =
      Number(target.opticas_target_closes) + Number(target.edu_ra_target_closes);
    const demosNeededMonth = Math.ceil(totalAppClosesNeeded / demoRate);
    const contactsNeededMonth = Math.ceil(demosNeededMonth / contactRate);
    // Campaña intensiva desde mediados de enero (~2.5 semanas hábiles = ~13 días hábiles)
    const weeklyDemosQuota = Math.max(1, Math.ceil(demosNeededMonth / 2.5));
    const dailyProspectsQuota = Math.max(1, Math.ceil(contactsNeededMonth / 13));

    res.json({
      emailMode: getConfiguredEmailMode(),
      summary: {
        totalFixedMonthly,
        paidFixedMonthly,
        pendingFixedMonthly,
        pendingReceivablesTotal,
        collectedReceivablesTotal,
        remainingFlexibleDebt,
        monthIncome,
        monthExpenses,
        mrrIncome,
        netGapAfterReceivables: Math.max(
          0,
          pendingFixedMonthly - pendingReceivablesTotal
        ),
        projectedSurplusWithPipeline:
          monthIncome + pendingReceivablesTotal + pipelineTotal - totalFixedMonthly,
        pipelineTotal,
        weightedPipelineTotal,
        overdueFollowups,
      },
      salesRoute: {
        target,
        computed: {
          totalAppClosesNeeded,
          demosNeededMonth,
          contactsNeededMonth,
          weeklyDemosQuota,
          dailyProspectsQuota,
        },
      },
      obligations,
      receivables,
      debts,
      transactions,
      products,
      deals,
      advisories,
      projects,
      tasks,
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    res.status(500).json({ error: 'Error cargando tablero administrativo' });
  }
});

// ---------------- OBLIGATIONS ----------------
const obligationCreateSchema = z.object({
  name: z.string().trim().min(2),
  category: z.string().trim().min(2),
  sub_detail: z.string().trim().optional().default(''),
  amount: z.number().int().positive(),
  funded_by: z.string().trim().optional().default(''),
});

adminRouter.post('/obligations', async (req, res) => {
  const parsed = obligationCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos para responsabilidad mensual' });
    return;
  }
  const d = parsed.data;
  const id = newId();
  await execute(
    `INSERT INTO monthly_obligations
     (id, name, category, sub_detail, amount, paid_current_month, funded_by, sort_order, active)
     VALUES ($1, $2, $3, $4, $5, 0, $6, 99, 1)`,
    [id, d.name, d.category, d.sub_detail, d.amount, d.funded_by]
  );
  res.status(201).json({ ok: true, id });
});

adminRouter.patch('/obligations/:id', async (req, res) => {
  const { id } = req.params;
  const existing = await queryOne<ObligationRow>(
    'SELECT * FROM monthly_obligations WHERE id = $1',
    [id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Registro no encontrado' });
    return;
  }

  const nextPaid =
    typeof req.body.paid_current_month === 'number'
      ? req.body.paid_current_month
      : typeof req.body.paid_current_month === 'boolean'
      ? req.body.paid_current_month
        ? 1
        : 0
      : existing.paid_current_month;
  const nextAmount =
    typeof req.body.amount === 'number' ? req.body.amount : existing.amount;
  const nextName =
    typeof req.body.name === 'string' ? req.body.name.trim() : existing.name;
  const nextFunded =
    typeof req.body.funded_by === 'string'
      ? req.body.funded_by.trim()
      : existing.funded_by;

  await execute(
    `UPDATE monthly_obligations
     SET name = $1, amount = $2, paid_current_month = $3, funded_by = $4
     WHERE id = $5`,
    [nextName, nextAmount, nextPaid, nextFunded, id]
  );

  // Si pasa de no pagado a pagado, registrar automáticamente el egreso personal
  if (Number(existing.paid_current_month) === 0 && Number(nextPaid) === 1) {
    const now = new Date().toISOString();
    await execute(
      `INSERT INTO transactions
       (id, scope, type, revenue_kind, category, description, amount, occurred_at, created_at)
       VALUES ($1, 'PERSONAL', 'EXPENSE', 'NONE', $2, $3, $4, $5, $6)`,
      [
        newId(),
        existing.category,
        `Pago mensual: ${nextName}`,
        nextAmount,
        now.slice(0, 10),
        now,
      ]
    );
  }

  res.json({ ok: true });
});

adminRouter.delete('/obligations/:id', async (req, res) => {
  await execute('DELETE FROM monthly_obligations WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---------------- RECEIVABLES (SALDOS POR COBRAR) ----------------
const receivableCreateSchema = z.object({
  client_name: z.string().trim().min(2),
  concept: z.string().trim().min(2),
  allocated_to: z.string().trim().optional().default('Caja General'),
  amount: z.number().int().positive(),
  due_note: z.string().trim().optional().default(''),
});

adminRouter.post('/receivables', async (req, res) => {
  const parsed = receivableCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos para saldo por cobrar' });
    return;
  }
  const d = parsed.data;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO receivables
     (id, client_name, concept, allocated_to, amount, status, due_note, created_at)
     VALUES ($1, $2, $3, $4, $5, 'PENDIENTE', $6, $7)`,
    [newId(), d.client_name, d.concept, d.allocated_to, d.amount, d.due_note, now]
  );
  res.status(201).json({ ok: true });
});

adminRouter.post('/receivables/:id/collect', async (req, res) => {
  const rec = await queryOne<ReceivableRow>(
    'SELECT * FROM receivables WHERE id = $1',
    [req.params.id]
  );
  if (!rec) {
    res.status(404).json({ error: 'Saldo no encontrado' });
    return;
  }
  if (rec.status === 'COBRADO') {
    res.json({ ok: true, alreadyCollected: true });
    return;
  }

  const now = new Date().toISOString();
  await execute(
    `UPDATE receivables SET status = 'COBRADO', collected_at = $1 WHERE id = $2`,
    [now, rec.id]
  );
  await execute(
    `INSERT INTO transactions
     (id, scope, type, revenue_kind, category, description, amount, occurred_at, created_at)
     VALUES ($1, 'BUSINESS', 'INCOME', 'CUSTOM_MILESTONE', 'Cobro de Cartera', $2, $3, $4, $5)`,
    [
      newId(),
      `Cobro saldo ${rec.client_name}: ${rec.concept} (${rec.allocated_to})`,
      rec.amount,
      now.slice(0, 10),
      now,
    ]
  );
  res.json({ ok: true });
});

adminRouter.delete('/receivables/:id', async (req, res) => {
  await execute('DELETE FROM receivables WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---------------- FLEXIBLE DEBTS (CUENTAS PENDIENTES SIN FECHA LÍMITE) ----------------
const debtCreateSchema = z.object({
  creditor_name: z.string().trim().min(2),
  notes: z.string().trim().optional().default('Sin fecha límite obligatoria'),
  original_amount: z.number().int().positive(),
});

adminRouter.post('/debts', async (req, res) => {
  const parsed = debtCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos para cuenta pendiente' });
    return;
  }
  const d = parsed.data;
  await execute(
    `INSERT INTO flexible_debts
     (id, creditor_name, notes, original_amount, paid_amount, status, created_at)
     VALUES ($1, $2, $3, $4, 0, 'FLEXIBLE', $5)`,
    [newId(), d.creditor_name, d.notes, d.original_amount, new Date().toISOString()]
  );
  res.status(201).json({ ok: true });
});

adminRouter.post('/debts/:id/pay', async (req, res) => {
  const amount = Number(req.body.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'Ingresa un monto de abono válido' });
    return;
  }
  const debt = await queryOne<DebtRow>(
    'SELECT * FROM flexible_debts WHERE id = $1',
    [req.params.id]
  );
  if (!debt) {
    res.status(404).json({ error: 'Cuenta pendiente no encontrada' });
    return;
  }

  const nextPaid = Math.min(
    Number(debt.original_amount),
    Number(debt.paid_amount) + Math.round(amount)
  );
  const nextStatus =
    nextPaid >= Number(debt.original_amount) ? 'SALDADA' : 'FLEXIBLE';
  const now = new Date().toISOString();

  await execute(
    'UPDATE flexible_debts SET paid_amount = $1, status = $2 WHERE id = $3',
    [nextPaid, nextStatus, debt.id]
  );
  await execute(
    `INSERT INTO transactions
     (id, scope, type, revenue_kind, category, description, amount, occurred_at, created_at)
     VALUES ($1, 'PERSONAL', 'EXPENSE', 'NONE', 'Abono Cuenta Pendiente', $2, $3, $4, $5)`,
    [
      newId(),
      `Abono voluntario a ${debt.creditor_name}`,
      Math.round(amount),
      now.slice(0, 10),
      now,
    ]
  );
  res.json({ ok: true });
});

adminRouter.delete('/debts/:id', async (req, res) => {
  await execute('DELETE FROM flexible_debts WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---------------- TRANSACTIONS ----------------
const txCreateSchema = z.object({
  scope: z.enum(['PERSONAL', 'BUSINESS']),
  type: z.enum(['INCOME', 'EXPENSE']),
  revenue_kind: z
    .enum(['NONE', 'MRR', 'SETUP', 'CUSTOM_MILESTONE', 'ADVISORY'])
    .optional()
    .default('NONE'),
  category: z.string().trim().min(2),
  description: z.string().trim().min(2),
  amount: z.number().int().positive(),
  occurred_at: z.string().trim().min(8),
});

adminRouter.post('/transactions', async (req, res) => {
  const parsed = txCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Verifica los datos del movimiento financiero' });
    return;
  }
  const d = parsed.data;
  await execute(
    `INSERT INTO transactions
     (id, scope, type, revenue_kind, category, description, amount, occurred_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      newId(),
      d.scope,
      d.type,
      d.revenue_kind,
      d.category,
      d.description,
      d.amount,
      d.occurred_at,
      new Date().toISOString(),
    ]
  );
  res.status(201).json({ ok: true });
});

adminRouter.delete('/transactions/:id', async (req, res) => {
  await execute('DELETE FROM transactions WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---------------- SALES ROUTE & PRODUCTS ----------------
const salesTargetSchema = z.object({
  revenue_goal: z.number().int().positive(),
  domain_reserve_goal: z.number().int().nonnegative(),
  opticas_target_closes: z.number().int().nonnegative(),
  edu_ra_target_closes: z.number().int().nonnegative(),
  advisories_target_closes: z.number().int().nonnegative(),
  demo_to_close_rate: z.number().int().min(5).max(100),
  contact_to_demo_rate: z.number().int().min(5).max(100),
  notes: z.string().optional().default(''),
});

adminRouter.put('/sales-target', async (req, res) => {
  const parsed = salesTargetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Parámetros de meta comercial inválidos' });
    return;
  }
  const d = parsed.data;
  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM sales_targets WHERE year_month = $1',
    ['2027-01']
  );

  if (existing) {
    await execute(
      `UPDATE sales_targets
       SET revenue_goal = $1, domain_reserve_goal = $2, opticas_target_closes = $3,
           edu_ra_target_closes = $4, advisories_target_closes = $5,
           demo_to_close_rate = $6, contact_to_demo_rate = $7, notes = $8
       WHERE year_month = '2027-01'`,
      [
        d.revenue_goal,
        d.domain_reserve_goal,
        d.opticas_target_closes,
        d.edu_ra_target_closes,
        d.advisories_target_closes,
        d.demo_to_close_rate,
        d.contact_to_demo_rate,
        d.notes,
      ]
    );
  } else {
    await execute(
      `INSERT INTO sales_targets
       (id, year_month, revenue_goal, domain_reserve_goal, opticas_target_closes, edu_ra_target_closes, advisories_target_closes, demo_to_close_rate, contact_to_demo_rate, notes)
       VALUES ($1, '2027-01', $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        newId(),
        d.revenue_goal,
        d.domain_reserve_goal,
        d.opticas_target_closes,
        d.edu_ra_target_closes,
        d.advisories_target_closes,
        d.demo_to_close_rate,
        d.contact_to_demo_rate,
        d.notes,
      ]
    );
  }
  res.json({ ok: true });
});

adminRouter.patch('/products/:id', async (req, res) => {
  const prod = await queryOne<Record<string, unknown>>(
    'SELECT * FROM products WHERE id = $1',
    [req.params.id]
  );
  if (!prod) {
    res.status(404).json({ error: 'Producto no encontrado' });
    return;
  }

  const setupPrice =
    typeof req.body.setup_price === 'number'
      ? req.body.setup_price
      : Number(prod.setup_price);
  const recurringPrice =
    typeof req.body.recurring_price === 'number'
      ? req.body.recurring_price
      : Number(prod.recurring_price);
  const pitchScript =
    typeof req.body.pitch_script === 'string'
      ? req.body.pitch_script
      : String(prod.pitch_script);
  const demoUrl =
    typeof req.body.demo_url === 'string'
      ? req.body.demo_url
      : String(prod.demo_url);

  await execute(
    'UPDATE products SET setup_price = $1, recurring_price = $2, pitch_script = $3, demo_url = $4 WHERE id = $5',
    [setupPrice, recurringPrice, pitchScript, demoUrl, req.params.id]
  );
  res.json({ ok: true });
});

// ---------------- CRM DEALS ----------------
const dealCreateSchema = z.object({
  client_name: z.string().trim().min(2),
  organization: z.string().trim().optional().default(''),
  vertical: z.enum(['RESTAURANTE', 'OPTICA', 'EDUCACION', 'MEDIDA', 'ASESORIA']),
  product_slug: z.string().optional().default(''),
  title: z.string().trim().min(2),
  stage: z.string().trim().min(2),
  expected_value: z.number().int().nonnegative(),
  probability: z.number().int().min(0).max(100).optional().default(50),
  whatsapp: z.string().optional().default(''),
  email: z.string().optional().default(''),
  next_action: z.string().optional().default(''),
  next_followup_at: z.string().optional().default(''),
  notes: z.string().optional().default(''),
});

adminRouter.post('/deals', async (req, res) => {
  const parsed = dealCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de oportunidad comercial inválidos' });
    return;
  }
  const d = parsed.data;
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO deals
     (id, client_name, organization, vertical, product_slug, title, stage, expected_value, probability, whatsapp, email, source, next_action, next_followup_at, notes, updated_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PROSPECCION_ACTIVA', $12, $13, $14, $15, $16)`,
    [
      newId(),
      d.client_name,
      d.organization || d.client_name,
      d.vertical,
      d.product_slug,
      d.title,
      d.stage,
      d.expected_value,
      d.probability,
      d.whatsapp,
      d.email,
      d.next_action,
      d.next_followup_at,
      d.notes,
      now,
      now,
    ]
  );
  res.status(201).json({ ok: true });
});

adminRouter.patch('/deals/:id', async (req, res) => {
  const existing = await queryOne<DealRow>(
    'SELECT * FROM deals WHERE id = $1',
    [req.params.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Oportunidad no encontrada' });
    return;
  }

  const nextStage =
    typeof req.body.stage === 'string' ? req.body.stage : existing.stage;
  const nextValue =
    typeof req.body.expected_value === 'number'
      ? req.body.expected_value
      : existing.expected_value;
  const nextProb =
    typeof req.body.probability === 'number'
      ? req.body.probability
      : nextStage === 'GANADO'
      ? 100
      : nextStage === 'PERDIDO'
      ? 0
      : existing.probability;
  const nextAction =
    typeof req.body.next_action === 'string'
      ? req.body.next_action
      : existing.next_action;
  const nextFollowup =
    typeof req.body.next_followup_at === 'string'
      ? req.body.next_followup_at
      : existing.next_followup_at;
  const nextNotes =
    typeof req.body.notes === 'string' ? req.body.notes : existing.notes;
  const now = new Date().toISOString();

  await execute(
    `UPDATE deals
     SET stage = $1, expected_value = $2, probability = $3,
         next_action = $4, next_followup_at = $5, notes = $6, updated_at = $7
     WHERE id = $8`,
    [
      nextStage,
      nextValue,
      nextProb,
      nextAction,
      nextFollowup,
      nextNotes,
      now,
      existing.id,
    ]
  );

  // Si pasa a GANADO por primera vez, registrar ingreso en Caja Deploy automáticamente
  if (existing.stage !== 'GANADO' && nextStage === 'GANADO' && nextValue > 0) {
    const revKind =
      existing.vertical === 'OPTICA' ||
      existing.vertical === 'EDUCACION' ||
      existing.vertical === 'RESTAURANTE'
        ? 'MRR'
        : existing.vertical === 'ASESORIA'
        ? 'ADVISORY'
        : 'CUSTOM_MILESTONE';
    await execute(
      `INSERT INTO transactions
       (id, scope, type, revenue_kind, category, description, amount, occurred_at, created_at)
       VALUES ($1, 'BUSINESS', 'INCOME', $2, 'Cierre Comercial', $3, $4, $5, $6)`,
      [
        newId(),
        revKind,
        `Cierre ganado: ${existing.title} (${existing.organization})`,
        nextValue,
        now.slice(0, 10),
        now,
      ]
    );
  }

  res.json({ ok: true });
});

adminRouter.delete('/deals/:id', async (req, res) => {
  await execute('DELETE FROM deals WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---------------- ACADEMIC ADVISORIES ----------------
adminRouter.patch('/advisories/:id', async (req, res) => {
  const adv = await queryOne<AdvisoryRow>(
    'SELECT * FROM academic_advisories WHERE id = $1',
    [req.params.id]
  );
  if (!adv) {
    res.status(404).json({ error: 'Registro de asesoría no encontrado' });
    return;
  }

  const nextStatus =
    typeof req.body.status === 'string' ? req.body.status : adv.status;
  const nextPrice =
    typeof req.body.quoted_price === 'number'
      ? req.body.quoted_price
      : adv.quoted_price;
  const nextNotes =
    typeof req.body.admin_notes === 'string'
      ? req.body.admin_notes
      : adv.admin_notes;

  await execute(
    'UPDATE academic_advisories SET status = $1, quoted_price = $2, admin_notes = $3 WHERE id = $4',
    [nextStatus, nextPrice, nextNotes, adv.id]
  );

  // Si pasa a COMPLETADO, registrar el ingreso de la asesoría
  if (adv.status !== 'COMPLETADO' && nextStatus === 'COMPLETADO' && nextPrice > 0) {
    const now = new Date().toISOString();
    await execute(
      `INSERT INTO transactions
       (id, scope, type, revenue_kind, category, description, amount, occurred_at, created_at)
       VALUES ($1, 'BUSINESS', 'INCOME', 'ADVISORY', 'Asesorías Académicas', $2, $3, $4, $5)`,
      [
        newId(),
        `Asesoría [${adv.registration_code}]: ${adv.applicant_name} — ${adv.topic}`,
        nextPrice,
        now.slice(0, 10),
        now,
      ]
    );
  }

  res.json({ ok: true });
});

adminRouter.post('/advisories/:id/resend-email', async (req, res) => {
  const adv = await queryOne<AdvisoryRow>(
    'SELECT * FROM academic_advisories WHERE id = $1',
    [req.params.id]
  );
  if (!adv) {
    res.status(404).json({ error: 'Registro de asesoría no encontrado' });
    return;
  }

  const mailResult = await sendAdvisoryConfirmationEmail({
    registrationCode: adv.registration_code,
    applicantName: adv.applicant_name,
    email: adv.email,
    whatsapp: adv.whatsapp,
    academicLevel: adv.academic_level,
    institution: adv.institution,
    topic: adv.topic,
    preferredSchedule: adv.preferred_schedule,
    details: adv.details,
  });

  await execute(
    `UPDATE academic_advisories
     SET email_sent = $1, email_provider = $2, email_preview_url = $3, email_html = $4
     WHERE id = $5`,
    [
      mailResult.sent ? 1 : 0,
      mailResult.provider,
      mailResult.previewUrl,
      mailResult.html,
      adv.id,
    ]
  );

  res.json({
    ok: true,
    emailSent: mailResult.sent,
    emailProvider: mailResult.provider,
    emailPreviewUrl: mailResult.previewUrl,
  });
});

adminRouter.delete('/advisories/:id', async (req, res) => {
  await execute('DELETE FROM academic_advisories WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---------------- PROJECTS ----------------
const projectCreateSchema = z.object({
  name: z.string().trim().min(2),
  client_name: z.string().trim().min(2),
  modality: z.enum(['PRODUCTO_LISTO', 'A_MEDIDA', 'INFRAESTRUCTURA']),
  status: z.string().trim().min(2),
  budget: z.number().int().nonnegative().optional().default(0),
  repo_or_url: z.string().optional().default(''),
  next_milestone: z.string().optional().default(''),
  target_date: z.string().optional().default(''),
  notes: z.string().optional().default(''),
});

adminRouter.post('/projects', async (req, res) => {
  const parsed = projectCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de proyecto inválidos' });
    return;
  }
  const d = parsed.data;
  await execute(
    `INSERT INTO projects
     (id, name, client_name, modality, status, budget, collected_amount, logged_hours, repo_or_url, next_milestone, target_date, notes, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7, $8, $9, $10, $11)`,
    [
      newId(),
      d.name,
      d.client_name,
      d.modality,
      d.status,
      d.budget,
      d.repo_or_url,
      d.next_milestone,
      d.target_date,
      d.notes,
      new Date().toISOString(),
    ]
  );
  res.status(201).json({ ok: true });
});

adminRouter.patch('/projects/:id', async (req, res) => {
  const existing = await queryOne<Record<string, unknown>>(
    'SELECT * FROM projects WHERE id = $1',
    [req.params.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Proyecto no encontrado' });
    return;
  }

  const nextStatus =
    typeof req.body.status === 'string' ? req.body.status : String(existing.status);
  const nextMilestone =
    typeof req.body.next_milestone === 'string'
      ? req.body.next_milestone
      : String(existing.next_milestone);
  const nextHours =
    typeof req.body.logged_hours === 'number'
      ? req.body.logged_hours
      : Number(existing.logged_hours);
  const nextCollected =
    typeof req.body.collected_amount === 'number'
      ? req.body.collected_amount
      : Number(existing.collected_amount);

  await execute(
    `UPDATE projects
     SET status = $1, next_milestone = $2, logged_hours = $3, collected_amount = $4
     WHERE id = $5`,
    [nextStatus, nextMilestone, nextHours, nextCollected, req.params.id]
  );
  res.json({ ok: true });
});

adminRouter.delete('/projects/:id', async (req, res) => {
  await execute('DELETE FROM projects WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ---------------- DAILY TASKS ("MI DÍA") ----------------
const taskCreateSchema = z.object({
  title: z.string().trim().min(2),
  kind: z.enum(['COMERCIAL', 'TECNICA']),
  priority: z.enum(['ALTA', 'MEDIA', 'BAJA']).optional().default('ALTA'),
  due_date: z.string().optional().default(''),
  linked_entity: z.string().optional().default(''),
});

adminRouter.post('/tasks', async (req, res) => {
  const parsed = taskCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Ingresa una tarea válida' });
    return;
  }
  const d = parsed.data;
  await execute(
    `INSERT INTO daily_tasks
     (id, title, kind, priority, status, due_date, linked_entity, created_at)
     VALUES ($1, $2, $3, $4, 'PENDIENTE', $5, $6, $7)`,
    [
      newId(),
      d.title,
      d.kind,
      d.priority,
      d.due_date || new Date().toISOString().slice(0, 10),
      d.linked_entity,
      new Date().toISOString(),
    ]
  );
  res.status(201).json({ ok: true });
});

adminRouter.patch('/tasks/:id', async (req, res) => {
  const existing = await queryOne<Record<string, unknown>>(
    'SELECT * FROM daily_tasks WHERE id = $1',
    [req.params.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Tarea no encontrada' });
    return;
  }
  const nextStatus =
    typeof req.body.status === 'string'
      ? req.body.status
      : existing.status === 'COMPLETADA'
      ? 'PENDIENTE'
      : 'COMPLETADA';

  await execute('UPDATE daily_tasks SET status = $1 WHERE id = $2', [
    nextStatus,
    req.params.id,
  ]);
  res.json({ ok: true });
});

adminRouter.delete('/tasks/:id', async (req, res) => {
  await execute('DELETE FROM daily_tasks WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});
