import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { spawn, type ChildProcess } from 'child_process'
import http from 'http'

let pyProcess: ChildProcess | null = null

function startPythonServer() {
  if (pyProcess && !pyProcess.killed) return
  // Check if port 8000 is already active
  const check = http.get('http://127.0.0.1:8000/status', () => {
    // Already running!
  })
  check.on('error', () => {
    // Windows ships "python"/"py"; macOS & Linux usually only have "python3".
    const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python']
    const tryNext = (i: number) => {
      if (i >= candidates.length) {
        console.warn('[cine] Python not found — online spelling suggestions/translation proxy disabled (the app still works).')
        return
      }
      try {
        const p = spawn(candidates[i], ['server.py'], { stdio: 'inherit' })
        // spawn reports a missing binary asynchronously; without this handler Vite would crash
        p.on('error', () => {
          pyProcess = null
          tryNext(i + 1)
        })
        p.on('exit', () => {
          if (pyProcess === p) pyProcess = null
        })
        pyProcess = p
      } catch {
        tryNext(i + 1)
      }
    }
    tryNext(0)
  })
}

function autoXlitServerPlugin(): Plugin {
  return {
    name: 'auto-xlit-server',
    apply: 'serve',
    configureServer(server) {
      // Auto-start when Vite dev server starts
      startPythonServer()

      // Endpoint so clicking in Settings or UI triggers server startup & connects
      server.middlewares.use((req, res, next) => {
        if (req.url === '/api/start-xlit-server') {
          startPythonServer()
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ ok: true, status: 'running', port: 8000 }))
          return
        }
        if (req.url === '/api/xlit-status') {
          const probe = http.get('http://127.0.0.1:8000/status', (r) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ ok: r.statusCode === 200, online: true }))
          })
          probe.on('error', () => {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ ok: false, online: false }))
          })
          return
        }
        next()
      })

      // Clean up child process when Vite exits
      server.httpServer?.on('close', () => {
        if (pyProcess) {
          try { pyProcess.kill() } catch {}
          pyProcess = null
        }
      })
      process.on('exit', () => {
        if (pyProcess) {
          try { pyProcess.kill() } catch {}
          pyProcess = null
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const isTest = Boolean(process.env.VITEST || mode === 'test')
  return {
    plugins: isTest ? [react()] : [react(), autoXlitServerPlugin()],
    // relative base so the build works from any folder or static host
    base: './',
    test: { include: ['src/**/*.test.ts'] },
  }
})
