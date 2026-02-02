import { eq } from 'drizzle-orm';
import type { Context, NextFunction } from 'grammy';
import { db, schema } from '../../db/index.js';
import { getAdminIds } from '../../config/index.js';

const { admins } = schema;

export async function isAdmin(userId: bigint): Promise<boolean> {
  const admin = await db.query.admins.findFirst({
    where: eq(admins.userId, userId)
  });
  return admin !== undefined;
}

export function adminOnly() {
  return async (ctx: Context, next: NextFunction) => {
    if (!ctx.from) {
      await ctx.reply('Could not identify user.');
      return;
    }

    const isUserAdmin = await isAdmin(BigInt(ctx.from.id));

    if (!isUserAdmin) {
      await ctx.reply('This command is only available to administrators.');
      return;
    }

    await next();
  };
}

export async function addAdmin(userId: bigint): Promise<void> {
  const { createId } = await import('@paralleldrive/cuid2');
  await db.insert(admins).values({
    id: createId(),
    userId,
  }).onConflictDoNothing();
}

export async function removeAdmin(userId: bigint): Promise<boolean> {
  const result = await db.delete(admins)
    .where(eq(admins.userId, userId))
    .returning();
  return result.length > 0;
}

export async function listAdmins(): Promise<bigint[]> {
  const allAdmins = await db.query.admins.findMany();
  return allAdmins.map(a => a.userId);
}

export async function syncAdminsWithEnv(): Promise<void> {
  const envAdminIds = getAdminIds();
  const dbAdminIds = await listAdmins();

  const envSet = new Set(envAdminIds.map(id => id.toString()));
  const dbSet = new Set(dbAdminIds.map(id => id.toString()));

  // Add admins from env that aren't in db
  let added = 0;
  for (const userId of envAdminIds) {
    if (!dbSet.has(userId.toString())) {
      await addAdmin(userId);
      added++;
    }
  }

  // Remove admins from db that aren't in env
  let removed = 0;
  for (const userId of dbAdminIds) {
    if (!envSet.has(userId.toString())) {
      await removeAdmin(userId);
      removed++;
    }
  }

  if (envAdminIds.length === 0) {
    console.log('Warning: No admin IDs configured in ADMIN_IDS environment variable');
  } else {
    console.log(`Admin sync complete: ${envAdminIds.length} admin(s) configured, ${added} added, ${removed} removed`);
  }
}
