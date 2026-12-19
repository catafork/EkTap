import { createApp } from './app.js';
import { supabaseTokenVerifier } from './auth.js';
import { requireEnv } from './config.js';
import { connect } from './db/client.js';
import { paymentProviders } from './payments.js';
import { simulatedTransfer } from './payouts.js';

/** The app wired to the real database and Supabase Auth. */
export const app = createApp(
  connect(requireEnv('DATABASE_URL')),
  supabaseTokenVerifier(
    requireEnv('VITE_SUPABASE_URL'),
    requireEnv('VITE_SUPABASE_PUBLISHABLE_KEY'),
  ),
  {
    payments: paymentProviders(process.env.DEMO_MODE),
    sendTransfer: simulatedTransfer,
    cronSecret: process.env.CRON_SECRET,
  },
);
