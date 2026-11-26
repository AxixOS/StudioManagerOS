/**
 * An invented copy of the old system's database (ADR 0062), for the tests and
 * the smoke suite: the old tables a move reads, with invented rows. Nobody in
 * it exists. The blog posts carry the old site's real addresses, because the
 * URL inventory check holds the new site to those, and invented words of the
 * length the check measured for each.
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';

export interface OldPost {
  slug: string;
  title: string;
  /** How many words the old page carried: the invented body is at least as long. */
  words: number;
}

const TEXT =
  'Ein ruhiger Nachmittag im Studio beginnt mit Zeit zum Ankommen und einem Glas Wasser. ' +
  'Wir sprechen über das Licht, die Kleidung und darüber, was euch wichtig ist. ' +
  'Danach fotografieren wir ohne Eile, mit Pausen für Kinder, Eltern und Großeltern. ';

/** Invented paragraphs and headings of at least `words` words, as the old editor stored them. */
function bodyOf(words: number): string {
  const sentences = TEXT.trim().split(/(?<=\.)\s+/);
  const parts: string[] = [];
  let count = 0;
  let section = 1;
  while (count < words + 20) {
    parts.push(`<h2>Abschnitt ${section}</h2>`);
    count += 2;
    for (const sentence of sentences) {
      parts.push(`<p>${sentence}</p>`);
      count += sentence.split(/\s+/).length;
    }
    section += 1;
  }
  return parts.join('\n');
}

/** An invented id: eight hex digits for the table, then the row's number. */
const id = (prefix: string, n: number): string =>
  `${prefix}-${String(n).padStart(4, '0')}-4000-8000-000000000000`;

/**
 * Where the old gallery photographs lie in an invented old store, and how large
 * each is: the suite puts drawn photographs there and the copy job reads them.
 */
export interface OldPhotos {
  /** Put before each file's key, e.g. `old-system/`. */
  prefix?: string;
  /** The size of each of the six photographs, in the order of the galleries. */
  bytes?: readonly number[];
}

/** The invented rows, by table. The counts a test expects are the lengths of these lists. */
export function oldSystemRows(
  posts: readonly OldPost[],
  photos: OldPhotos = {},
): Record<string, Record<string, unknown>[]> {
  const clients = Array.from({ length: 8 }, (_, n) => ({
    id: id('c1000000', n + 1),
    first_name: ['Anna', 'Ben', 'Clara', 'David', 'Eva', 'Felix', 'Greta', 'Hugo'][n],
    last_name: 'Beispiel',
    email: `kundin${String(n + 1)}@example.invalid`,
    phone: n % 2 === 0 ? `+43 1 000 00${String(n)}` : null,
    city: 'Wien',
    country: 'Österreich',
    company: n === 3 ? 'Beispiel GmbH' : null,
    vat_number: n === 3 ? 'ATU00000000' : null,
    notes: 'Erfundene Notiz',
    status: 'active',
    created_at: '2025-03-01T10:00:00Z',
  }));
  const leads = Array.from({ length: 5 }, (_, n) => ({
    id: id('d1000000', n + 1),
    name: `Anfrage ${String(n + 1)} Beispiel`,
    email: `anfrage${String(n + 1)}@example.invalid`,
    phone: null,
    message: 'Wir hätten gern ein Familienshooting im Frühling.',
    source: 'website',
    status: ['new', 'contacted', 'qualified', 'converted', 'lost'][n],
    created_at: `2025-0${String(n + 2)}-10T09:00:00Z`,
  }));
  const products = Array.from({ length: 3 }, (_, n) => ({
    id: id('e1000000', n + 1),
    name: ['Familiengutschein', 'Babygutschein', 'Wertgutschein 100'][n],
    description: 'Ein erfundener Gutschein.',
    price: ['199.00', '149.00', '100.00'][n],
    category: n === 2 ? 'value' : 'session',
    session_duration: n === 2 ? null : 60,
    validity_period: 36,
    is_active: true,
    display_order: n,
    slug: ['familie', 'baby', 'wert-100'][n],
    created_at: '2025-01-05T08:00:00Z',
  }));
  const coupons = [
    {
      id: id('f1000000', 1),
      code: 'FRUEHLING10',
      name: 'Frühling',
      discount_type: 'percentage',
      discount_value: '10',
      usage_count: 1,
      is_active: true,
      created_at: '2025-02-01T08:00:00Z',
    },
    {
      id: id('f1000000', 2),
      code: 'MINUS20',
      name: 'Minus 20',
      discount_type: 'fixed',
      discount_value: '20.00',
      usage_count: 0,
      is_active: false,
      created_at: '2025-02-01T08:00:00Z',
    },
  ];
  const sales = Array.from({ length: 4 }, (_, n) => ({
    id: id('a2000000', n + 1),
    product_id: products[n % 3]?.id,
    purchaser_name: `Käuferin ${String(n + 1)} Beispiel`,
    purchaser_email: `kauf${String(n + 1)}@example.invalid`,
    voucher_code: `ALT-CODE-000${String(n + 1)}`,
    original_amount: products[n % 3]?.price,
    discount_amount: '0.00',
    final_amount: products[n % 3]?.price,
    currency: 'EUR',
    payment_status: 'paid',
    is_redeemed: n < 2,
    redeemed_at: n < 2 ? '2025-06-01T10:00:00Z' : null,
    valid_until: '2028-01-01T00:00:00Z',
    created_at: `2025-0${String(n + 3)}-01T12:00:00Z`,
  }));
  const invoices = Array.from({ length: 4 }, (_, n) => ({
    id: id('b2000000', n + 1),
    invoice_number: `2025-00${String(n + 1)}`,
    client_id: clients[n]?.id,
    issue_date: `2025-0${String(n + 4)}-15`,
    due_date: `2025-0${String(n + 4)}-29`,
    subtotal: '250.00',
    tax_amount: '50.00',
    total: '300.00',
    currency: 'EUR',
    status: n === 3 ? 'draft' : n === 0 ? 'paid' : 'sent',
    show_company: n === 3,
    created_at: `2025-0${String(n + 4)}-15T09:00:00Z`,
  }));
  const items = invoices.flatMap((invoice, n) => [
    {
      id: id('b3000000', 2 * n + 1),
      invoice_id: invoice.id,
      description: 'Familienshooting',
      quantity: '1',
      unit_price: '200.00',
      tax_rate: '20',
      sort_order: 0,
    },
    {
      id: id('b3000000', 2 * n + 2),
      invoice_id: invoice.id,
      description: 'Zusätzliches Bild',
      quantity: '2',
      unit_price: '25.00',
      tax_rate: '20',
      sort_order: 1,
    },
  ]);
  const payments = [
    {
      id: id('b4000000', 1),
      invoice_id: invoices[0]?.id,
      amount: '300.00',
      payment_method: 'bank_transfer',
      payment_date: '2025-04-20',
    },
    {
      id: id('b4000000', 2),
      invoice_id: invoices[1]?.id,
      amount: '100.00',
      payment_method: 'cash',
      payment_date: '2025-05-20',
    },
  ];
  const appointments = Array.from({ length: 3 }, (_, n) => ({
    id: id('a3000000', n + 1),
    client_id: clients[n]?.id,
    title: 'Familienshooting',
    appointment_type: 'session',
    status: n === 2 ? 'cancelled' : 'scheduled',
    start_date_time: `2027-0${String(n + 3)}-10T09:00:00Z`,
    end_date_time: `2027-0${String(n + 3)}-10T10:00:00Z`,
    location: 'Studio',
    created_by: 'admin',
  }));
  const blog = posts.map((post, n) => ({
    id: id('a4000000', n + 1),
    title: post.title,
    slug: post.slug,
    content_html: bodyOf(post.words),
    excerpt: 'Ein erfundener Beitrag.',
    published: true,
    published_at: `2025-${String((n % 9) + 1).padStart(2, '0')}-0${String((n % 8) + 1)}T08:00:00Z`,
    status: 'published',
    meta_description: 'Ein erfundener Beitrag aus dem alten Blog.',
    seo_title: post.title,
    created_at: '2025-01-01T08:00:00Z',
  }));
  const galleries = Array.from({ length: 2 }, (_, n) => ({
    id: id('a5000000', n + 1),
    title: `Galerie ${String(n + 1)}`,
    slug: `galerie-${String(n + 1)}`,
    client_id: clients[n]?.id,
    download_enabled: true,
    status: 'active',
    created_at: '2025-05-01T08:00:00Z',
  }));
  const images = galleries.flatMap((gallery, g) =>
    Array.from({ length: 3 }, (_, n) => ({
      id: id('a6000000', g * 3 + n + 1),
      gallery_id: gallery.id,
      filename: `bild-${String(n + 1)}.jpg`,
      url: `${photos.prefix ?? ''}galleries/${gallery.id}/bild-${String(n + 1)}.jpg`,
      sort_order: n,
      content_type: 'image/jpeg',
      size_bytes: photos.bytes?.[g * 3 + n] ?? 48_000 + n,
      created_at: '2025-05-01T08:00:00Z',
    })),
  );
  return {
    crm_clients: clients,
    crm_leads: leads,
    voucher_products: products,
    discount_coupons: coupons,
    voucher_sales: sales,
    crm_invoices: invoices,
    crm_invoice_items: items,
    crm_invoice_payments: payments,
    studio_appointments: appointments,
    blog_posts: blog,
    galleries,
    gallery_images: images,
  };
}

/**
 * Makes the invented old database `database` next to the others, afresh, and
 * answers its address. `superuserUrl` is the local Postgres's superuser.
 */
export async function createOldSystem(
  superuserUrl: string,
  {
    database = 'old_system',
    posts,
    photos = {},
  }: { database?: string; posts: readonly OldPost[]; photos?: OldPhotos },
): Promise<string> {
  if (!/^[a-z_]+$/.test(database)) throw new Error('not a plain database name');
  const admin = new pg.Client({ connectionString: superuserUrl });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${database}"`);
  } finally {
    await admin.end();
  }
  const url = new URL(superuserUrl);
  url.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(readFileSync(new URL('./tables.sql', import.meta.url), 'utf8'));
    for (const [table, rows] of Object.entries(oldSystemRows(posts, photos))) {
      for (const row of rows) {
        const columns = Object.keys(row);
        await client.query(
          `insert into "${table}" (${columns.map((c) => `"${c}"`).join(', ')})
           values (${columns.map((_, n) => `$${String(n + 1)}`).join(', ')})`,
          columns.map((column) => row[column]),
        );
      }
    }
  } finally {
    await client.end();
  }
  return url.toString();
}
