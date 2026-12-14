import {
    AdminCreateUserCommand,
    AdminDeleteUserCommand,
    AdminGetUserCommand,
    AdminSetUserPasswordCommand,
    AdminUpdateUserAttributesCommand,
    CognitoIdentityProviderClient
} from '@aws-sdk/client-cognito-identity-provider';

function required(name: string): string
{
    const value = process.env[name];
    if (!value)
    {
        throw new Error(`${name} is not set.`);
    }
    return value;
}

export const USER_POOL_ID = required('COGNITO_USER_POOL_ID');
export const CLIENT_ID = required('COGNITO_CLIENT_ID');

// Region and credentials come from the environment (the instance role on Elastic Beanstalk)
const client = new CognitoIdentityProviderClient({});
const emailAttributes = (email: string) => [
    { Name: 'email', Value: email },
    { Name: 'email_verified', Value: 'true' }
];

/** Creates the sign-in account and returns its sub. The password must be changed at first sign-in. */
export async function createAccount(email: string, temporaryPassword: string): Promise<string>
{
    const out = await client.send(new AdminCreateUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        TemporaryPassword: temporaryPassword,
        MessageAction: 'SUPPRESS',
        UserAttributes: emailAttributes(email)
    }));
    const sub = out.User?.Attributes?.find((a) => a.Name === 'sub')?.Value;
    if (!sub)
    {
        throw new Error('Cognito did not return a sub for the new account.');
    }
    return sub;
}

export async function findAccountSub(email: string): Promise<string | undefined>
{
    const out = await client.send(new AdminGetUserCommand({ UserPoolId: USER_POOL_ID, Username: email }));
    return out.UserAttributes?.find((a) => a.Name === 'sub')?.Value;
}

export async function setPassword(sub: string, password: string, permanent: boolean)
{
    await client.send(new AdminSetUserPasswordCommand({
        UserPoolId: USER_POOL_ID,
        Username: sub,
        Password: password,
        Permanent: permanent
    }));
}

export async function setEmail(sub: string, email: string)
{
    await client.send(new AdminUpdateUserAttributesCommand({
        UserPoolId: USER_POOL_ID,
        Username: sub,
        UserAttributes: emailAttributes(email)
    }));
}

export async function deleteAccount(sub: string)
{
    try
    {
        await client.send(new AdminDeleteUserCommand({ UserPoolId: USER_POOL_ID, Username: sub }));
    }
    catch (error)
    {
        if ((error as Error).name !== 'UserNotFoundException') throw error;
    }
}
