import dotenv from 'dotenv'
import { Networks } from '@stellar/stellar-sdk'
import { z } from 'zod'

dotenv.config()

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().optional(),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://postgres:postgres@localhost:5432/tove_heritage?schema=public'),
  DIRECT_URL: z.string().min(1).optional(),
  SUPABASE_URL: z.string().trim().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional(),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('tove-heritage-dev-jwt-secret-change-in-production'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().trim().optional(),
  STELLAR_NETWORK: z.enum(['TESTNET', 'PUBLIC']).default('TESTNET'),
  STELLAR_HORIZON_URL: z.string().url().optional(),
  STELLAR_SOROBAN_RPC_URL: z.string().url().optional(),
  STELLAR_NETWORK_PASSPHRASE: z.string().trim().min(1).optional(),
  TH_WALLET_PUBLIC_KEY: z
    .string()
    .trim()
    .default('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'),
  TH_WALLET_SECRET_KEY: z.string().trim().optional(),
  SOROBAN_SETTLEMENT_CONTRACT_ID: z.string().trim().optional(),
  SOROBAN_CERT_CONTRACT_ID: z.string().trim().optional(),
  PLATFORM_FEE_PERCENT: z.coerce.number().min(0).max(50).default(10),
  DEFAULT_ARTIST_ROYALTY_PERCENT: z.coerce.number().min(0).max(25).default(5.0),
  DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT: z.coerce.number().min(0).max(25).default(1.0),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().trim().optional(),
  SMTP_FROM: z.string().trim().optional(),
})

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors)
  throw new Error('Invalid environment variables')
}

export const env = {
  ...parsed.data,
  HOST: parsed.data.HOST || '0.0.0.0',
  STELLAR_HORIZON_URL:
    parsed.data.STELLAR_HORIZON_URL ||
    (parsed.data.STELLAR_NETWORK === 'PUBLIC'
      ? 'https://horizon.stellar.org'
      : 'https://horizon-testnet.stellar.org'),
  STELLAR_SOROBAN_RPC_URL:
    parsed.data.STELLAR_SOROBAN_RPC_URL ||
    (parsed.data.STELLAR_NETWORK === 'PUBLIC'
      ? 'https://soroban-mainnet.stellar.org'
      : 'https://soroban-testnet.stellar.org'),
  STELLAR_NETWORK_PASSPHRASE:
    parsed.data.STELLAR_NETWORK_PASSPHRASE ||
    (parsed.data.STELLAR_NETWORK === 'PUBLIC'
      ? Networks.PUBLIC
      : Networks.TESTNET),
}

export function getAllowedCorsOrigins(): string[] {
  const productionDefaults = [
    'https://toveheritage.org',
    'https://www.toveheritage.org',
  ]
  const configuredList = [
    ...(env.CORS_ORIGINS ? env.CORS_ORIGINS.split(',') : []),
    env.FRONTEND_URL,
  ]
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean)

  if (env.NODE_ENV === 'production') {
    const prodOnly = [...productionDefaults, ...configuredList].filter(
      (origin) =>
        !origin.includes('localhost') && !origin.includes('127.0.0.1')
    )
    return Array.from(new Set(prodOnly))
  }

  return Array.from(
    new Set([
      ...productionDefaults,
      ...configuredList,
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:4173',
      'http://127.0.0.1:4173',
    ])
  )
}
