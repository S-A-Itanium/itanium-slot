import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';

import { Prisma, PrismaClient } from './generated/prisma/client.js';

const connectionString = process.env.DATABASE_URL;

if (!connectionString)
{
    throw new Error('DATABASE_URL is missing. Create backend/.env from backend/.env.example.');
}

const adapter = new PrismaPg({
    connectionString
});

export const prisma = new PrismaClient({
    adapter
});

export type DbClient = PrismaClient | Prisma.TransactionClient;

export async function checkConnection(): Promise<void>
{
    await prisma.$queryRaw`SELECT 1`;
}
