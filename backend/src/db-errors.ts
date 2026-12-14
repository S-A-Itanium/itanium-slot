import { DatabaseError } from 'pg';

import { Prisma } from './generated/prisma/client.js';

export class HttpError extends Error
{
    readonly statusCode: number;
    readonly details?: unknown;

    constructor(statusCode: number, message: string, details?: unknown)
    {
        super(message);
        this.statusCode = statusCode;
        this.details = details;
    }
}

export type MappedError = {
    statusCode: number;
    body: {
        error: string;
        code?: string;
        constraint?: string;
        detail?: string;
    };
};

type PgErrorLike = {
    code?: string;
    message: string;
    detail?: string;
    constraint?: string;
};

function mapRawPgFields(pgErr: PgErrorLike): MappedError | null
{
    const { code, message, detail, constraint } = pgErr;

    if (code === '42501')
    {
        return {
            statusCode: 403,
            body: { error: message, code, detail }
        };
    }

    if (code === '23505' || code === '23P01')
    {
        return {
            statusCode: 409,
            body: { error: message, code, constraint, detail }
        };
    }

    // Deleting something that is still in use
    if (code === '23001' || (code === '23503' && message.startsWith('update or delete on table')))
    {
        return {
            statusCode: 409,
            body: { error: 'This item is still in use and cannot be deleted.', code, constraint }
        };
    }

    if (code === '23503')
    {
        const isReferenced = Boolean(detail?.includes('is still referenced'));
        return {
            statusCode: isReferenced ? 409 : 400,
            body: { error: message, code, constraint, detail }
        };
    }

    if (code === '23514')
    {
        if (message.includes('Only a Secretary'))
        {
            return { statusCode: 403, body: { error: message, code } };
        }

        // The request is well formed but clashes with the current state
        const isConflict = [
            'not available',
            'already been answered',
            'too few units',
            'answered request',
            'after a request is answered',
            'do not match its totals'
        ].some((text) => message.includes(text));

        return {
            statusCode: isConflict ? 409 : 400,
            body: { error: message, code, constraint, detail }
        };
    }

    // Serialization failure, deadlock, lock not available: safe to retry
    if (code === '40001' || code === '40P01' || code === '55P03')
    {
        return { statusCode: 409, body: { error: 'Someone else changed this at the same time. Try again.', code } };
    }

    if (code === '23502' || code === 'P0001' || code?.startsWith('22'))
    {
        return {
            statusCode: 400,
            body: { error: message, code, detail }
        };
    }

    return null;
}

function extractDriverError(meta: Record<string, unknown> | undefined): PgErrorLike | null
{
    if (!meta)
    {
        return null;
    }

    const driverError = meta.driverAdapterError as
        | {
              cause?: {
                  originalCode?: string;
                  originalMessage?: string;
                  code?: string;
                  message?: string;
                  detail?: string;
              };
          }
        | undefined;

    if (driverError?.cause)
    {
        const c = driverError.cause;
        const code = c.originalCode ?? c.code;
        const message = c.originalMessage ?? c.message;
        if (message)
        {
            return { code, message, detail: c.detail };
        }
    }

    if (typeof meta.code === 'string' && typeof meta.message === 'string')
    {
        return {
            code: meta.code,
            message: meta.message
        };
    }

    return null;
}

const COGNITO_STATUS: Record<string, number> = {
    UsernameExistsException: 409,
    AliasExistsException: 409,
    InvalidPasswordException: 400,
    InvalidParameterException: 400,
    UserNotFoundException: 404,
    TooManyRequestsException: 429,
    LimitExceededException: 429
};

export function mapDbError(error: unknown): MappedError | null
{
    const { name, message, cause } = error as Error & {
        cause?: { originalCode?: string; originalMessage?: string };
    };
    if (COGNITO_STATUS[name])
    {
        return { statusCode: COGNITO_STATUS[name], body: { error: message, code: name } };
    }
    // Errors raised at COMMIT reach us without the Prisma wrapper
    if (name === 'DriverAdapterError' && cause?.originalMessage)
    {
        return mapRawPgFields({ code: cause.originalCode, message: cause.originalMessage });
    }

    if (error instanceof DatabaseError)
    {
        return mapRawPgFields({
            code: error.code,
            message: error.message,
            detail: error.detail,
            constraint: error.constraint
        });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError)
    {
        const driverPg = extractDriverError(error.meta);
        if (driverPg)
        {
            const mapped = mapRawPgFields(driverPg);
            if (mapped)
            {
                return mapped;
            }
        }

        if (error.code === 'P2000' || error.code === 'P2020')
        {
            return { statusCode: 400, body: { error: 'A value is out of range or too long.', code: error.code } };
        }

        if (error.code === 'P2034')
        {
            return { statusCode: 409, body: { error: 'Someone else changed this at the same time. Try again.', code: error.code } };
        }

        if (error.code === 'P2002')
        {
            return {
                statusCode: 409,
                body: {
                    error: 'A record with this unique value already exists.',
                    code: error.code
                }
            };
        }

        if (error.code === 'P2003')
        {
            const msg = error.message || '';
            const isDeleteRestrict = msg.toLowerCase().includes('delete') || msg.toLowerCase().includes('restrict');
            return {
                statusCode: isDeleteRestrict ? 409 : 400,
                body: {
                    error: 'Foreign key constraint violated.',
                    code: error.code
                }
            };
        }

        if (error.code === 'P2004')
        {
            return {
                statusCode: 400,
                body: {
                    error: error.message,
                    code: error.code
                }
            };
        }

        if (error.code === 'P2025')
        {
            return {
                statusCode: 404,
                body: {
                    error: 'Requested record was not found.',
                    code: error.code
                }
            };
        }
    }

    return null;
}
