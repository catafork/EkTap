import { app } from '../server/main.js';

// Vercel entry. vercel.json rewrites /api/* here and the original path is
// preserved, so the Express routes keep their /api prefix.
export default app;
