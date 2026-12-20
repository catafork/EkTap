import { createApp } from './app.js';
import { supabaseTokenVerifier } from './auth.js';
import { requireEnv } from './config.js';
import { connect } from './db/client.js';
import { paymentProviders } from './payments.js';
import { simulatedTransfer } from './payouts.js';
import { supabasePhotoStore } from './photos.js';

const supabaseUrl = requireEnv('VITE_SUPABASE_URL');
const secretKey = process.env.SUPABASE_SECRET_KEY;

/** The app wired to the real database and Supabase Auth. */
export const app = createApp(
  connect(requireEnv('DATABASE_URL')),
  supabaseTokenVerifier(
    supabaseUrl,
    requireEnv('VITE_SUPABASE_PUBLISHABLE_KEY'),
  ),
  {
    payments: paymentProviders(process.env.DEMO_MODE, process.env.KHALTI_SECRET_KEY),
    sendTransfer: simulatedTransfer,
    photos: secretKey ? supabasePhotoStore(supabaseUrl, secretKey) : null,
    cronSecret: process.env.CRON_SECRET,
  },
);
