import { randomUUID } from 'node:crypto';
import { createClerkClient } from '@clerk/backend';
import { sql } from 'drizzle-orm';
import { requireEnv } from '../config.js';
import { connect } from './client.js';
import { DEMO_EMAILS, insertDemoData, type DemoUserIds } from './demoData.js';
import { profiles } from './schema.js';

const db = connect(requireEnv('DATABASE_URL'));
const clerk = createClerkClient({ secretKey: requireEnv('CLERK_SECRET_KEY') });

const PASSWORD_ENV: Record<keyof DemoUserIds, string> = {
  tempoOwner: 'DEMO_TEMPO_OWNER_PASSWORD',
  koshiOwner: 'DEMO_KOSHI_OWNER_PASSWORD',
  passenger: 'DEMO_PASSENGER_PASSWORD',
  admin: 'DEMO_ADMIN_PASSWORD',
};

/**
 * Make the Clerk login, or reset its password to the one in .env, and return the
 * id of its profile: the one with this email if there is one, so its data stays.
 */
async function demoUser(name: keyof DemoUserIds): Promise<string> {
  const email = DEMO_EMAILS[name];
  const password = requireEnv(PASSWORD_ENV[name]);
  const { data: found } = await clerk.users.getUserList({ emailAddress: [email] });
  if (found.length === 0) {
    await clerk.users.createUser({ emailAddress: [email], password, skipPasswordChecks: true });
  } else {
    await clerk.users.updateUser(found[0].id, { password, skipPasswordChecks: true });
  }
  const [profile] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(sql`lower(${profiles.email}) = lower(${email})`);
  console.log(`Demo login ready: ${email}`);
  return profile?.id ?? randomUUID();
}

try {
  await insertDemoData(db, {
    tempoOwner: await demoUser('tempoOwner'),
    koshiOwner: await demoUser('koshiOwner'),
    passenger: await demoUser('passenger'),
    admin: await demoUser('admin'),
  });
  console.log('Demo data seeded.');
} finally {
  await db.$client.end();
}
