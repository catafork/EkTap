import { app } from './main.js';
import { API_PORT } from './config.js';

app.listen(API_PORT, () => {
  console.log(`API listening on http://localhost:${API_PORT}`);
});
