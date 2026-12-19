import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { expect, test as base } from '@playwright/test'

export const test = base.extend<{ backend: void }>({
  backend: [
    async ({ request }, use) => {
      const server = spawn('../server', { env: { ...process.env, PORT: '8080' }, stdio: 'inherit' })
      await once(server, 'spawn')
      try {
        await expect.poll(async () => (await request.get('/api/health')).status()).toBe(200)
        await use()
      } finally {
        if (server.kill()) await once(server, 'exit')
        expect(server.exitCode).toBe(0)
      }
    },
    { auto: true },
  ],
})
