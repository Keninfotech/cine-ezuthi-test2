import react from '@vitejs/plugin-react'
import { appendFileSync, writeFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

/**
 * Dev only: a tablet opening the dev server over Wi-Fi posts debug events to /__devlog, which are
 * appended to ipad-debug.log so pen / recognition problems can be read on the laptop.
 */
function deviceLog(): Plugin {
  const file = 'ipad-debug.log'
  return {
    name: 'device-log',
    apply: 'serve',
    configureServer(server) {
      writeFileSync(file, `--- dev server started ${new Date().toISOString()}\n`)
      server.middlewares.use('/__devlog', (req, res) => {
        let body = ''
        req.on('data', (c) => (body += c))
        req.on('end', () => {
          try {
            for (const line of JSON.parse(body) as unknown[]) appendFileSync(file, JSON.stringify(line) + '\n')
          } catch {
            appendFileSync(file, body + '\n')
          }
          res.statusCode = 204
          res.end()
        })
      })
    },
  }
}

export default defineConfig(() => {
  return {
    plugins: [react(), deviceLog()],
    // relative base so the build works from any folder or static host
    base: './',
    test: { include: ['src/**/*.test.ts'] },
  } as any
})
