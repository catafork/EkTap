import { createClient } from '@supabase/supabase-js';
import { sql } from 'drizzle-orm';
import { requireEnv } from '../config.js';
import { connect } from './client.js';
import { insertDemoData } from './demoData.js';

const db = connect(requireEnv('DATABASE_URL'));
const supabase = createClient(requireEnv('VITE_SUPABASE_URL'), requireEnv('SUPABASE_SECRET_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Create a confirmed login, or reset its password to the one in .env. */
async function demoUser(email: string, passwordEnv: string): Promise<string> {
  const password = requireEnv(passwordEnv);
  const [existing] = await db.execute<{ id: string }>(
    sql`select id from auth.users where email = ${email}`,
  );
  const { data, error } =
    existing === undefined
      ? await supabase.auth.admin.createUser({ email, password, email_confirm: true })
      : await supabase.auth.admin.updateUserById(existing.id, { password });
  if (error) throw new Error(`${email}: ${error.message}`);
  console.log(`Demo login ready: ${email}`);
  return data.user.id;
}

try {
  await insertDemoData(db, {
    tempoOwner: await demoUser('tempo.owner@ektap.test', 'DEMO_TEMPO_OWNER_PASSWORD'),
    koshiOwner: await demoUser('koshi.owner@ektap.test', 'DEMO_KOSHI_OWNER_PASSWORD'),
    passenger: await demoUser('passenger@ektap.test', 'DEMO_PASSENGER_PASSWORD'),
    admin: await demoUser('admin@ektap.test', 'DEMO_ADMIN_PASSWORD'),
  });
  console.log('Demo data seeded.');
} finally {
  await db.$client.end();
}
