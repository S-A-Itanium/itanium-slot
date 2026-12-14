// Usage: node dist/scripts/users.js admin <email> "<name>"   (first administrator)
//        node dist/scripts/users.js import                   (accounts that predate Cognito)
import 'dotenv/config';

import { randomBytes } from 'node:crypto';

import { createAccount, findAccountSub, setPassword } from '../cognito.js';
import { prisma } from '../database.js';

async function link(user: { id: bigint; email: string })
{
    const password = `Tmp-${randomBytes(9).toString('base64url')}7a`;
    let sub: string | undefined;
    try
    {
        sub = await createAccount(user.email, password);
    }
    catch (error)
    {
        if ((error as Error).name !== 'UsernameExistsException') throw error;
        sub = await findAccountSub(user.email);
        if (sub) await setPassword(sub, password, false);
    }
    await prisma.app_user.update({ where: { id: user.id }, data: { cognito_sub: sub } });
    console.log(`${user.email}\ttemporary password: ${password}`);
}

const [command, email, name] = process.argv.slice(2);

if (command === 'admin' && email && name)
{
    const existing = await prisma.app_user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    const user = existing ?? await prisma.app_user.create({ data: { email, name, role: 'Administrator' } });
    if (user.role !== 'Administrator') throw new Error(`${email} already exists with role ${user.role}.`);
    await link(user);
}
else if (command === 'import')
{
    for (const user of await prisma.app_user.findMany({ where: { cognito_sub: null } }))
    {
        await link(user);
    }
}
else
{
    console.error('Usage: users.js admin <email> "<name>" | users.js import');
    process.exitCode = 1;
}

await prisma.$disconnect();
