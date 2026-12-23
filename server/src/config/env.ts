// 用途：服务端环境变量读取与默认值（dotenv + 轻量解析）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

// src/config/env.ts 或 dist/config/env.js 向上两级都是 server 根目录
export const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const envPath = path.join(serverRoot, '.env')
if (fs.existsSync(envPath)) dotenv.config({ path: envPath })

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) ? n : fallback
}

function boolStr(v: string | undefined): string {
  return (v ?? '').trim()
}

const upstreamBase = (boolStr(process.env.UPSTREAM_BASE_URL) || 'https://api.deepseek.com/v1').replace(/\/+$/, '')
const upstreamKey = boolStr(process.env.UPSTREAM_API_KEY) || boolStr(process.env.DEEPSEEK_API_KEY)
const upstreamModel = boolStr(process.env.UPSTREAM_MODEL) || 'deepseek-flash'

export interface PointPackage {
  id: string
  name: string
  priceCents: number
  price: number
  points: number
  bonus: number
}

export const POINT_PACKAGES: PointPackage[] = [
  { id: 'p6', name: '体验包', priceCents: 600, price: 6, points: 600, bonus: 0 },
  { id: 'p30', name: '标准包', priceCents: 3000, price: 30, points: 3000, bonus: 300 },
  { id: 'p68', name: '常用包', priceCents: 6800, price: 68, points: 6800, bonus: 800 },
  { id: 'p128', name: '超值包', priceCents: 12800, price: 128, points: 12800, bonus: 1800 },
  { id: 'p328', name: '专业包', priceCents: 32800, price: 328, points: 32800, bonus: 5800 }
]

export const config = {
  port: intEnv('PORT', 8888),
  nodeEnv: process.env.NODE_ENV || 'development',
  logLevel: process.env.LOG_LEVEL || 'info',
  corsOrigins: (process.env.CORS_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean),

  // 上游模型（pi-ai）
  upstreamBase,
  upstreamKey,
  upstreamModel,
  upstreamProvider: process.env.UPSTREAM_PROVIDER || 'openai-compat',
  upstreamContextWindow: intEnv('UPSTREAM_CONTEXT_WINDOW', 128000),
  upstreamMaxTokens: intEnv('UPSTREAM_MAX_TOKENS', 8192),

  // MySQL
  dbConfigured: Boolean((process.env.DB_HOST || '').trim() && (process.env.DB_USER || '').trim()),
  dbHost: process.env.DB_HOST || '',
  dbPort: intEnv('DB_PORT', 3306),
  dbUser: process.env.DB_USER || '',
  dbPassword: process.env.DB_PASSWORD || '',
  dbName: process.env.DB_NAME || 'minihub_eda',
  dbPoolLimit: intEnv('DB_POOL_LIMIT', 10),
  sessionTtlDays: intEnv('SESSION_TTL_DAYS', 30),

  // 积分
  tokensPerPoint: intEnv('POINTS_TOKENS_PER_POINT', 5000),
  signupBonus: intEnv('POINTS_SIGNUP_BONUS', 500),
  checkinBase: intEnv('POINTS_CHECKIN_BASE', 20),
  checkinDay7: intEnv('POINTS_CHECKIN_DAY7', 60),
  payBaseUrl: (process.env.PAY_BASE_URL || '').replace(/\/+$/, ''),
  payOrderTtlMinutes: intEnv('PAY_ORDER_TTL_MINUTES', 15),

  // 限流与 Agent
  rateLimitPerMin: intEnv('RATE_LIMIT_PER_MIN', 120),
  agentRunsPerMin: intEnv('AGENT_RUNS_PER_MIN', 10),
  agentMaxTurns: intEnv('AGENT_MAX_TURNS', 24),
  agentTimeoutMs: intEnv('AGENT_TIMEOUT_MS', 180_000),
  agentMaxToolCalls: intEnv('AGENT_MAX_TOOL_CALLS', 64),
  agentMaxOutputTokens: intEnv('AGENT_MAX_OUTPUT_TOKENS', 2048),

  // 运维
  updateDir: process.env.UPDATE_DIR || path.join(serverRoot, 'releases'),
  publicBase: (process.env.PUBLIC_BASE_URL || 'https://davebella.top/minihub-agent').replace(/\/+$/, ''),
  uploadToken: process.env.UPLOAD_TOKEN || '',
  skillsDir: process.env.SKILLS_DIR || path.join(serverRoot, 'skills'),
  migrationsDir: process.env.MIGRATIONS_DIR || path.join(serverRoot, 'migrations')
}

export const POINT_CONFIG = {
  get tokensPerPoint(): number { return config.tokensPerPoint },
  get signupBonus(): number { return config.signupBonus },
  get checkinBase(): number { return config.checkinBase },
  get checkinDay7(): number { return config.checkinDay7 }
}
