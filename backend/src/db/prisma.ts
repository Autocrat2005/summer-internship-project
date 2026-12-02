import type { PrismaClient } from '@prisma/client'
import { env } from '../config/env.js'

// Prisma is only loaded when DATABASE_URL is set, so the API starts quickly without a database.
export const prisma: PrismaClient | null = env.databaseEnabled
  ? new (await import('@prisma/client')).PrismaClient()
  : null

export async function safeDb<T>(operation: () => Promise<T>) {
  if (!prisma) return null

  try {
    return await operation()
  } catch {
    return null
  }
}
