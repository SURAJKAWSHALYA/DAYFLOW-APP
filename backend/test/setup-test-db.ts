import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';

export function resolveTestDatabaseUrl(): string {
  let url = process.env.TEST_DATABASE_URL?.trim();

  if (!url) {
    const envPath = path.resolve(__dirname, '..', '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      const match = content.match(/^DATABASE_URL="([^"]+)"/m);
      if (match) {
        url = match[1].replace(/\/dayflow(\?|$)/, '/dayflow_test$1');
      }
    } else if (process.env.DATABASE_URL) {
      url = process.env.DATABASE_URL.replace(/\/dayflow(\?|$)/, '/dayflow_test$1');
    }
  }

  if (!url) {
    throw new Error('TEST_DATABASE_URL or DATABASE_URL must be configured for integration tests');
  }

  const parsed = new URL(url);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run integration tests against non-test database "${dbName}". Database name must end with "_test".`,
    );
  }

  process.env.DATABASE_URL = url;
  return url;
}

export async function cleanTestDatabase(prisma: PrismaClient): Promise<void> {
  const url = process.env.DATABASE_URL || '';
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Unsafe cleanup aborted for database "${dbName}"`);
  }

  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "users" RESTART IDENTITY CASCADE',
  );
}
