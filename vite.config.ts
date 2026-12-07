import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// External APIs are called from server routes in src/routes/api (see server/), not from the browser,
// so API keys stay on the server in both `pnpm dev` and a production build.
export default defineConfig({
  server: { port: 5173 },
  plugins: [tanstackStart(), viteReact()],
})
