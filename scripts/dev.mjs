// Разработка приложения: Vite-сервер + Electron, который грузит страницу с него.
// Запуск: npm run dev:app
import { spawn, execSync } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'vite';

execSync('npx tsc -p tsconfig.electron.json', { stdio: 'inherit' });
const server = await createServer();
await server.listen();
const url = server.resolvedUrls?.local[0]?.replace(/\/$/, '') ?? 'http://localhost:5199';

const child = spawn(String(electron), ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
});
child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
