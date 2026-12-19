import { app } from './app';
import { API_PORT } from './config';

app.listen(API_PORT, () => {
  console.log(`API listening on http://localhost:${API_PORT}`);
});
