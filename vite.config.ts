import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(() => {
  return {
    plugins: [react()],
    // relative base so the build works from any folder or static host
    base: './',
    test: { include: ['src/**/*.test.ts'] },
  } as any
})
