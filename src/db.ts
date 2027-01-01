import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { CONFIG } from './config.js';

const isPostgres = Boolean(CONFIG.databaseUrl);

let pgPool: pg.Pool | null = null;
let sqliteDb: DatabaseSync | null = null;

function getSqliteInstance(): DatabaseSync {
  if (sqliteDb) return sqliteDb;
  const baseDir = process.env.VERCEL
    ? '/tmp'
    : path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
  const dbPath = path.join(baseDir, 'deployadmin.sqlite');
  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  return sqliteDb;
}

function getPgPool(): pg.Pool {
  if (pgPool) return pgPool;
  pgPool = new pg.Pool({
    connectionString: CONFIG.databaseUrl,
    ssl: CONFIG.databaseUrl.includes('localhost')
      ? false
      : { rejectUnauthorized: false },
  });
  return pgPool;
}

function toSqliteSql(sql: string): string {
  return sql.replace(/\$\d+/g, '?');
}

export function newId(): string {
  return crypto.randomUUID();
}

export function getDbEngine(): 'postgresql' | 'sqlite' {
  return isPostgres ? 'postgresql' : 'sqlite';
}

export async function queryAll<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  if (isPostgres) {
    const res = await getPgPool().query(sql, params);
    return res.rows as T[];
  }
  const stmt = getSqliteInstance().prepare(toSqliteSql(sql));
  return stmt.all(...(params as (string | number | null)[])) as T[];
}

export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await queryAll<T>(sql, params);
  return rows[0] ?? null;
}

export async function execute(
  sql: string,
  params: unknown[] = []
): Promise<void> {
  if (isPostgres) {
    await getPgPool().query(sql, params);
    return;
  }
  const stmt = getSqliteInstance().prepare(toSqliteSql(sql));
  stmt.run(...(params as (string | number | null)[]));
}

let initialized = false;

export async function ensureDbInitialized(): Promise<void> {
  if (initialized) return;

  const schemaStatements = [
    `CREATE TABLE IF NOT EXISTS admin_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS monthly_obligations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      sub_detail TEXT NOT NULL,
      amount INTEGER NOT NULL,
      paid_current_month INTEGER NOT NULL DEFAULT 0,
      funded_by TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS receivables (
      id TEXT PRIMARY KEY,
      client_name TEXT NOT NULL,
      concept TEXT NOT NULL,
      allocated_to TEXT NOT NULL,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDIENTE',
      due_note TEXT NOT NULL DEFAULT '',
      collected_at TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS flexible_debts (
      id TEXT PRIMARY KEY,
      creditor_name TEXT NOT NULL,
      notes TEXT NOT NULL,
      original_amount INTEGER NOT NULL,
      paid_amount INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDIENTE',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      type TEXT NOT NULL,
      revenue_kind TEXT NOT NULL DEFAULT 'NONE',
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount INTEGER NOT NULL,
      occurred_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      vertical TEXT NOT NULL,
      tagline TEXT NOT NULL,
      description TEXT NOT NULL,
      setup_price INTEGER NOT NULL DEFAULT 0,
      recurring_price INTEGER NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
      demo_url TEXT NOT NULL DEFAULT '',
      launch_window TEXT NOT NULL DEFAULT '',
      pitch_script TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS sales_targets (
      id TEXT PRIMARY KEY,
      year_month TEXT UNIQUE NOT NULL,
      revenue_goal INTEGER NOT NULL,
      domain_reserve_goal INTEGER NOT NULL,
      opticas_target_closes INTEGER NOT NULL,
      edu_ra_target_closes INTEGER NOT NULL,
      advisories_target_closes INTEGER NOT NULL,
      demo_to_close_rate INTEGER NOT NULL,
      contact_to_demo_rate INTEGER NOT NULL,
      notes TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS deals (
      id TEXT PRIMARY KEY,
      client_name TEXT NOT NULL,
      organization TEXT NOT NULL,
      vertical TEXT NOT NULL,
      product_slug TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      stage TEXT NOT NULL,
      expected_value INTEGER NOT NULL DEFAULT 0,
      probability INTEGER NOT NULL DEFAULT 50,
      whatsapp TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'DIRECTO',
      next_action TEXT NOT NULL DEFAULT '',
      next_followup_at TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS academic_advisories (
      id TEXT PRIMARY KEY,
      registration_code TEXT UNIQUE NOT NULL,
      applicant_name TEXT NOT NULL,
      email TEXT NOT NULL,
      whatsapp TEXT NOT NULL,
      academic_level TEXT NOT NULL,
      institution TEXT NOT NULL DEFAULT '',
      topic TEXT NOT NULL,
      preferred_schedule TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'REGISTRADO',
      quoted_price INTEGER NOT NULL DEFAULT 0,
      email_sent INTEGER NOT NULL DEFAULT 0,
      email_provider TEXT NOT NULL DEFAULT '',
      email_preview_url TEXT NOT NULL DEFAULT '',
      email_html TEXT NOT NULL DEFAULT '',
      admin_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      client_name TEXT NOT NULL,
      modality TEXT NOT NULL,
      status TEXT NOT NULL,
      budget INTEGER NOT NULL DEFAULT 0,
      collected_amount INTEGER NOT NULL DEFAULT 0,
      logged_hours REAL NOT NULL DEFAULT 0,
      repo_or_url TEXT NOT NULL DEFAULT '',
      next_milestone TEXT NOT NULL DEFAULT '',
      target_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS daily_tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'ALTA',
      status TEXT NOT NULL DEFAULT 'PENDIENTE',
      due_date TEXT NOT NULL DEFAULT '',
      linked_entity TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
  ];

  for (const stmt of schemaStatements) {
    await execute(stmt);
  }

  await seedInitialData();
  initialized = true;
}

async function seedInitialData(): Promise<void> {
  const now = new Date().toISOString();

  // 1. Admin User
  const existingAdmin = await queryOne<{ id: string }>(
    'SELECT id FROM admin_users WHERE email = $1',
    [CONFIG.adminEmail]
  );
  if (!existingAdmin) {
    const hash = await bcrypt.hash(CONFIG.adminPassword, 10);
    await execute(
      'INSERT INTO admin_users (id, email, password_hash, name, created_at) VALUES ($1, $2, $3, $4, $5)',
      [newId(), CONFIG.adminEmail, hash, 'Cris Aguirre · Deploy', now]
    );
  }

  // 2. Responsabilidades financieras fijas al mes (Enero 2027)
  const obCount = await queryOne<{ total: number }>(
    'SELECT COUNT(*) as total FROM monthly_obligations'
  );
  if (!obCount || Number(obCount.total) === 0) {
    const obligations = [
      {
        name: 'Arriendo',
        category: 'Vivienda',
        sub_detail: 'Cubierto este mes con saldos de Luz Very (200k) y Grupo Prisma Visión (350k)',
        amount: 400000,
        funded_by: 'Luz Very (200k) + Grupo Prisma Visión (200k de 350k)',
        sort_order: 1,
      },
      {
        name: 'Plan celular',
        category: 'Servicios (~100k)',
        sub_detail: 'Voz y datos móviles para atención comercial y WhatsApp Deploy',
        amount: 23000,
        funded_by: 'Excedente saldo Grupo Prisma Visión',
        sort_order: 2,
      },
      {
        name: 'Energía',
        category: 'Servicios (~100k)',
        sub_detail: 'Servicio eléctrico mensual',
        amount: 25000,
        funded_by: 'Excedente saldo Grupo Prisma Visión',
        sort_order: 3,
      },
      {
        name: 'Aseo',
        category: 'Servicios (~100k)',
        sub_detail: 'Servicio público de aseo',
        amount: 15000,
        funded_by: 'Excedente saldo Grupo Prisma Visión',
        sort_order: 4,
      },
      {
        name: 'Internet',
        category: 'Servicios (~100k)',
        sub_detail: 'Conectividad fija para desarrollo y demos',
        amount: 20000,
        funded_by: 'Excedente saldo Grupo Prisma Visión',
        sort_order: 5,
      },
      {
        name: 'Google',
        category: 'Servicios (~100k)',
        sub_detail: 'Suscripción Google / herramientas productividad e IA',
        amount: 20000,
        funded_by: 'Excedente saldo Grupo Prisma Visión',
        sort_order: 6,
      },
      {
        name: 'Tiqueteras mercado',
        category: 'Alimentación',
        sub_detail: 'Alimentación mensual personal',
        amount: 400000,
        funded_by: 'Flujo comercial de enero / Spazio Vitale',
        sort_order: 7,
      },
      {
        name: 'Hierbas aromáticas',
        category: 'Personal',
        sub_detail: 'Responsabilidad mensual personal fija',
        amount: 70000,
        funded_by: 'Flujo comercial de enero',
        sort_order: 8,
      },
    ];

    for (const item of obligations) {
      await execute(
        `INSERT INTO monthly_obligations
         (id, name, category, sub_detail, amount, paid_current_month, funded_by, sort_order, active)
         VALUES ($1, $2, $3, $4, $5, 0, $6, $7, 1)`,
        [
          newId(),
          item.name,
          item.category,
          item.sub_detail,
          item.amount,
          item.funded_by,
          item.sort_order,
        ]
      );
    }
  }

  // 3. Saldos por cobrar inmediatos (Enero 2027)
  const recCount = await queryOne<{ total: number }>(
    'SELECT COUNT(*) as total FROM receivables'
  );
  if (!recCount || Number(recCount.total) === 0) {
    await execute(
      `INSERT INTO receivables
       (id, client_name, concept, allocated_to, amount, status, due_note, created_at)
       VALUES ($1, $2, $3, $4, $5, 'PENDIENTE', $6, $7)`,
      [
        newId(),
        'Luz Very',
        'Saldo pendiente cliente principal',
        'Arriendo Enero (cubre 200k de 400k)',
        200000,
        'Cobro prioritario inicio de enero para pago de arriendo',
        now,
      ]
    );
    await execute(
      `INSERT INTO receivables
       (id, client_name, concept, allocated_to, amount, status, due_note, created_at)
       VALUES ($1, $2, $3, $4, $5, 'PENDIENTE', $6, $7)`,
      [
        newId(),
        'Grupo Prisma Visión',
        'Saldo pendiente Sistema de Compatibilidad Óptica GPV',
        'Arriendo Enero (200k restantes) + 150k libres para servicios',
        350000,
        'Completa arriendo de enero y cubre servicios públicos',
        now,
      ]
    );
  }

  // 4. Cuentas pendientes por pagar flexibles (sin fecha límite ni obligatoriedad inmediata)
  const debtCount = await queryOne<{ total: number }>(
    'SELECT COUNT(*) as total FROM flexible_debts'
  );
  if (!debtCount || Number(debtCount.total) === 0) {
    await execute(
      `INSERT INTO flexible_debts
       (id, creditor_name, notes, original_amount, paid_amount, status, created_at)
       VALUES ($1, $2, $3, $4, 0, 'FLEXIBLE', $5)`,
      [
        newId(),
        'Leo',
        'Sin fecha límite ni obligatoriedad inmediata — abonar con excedentes de ventas',
        300000,
        now,
      ]
    );
    await execute(
      `INSERT INTO flexible_debts
       (id, creditor_name, notes, original_amount, paid_amount, status, created_at)
       VALUES ($1, $2, $3, $4, 0, 'FLEXIBLE', $5)`,
      [
        newId(),
        'Libardo',
        'Sin fecha límite ni obligatoriedad inmediata — abonar con excedentes de ventas',
        175000,
        now,
      ]
    );
  }

  // 5. Catálogo Comercial 1er Semestre 2027 (Restaurantes, GPV, FRACTAL + Asesorías)
  const flagshipCatalog = [
    {
      slug: 'restaurantes-erp',
      name: 'Restaurantes · Sistema Integral ERP & POS',
      vertical: 'RESTAURANTE',
      tagline: 'ERP y POS gastronómico en tiempo real: mesas, comandas, KDS cocina/barra, escandallo y finanzas P&L.',
      description:
        'Más de 20 módulos sincronizados con WebSockets: mapa de salones, POS táctil, pantallas KDS, domicilios, inventario por áreas con costeo de recetas, caja por turnos, eventos BEO y SG-SST.',
      setup_price: 600000,
      recurring_price: 190000,
      billing_cycle: 'MONTHLY',
      demo_url: 'https://lasoupealoignon.vercel.app/',
      launch_window: '1er Semestre 2027',
      pitch_script:
        'Controla salón, cocina KDS, domicilios, inventario con costeo de recetas y arqueo de caja en tiempo real desde cualquier pantalla.',
    },
    {
      slug: 'opticas-gpv',
      name: 'GPV · Escáner Facial IA & Probador 3D para Ópticas',
      vertical: 'OPTICA',
      tagline: 'Biometría facial de 478 puntos, motor experto ML (RF+SVM) y probador virtual 3D PBR sin almacenar fotos.',
      description:
        'Escaneo morfométrico en navegador (IPD, simetría, proporciones), recomendación inteligente montura-lente-rostro, probador 3D GLB en vivo o foto HD con cumplimiento Ley 1581 e informe PDF.',
      setup_price: 500000,
      recurring_price: 180000,
      billing_cycle: 'MONTHLY',
      demo_url: 'https://grupoprismavision.vercel.app/',
      launch_window: '1er Semestre 2027',
      pitch_script:
        'Tus clientes escanean su rostro en 10 segundos, reciben recomendación fisonómica por IA y se prueban tus monturas en 3D real.',
    },
    {
      slug: 'fractal-educacion',
      name: 'Fractal · Ecosistema Educativo 2D + 3D + AR (K–11)',
      vertical: 'EDUCACION',
      tagline: '547 DBAs oficiales (1° a 11°), Laboratorios 3D PBR, Realidad Aumentada sobre 6 figuras físicas e IA LAARS.',
      description:
        'Cobertura curricular completa Primaria y Bachillerato con Guía Dual (2D estudiante + docente), 547 modelos 3D PBR, 2,515 micro-laboratorios AR (MindAR + OpenCV), asistente 3D por voz LAARS y analítica docente.',
      setup_price: 700000,
      recurring_price: 2200000,
      billing_cycle: 'ANNUAL',
      demo_url: 'https://fractal-edulabs.vercel.app/',
      launch_window: '1er Semestre 2027',
      pitch_script:
        'Todo el currículo oficial de 1° a 11° (547 DBAs) vivo en 3D y Realidad Aumentada sobre figuras imprimibles, con asistente IA por voz y panel docente.',
    },
    {
      slug: 'asesorias-academicas',
      name: 'Asesoría Educativa Personalizada',
      vertical: 'ASESORIA',
      tagline: 'Mentoría práctica 1 a 1 en vivo para impulsar carreras educativas o proyectos comerciales.',
      description:
        'Acompañamiento técnico y estratégico personalizado para estudiantes (tesis, programación, arquitectura) y trabajadores/emprendedores (MVPs comerciales, automatización e IA).',
      setup_price: 70000,
      recurring_price: 240000,
      billing_cycle: 'PACK_4_SESIONES',
      demo_url: '#asesorias',
      launch_window: 'Activo 2027',
      pitch_script:
        'Sesiones prácticas 1 a 1 trabajando directo sobre tu código o proyecto para destrabar entregas, sustentar o salir a vender.',
    },
  ];

  await execute("DELETE FROM products WHERE slug IN ('edu-ra', 'opticas-3d')");
  await execute(
    "UPDATE products SET slug = 'restaurantes-erp', name = 'Restaurantes · Sistema Integral ERP & POS' WHERE slug = 'sopa-restaurantes'"
  );

  for (const p of flagshipCatalog) {
    const existsProd = await queryOne<{ id: string }>(
      'SELECT id FROM products WHERE slug = $1',
      [p.slug]
    );
    if (!existsProd) {
      await execute(
        `INSERT INTO products
         (id, slug, name, vertical, tagline, description, setup_price, recurring_price, billing_cycle, demo_url, launch_window, pitch_script, active, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 1, $13)`,
        [
          newId(),
          p.slug,
          p.name,
          p.vertical,
          p.tagline,
          p.description,
          p.setup_price,
          p.recurring_price,
          p.billing_cycle,
          p.demo_url,
          p.launch_window,
          p.pitch_script,
          now,
        ]
      );
    }
  }

  // 6. Meta Comercial e Ingeniería Inversa Enero 2027
  const targetExists = await queryOne<{ id: string }>(
    'SELECT id FROM sales_targets WHERE year_month = $1',
    ['2027-01']
  );
  if (!targetExists) {
    await execute(
      `INSERT INTO sales_targets
       (id, year_month, revenue_goal, domain_reserve_goal, opticas_target_closes, edu_ra_target_closes, advisories_target_closes, demo_to_close_rate, contact_to_demo_rate, notes)
       VALUES ($1, '2027-01', 2800000, 80000, 2, 1, 4, 25, 30, $2)`,
      [
        newId(),
        'Enero 2027: Asegurar cobro de saldos (550k) + cierre Spazio Vitale (800k), reservar ~80k a fin de mes para dominio propio (SEO en standby hasta entonces) e iniciar ofensiva comercial el 15 de enero en Ópticas y Educación RA.',
      ]
    );
  }

  // 7. Pipeline Comercial (Promesa de Compra Spazio Vitale 800k)
  const dealCount = await queryOne<{ total: number }>(
    'SELECT COUNT(*) as total FROM deals'
  );
  if (!dealCount || Number(dealCount.total) === 0) {
    const followupDate = '2027-01-05';
    await execute(
      `INSERT INTO deals
       (id, client_name, organization, vertical, product_slug, title, stage, expected_value, probability, whatsapp, email, source, next_action, next_followup_at, notes, updated_at, created_at)
       VALUES ($1, $2, $3, 'MEDIDA', '', $4, 'PROMESA_COMPRA', 800000, 85, '', '', 'CLIENTE_ACTUAL', $5, $6, $7, $8, $9)`,
      [
        newId(),
        'Spazio Vitale',
        'Spazio Vitale Pasto',
        'Módulo adicional para el Sistema de Cotizaciones',
        'Confirmar requerimiento puntual del nuevo módulo, acordar anticipo y fecha de entrega',
        followupDate,
        'Promesa de compra confirmada por 800k COP sobre el SaaS interno de cotizaciones ya desplegado.',
        now,
        now,
      ]
    );
  }

  // 8. Proyectos y Hoja de Ruta Operativa
  const projCount = await queryOne<{ total: number }>(
    'SELECT COUNT(*) as total FROM projects'
  );
  if (!projCount || Number(projCount.total) === 0) {
    const seedProjects = [
      {
        name: 'Módulo Adicional — Sistema de Cotizaciones',
        client_name: 'Spazio Vitale',
        modality: 'A_MEDIDA',
        status: 'PROMESA_COMPRA',
        budget: 800000,
        collected_amount: 0,
        repo_or_url: 'https://cotizadorspaziovitale.vercel.app/',
        next_milestone: 'Aprobación final y cobro de anticipo para desarrollo del módulo',
        target_date: '2027-01-20',
        notes: 'Ampliación sobre plataforma existente.',
      },
      {
        name: 'Empaquetado Comercial: App Educativa RA',
        client_name: 'Deploy (Producto Propio)',
        modality: 'PRODUCTO_LISTO',
        status: 'PREPARACION_VENTA',
        budget: 0,
        collected_amount: 0,
        repo_or_url: 'https://rainclass.vercel.app/',
        next_milestone: 'Dejar lista demo comercial + planes para colegios antes del 15 de enero',
        target_date: '2027-01-15',
        notes: 'Apalancar referentes GIRA, RainClass y Laboratorio 360.',
      },
      {
        name: 'Empaquetado Comercial: Servicio 3D para Ópticas',
        client_name: 'Deploy (Producto Propio)',
        modality: 'PRODUCTO_LISTO',
        status: 'PREPARACION_VENTA',
        budget: 0,
        collected_amount: 0,
        repo_or_url: 'https://grupoprismavision.vercel.app/',
        next_milestone: 'Preparar video demo 45s y listado inicial de ópticas para el 15 de enero',
        target_date: '2027-01-15',
        notes: 'Basado en Glassescanner 3D (Grupo Prisma Visión).',
      },
      {
        name: 'Compra de Dominio Propio + Activación SEO Deploy',
        client_name: 'Deploy Marca Propia',
        modality: 'INFRAESTRUCTURA',
        status: 'STANDBY_FIN_ENERO',
        budget: 80000,
        collected_amount: 0,
        repo_or_url: 'https://deploydevs.vercel.app/',
        next_milestone: 'Adquirir dominio propio con excedente de finales de enero y activar SEO técnico',
        target_date: '2027-01-30',
        notes: 'Trabajos de SEO quedan oficialmente en standby hasta conectar el dominio propio.',
      },
    ];

    for (const pr of seedProjects) {
      await execute(
        `INSERT INTO projects
         (id, name, client_name, modality, status, budget, collected_amount, logged_hours, repo_or_url, next_milestone, target_date, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11, $12)`,
        [
          newId(),
          pr.name,
          pr.client_name,
          pr.modality,
          pr.status,
          pr.budget,
          pr.collected_amount,
          pr.repo_or_url,
          pr.next_milestone,
          pr.target_date,
          pr.notes,
          now,
        ]
      );
    }
  }

  // 9. Tareas Iniciales en "Mi Día"
  const taskCount = await queryOne<{ total: number }>(
    'SELECT COUNT(*) as total FROM daily_tasks'
  );
  if (!taskCount || Number(taskCount.total) === 0) {
    const seedTasks = [
      {
        title: 'Cobrar saldos pendientes de Luz Very (200k) y Grupo Prisma Visión (350k) para pagar Arriendo',
        kind: 'COMERCIAL',
        priority: 'ALTA',
        due_date: '2027-01-05',
        linked_entity: 'Cuentas por Cobrar',
      },
      {
        title: 'Contactar a Spazio Vitale para concretar inicio del módulo adicional del cotizador (800k)',
        kind: 'COMERCIAL',
        priority: 'ALTA',
        due_date: '2027-01-06',
        linked_entity: 'Spazio Vitale',
      },
      {
        title: 'Construir lista de 30 ópticas y 20 colegios objetivo para arranque comercial del 15 de enero',
        kind: 'COMERCIAL',
        priority: 'ALTA',
        due_date: '2027-01-14',
        linked_entity: 'Ruta Comercial Enero',
      },
      {
        title: 'Grabar video demo corto (45 seg) del probador 3D de ópticas y laboratorio RA en celular',
        kind: 'TECNICA',
        priority: 'MEDIA',
        due_date: '2027-01-13',
        linked_entity: 'Productos Listos',
      },
      {
        title: 'Separar presupuesto (~80k) a finales de enero para comprar dominio propio (SEO en standby)',
        kind: 'TECNICA',
        priority: 'MEDIA',
        due_date: '2027-01-29',
        linked_entity: 'Deploy Infraestructura',
      },
    ];

    for (const t of seedTasks) {
      await execute(
        `INSERT INTO daily_tasks
         (id, title, kind, priority, status, due_date, linked_entity, created_at)
         VALUES ($1, $2, $3, $4, 'PENDIENTE', $5, $6, $7)`,
        [newId(), t.title, t.kind, t.priority, t.due_date, t.linked_entity, now]
      );
    }
  }
}
