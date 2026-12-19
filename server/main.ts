import { createApp } from './app.js';
import { clerkTokenVerifier } from './auth.js';
import { requireEnv } from './config.js';
import { connect } from './db/client.js';
import { realGateways } from './gateways.js';

/** The app wired to the real database and Clerk logins. */
export const app = createApp(
  connect(requireEnv('DATABASE_URL')),
  clerkTokenVerifier(requireEnv('CLERK_SECRET_KEY')),
  realGateways({
    khaltiSecretKey: process.env.KHALTI_SECRET_KEY,
    esewaSecretKey: process.env.ESEWA_SECRET_KEY,
  }),
);
