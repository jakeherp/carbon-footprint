// Server-side configuration. API keys live in .env.local (gitignored) and are only ever read here, on the
// server, so they never reach the browser bundle. Values already in the environment win (e.g. DEMO=1).
import { existsSync } from 'node:fs'
import { isDemo } from './demo.ts'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')

export const env = process.env as Record<string, string | undefined>

export const demo = isDemo(env)
if (demo) console.info('\n  Demo mode: synthetic data. Add keys to .env.local for live data (see .env.example).\n')
