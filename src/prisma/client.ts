import { PrismaService } from './prisma.service.js';

/**
 * Instance unique du client Prisma : injectée par Nest (PrismaModule) et importable
 * directement par la logique des modules (portée de fluid-web, qui utilise un client global).
 */
export const prisma = new PrismaService();
