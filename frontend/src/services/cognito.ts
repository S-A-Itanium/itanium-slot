// Sign-in talks to Cognito directly; the API only ever sees the access token.
const CLIENT_ID = import.meta.env.VITE_COGNITO_CLIENT_ID as string;
const ENDPOINT =
    (import.meta.env.VITE_COGNITO_ENDPOINT as string | undefined) ??
    `https://cognito-idp.${import.meta.env.VITE_COGNITO_REGION as string}.amazonaws.com/`;
const STORAGE_KEY = 'itanium-slot:tokens';
export const SESSION_EXPIRED = 'itanium-slot:session-expired';

type Tokens = { access: string; refresh: string; expiresAt: number };
type AuthResult = { AccessToken: string; RefreshToken?: string; ExpiresIn: number };
type AuthResponse = { AuthenticationResult?: AuthResult; ChallengeName?: string; Session?: string };

async function call<T>(action: string, body: unknown): Promise<T>
{
    const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-amz-json-1.1',
            'X-Amz-Target': `AWSCognitoIdentityProviderService.${action}`
        },
        body: JSON.stringify(body)
    });
    const data = (await response.json().catch(() => ({}))) as T & { __type?: string; message?: string };
    if (!response.ok)
    {
        const error = new Error(
            data.__type?.endsWith('NotAuthorizedException')
                ? 'Invalid email or password, or your session ended.'
                : (data.message ?? 'Sign-in failed.')
        );
        error.name = data.__type ?? 'CognitoError';
        throw error;
    }
    return data;
}

function read(): Tokens | null
{
    try
    {
        return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Tokens | null;
    }
    catch
    {
        return null;
    }
}

function save(result: AuthResult, refresh: string)
{
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
        access: result.AccessToken,
        refresh: result.RefreshToken ?? refresh,
        expiresAt: Date.now() + result.ExpiresIn * 1000
    }));
}

/** Returns a session string when Cognito requires a new password first. */
function finish(response: AuthResponse): string | null
{
    if (response.ChallengeName === 'NEW_PASSWORD_REQUIRED') return response.Session ?? null;
    if (!response.AuthenticationResult) throw new Error('This sign-in step is not supported.');
    save(response.AuthenticationResult, '');
    return null;
}

export async function signIn(email: string, password: string)
{
    return finish(await call<AuthResponse>('InitiateAuth', {
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: CLIENT_ID,
        AuthParameters: { USERNAME: email, PASSWORD: password }
    }));
}

export async function chooseNewPassword(email: string, password: string, session: string)
{
    finish(await call<AuthResponse>('RespondToAuthChallenge', {
        ChallengeName: 'NEW_PASSWORD_REQUIRED',
        ClientId: CLIENT_ID,
        Session: session,
        ChallengeResponses: { USERNAME: email, NEW_PASSWORD: password }
    }));
}

let refreshing: Promise<string | null> | null = null;

export async function getAccessToken(): Promise<string | null>
{
    const tokens = read();
    if (!tokens) return null;
    if (tokens.expiresAt - Date.now() > 60_000) return tokens.access;

    // Parallel requests share one refresh
    refreshing ??= call<AuthResponse>('InitiateAuth', {
        AuthFlow: 'REFRESH_TOKEN_AUTH',
        ClientId: CLIENT_ID,
        AuthParameters: { REFRESH_TOKEN: tokens.refresh }
    })
        .then((response) =>
        {
            save(response.AuthenticationResult!, tokens.refresh);
            return response.AuthenticationResult!.AccessToken;
        })
        .catch((error: Error) =>
        {
            if (error.name.endsWith('NotAuthorizedException')) window.dispatchEvent(new Event(SESSION_EXPIRED));
            return null;
        })
        .finally(() => { refreshing = null; });
    return refreshing;
}

export function signOut()
{
    const tokens = read();
    localStorage.removeItem(STORAGE_KEY);
    if (tokens)
    {
        void call('RevokeToken', { ClientId: CLIENT_ID, Token: tokens.refresh }).catch(() => {});
    }
}
