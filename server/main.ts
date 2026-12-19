import { createApp } from './app.js';
import { supabaseTokenVerifier } from './auth.js';
import { requireEnv } from './config.js';
import { connect } from './db/client.js';
import { paymentProviders } from './payments.js';

/** The app wired to the real database and Supabase Auth. */
export const app = createApp(
  connect(requireEnv('DATABASE_URL')),
  supabaseTokenVerifier(
    requireEnv('VITE_SUPABASE_URL'),
    requireEnv('VITE_SUPABASE_PUBLISHABLE_KEY'),
  ),
  paymentProviders(process.env.DEMO_MODE),
);
