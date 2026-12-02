import fs from 'node:fs';

export default function globalTeardown() {
  const home = process.env.VIBE_RECALL_TEST_HOME;
  if (home) fs.rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
