import { runCardCommand } from './cardCommands.js';
import { requireEnv } from './config.js';
import { connect } from './db/client.js';
import { ApiProblem } from './errors.js';

const db = connect(requireEnv('DATABASE_URL'));
try {
  console.log(await runCardCommand(db, process.argv.slice(2)));
} catch (error) {
  if (!(error instanceof ApiProblem)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
