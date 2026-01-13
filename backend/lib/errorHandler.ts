/**
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * ENTERPRISE ERROR HANDLING SYSTEM
 * Durkkas Innovations Private Limited
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 */

import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { logger } from './logger';
import type { ApiSuccessResponse, ApiErrorResponse } from '@/types/api';

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CUSTOM ERROR CLASSES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export class AppError extends Error {
    constructor(
        public code: string,
        message: string,
        public statusCode: number = 500,
        public details?: any,
        public field?: string
    ) {
        super(message);
        this.name = 'AppError';
        Error.captureStackTrace(this, this.constructor);
    }
}

export class ValidationError extends AppError {
    constructor(message: string, details?: any, field?: string) {
        super('VALIDATION_ERROR', message, 400, details, field);
        this.name = 'ValidationError';
    }
}

export class AuthenticationError extends AppError {
    constructor(message: string = 'Authentication failed') {
        super('AUTHENTICATION_ERROR', message, 401);
        this.name = 'AuthenticationError';
    }
}

export class AuthorizationError extends AppError {
    constructor(message: string = 'Permission denied') {
        super('AUTHORIZATION_ERROR', message, 403);
        this.name = 'AuthorizationError';
    }
}

export class NotFoundError extends AppError {
    constructor(resource: string = 'Resource') {
        super('NOT_FOUND', `${resource} not found`, 404);
        this.name = 'NotFoundError';
    }
}

export class ConflictError extends AppError {
    constructor(message: string = 'Resource already exists') {
        super('CONFLICT', message, 409);
        this.name = 'ConflictError';
    }
}

export class RateLimitError extends AppError {
    constructor(message: string = 'Too many requests') {
        super('RATE_LIMIT_EXCEEDED', message, 429);
        this.name = 'RateLimitError';
    }
}

export class DatabaseError extends AppError {
    constructor(message: string = 'Database operation failed', details?: any) {
        super('DATABASE_ERROR', message, 500, details);
        this.name = 'DatabaseError';
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// RESPONSE BUILDERS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Build success response
 */
export function successResponse<T = any>(
    data: T,
    message: string = 'Success',
    statusCode: number = 200,
    meta?: any
): NextResponse<ApiSuccessResponse<T>> {
    const response: ApiSuccessResponse<T> = {
        success: true,
        data,
        message,
        timestamp: new Date().toISOString(),
        ...(meta && { meta }),
    };

    return NextResponse.json(response, { status: statusCode });
}

/**
 * Build error response
 */
export function errorResponse(
    code: string,
    message: string,
    statusCode: number = 500,
    details?: any,
    field?: string
): NextResponse<ApiErrorResponse> {
    const response: ApiErrorResponse = {
        success: false,
        error: {
            code,
            message,
            ...(details && { details }),
            ...(field && { field }),
        },
        timestamp: new Date().toISOString(),
    };

    // Log error for monitoring
    logger.error('API Error', {
        code,
        message,
        statusCode,
        details,
        field,
    });

    return NextResponse.json(response, { status: statusCode });
}

/**
 * Build paginated success response
 */
export function paginatedResponse<T = any>(
    items: T[],
    page: number,
    limit: number,
    total: number,
    message: string = 'Success'
): NextResponse<ApiSuccessResponse<T[]>> {
    const totalPages = Math.ceil(total / limit);

    return successResponse(
        items,
        message,
        200,
        {
            page,
            limit,
            total,
            totalPages,
            hasNext: page < totalPages,
            hasPrev: page > 1,
        }
    );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ERROR HANDLER MIDDLEWARE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Global error handler for API routes
 * Catches all errors and returns standardized responses
 */
export function handleError(error: unknown): NextResponse<ApiErrorResponse> {
    // Zod validation errors
    if (error instanceof ZodError) {
        const firstError = error.errors[0];
        return errorResponse(
            'VALIDATION_ERROR',
            firstError.message,
            400,
            error.errors,
            firstError.path.join('.')
        );
    }

    // Custom app errors
    if (error instanceof AppError) {
        return errorResponse(
            error.code,
            error.message,
            error.statusCode,
            error.details,
            error.field
        );
    }

    // Supabase/PostgreSQL errors
    if (error && typeof error === 'object' && 'code' in error) {
        const dbError = error as any;

        // Duplicate key violation
        if (dbError.code === '23505') {
            return errorResponse(
                'DUPLICATE_ENTRY',
                'A record with this value already exists',
                409,
                dbError.detail
            );
        }

        // Foreign key violation
        if (dbError.code === '23503') {
            return errorResponse(
                'INVALID_REFERENCE',
                'Referenced record does not exist',
                400,
                dbError.detail
            );
        }

        // Not null violation
        if (dbError.code === '23502') {
            return errorResponse(
                'VALIDATION_ERROR',
                'Required field is missing',
                400,
                dbError.detail
            );
        }

        // Supabase specific errors
        if (dbError.code === 'PGRST116') {
            return errorResponse(
                'NOT_FOUND',
                'Record not found',
                404
            );
        }

        if (dbError.code === 'PGRST106') {
            return errorResponse(
                'DATABASE_ERROR',
                'Database schema not exposed. Contact administrator.',
                500
            );
        }
    }

    // Generic JavaScript errors
    if (error instanceof Error) {
        logger.error('Unhandled Error', {
            name: error.name,
            message: error.message,
            stack: error.stack,
        });

        // Don't expose internal error details in production
        const message = process.env.NODE_ENV === 'production'
            ? 'An unexpected error occurred'
            : error.message;

        return errorResponse(
            'INTERNAL_SERVER_ERROR',
            message,
            500
        );
    }

    // Unknown error type
    logger.error('Unknown Error Type', { error });
    return errorResponse(
        'INTERNAL_SERVER_ERROR',
        'An unexpected error occurred',
        500
    );
}

/**
 * Async error wrapper for API route handlers
 * Automatically catches and handles errors
 * 
 * @example
 * export const GET = asyncHandler(async (req) => {
 *   const data = await fetchData();
 *   return successResponse(data);
 * });
 */
export function asyncHandler<T extends (...args: any[]) => Promise<NextResponse>>(
    handler: T
): T {
    return (async (...args: any[]) => {
        try {
            return await handler(...args);
        } catch (error) {
            return handleError(error);
        }
    }) as T;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// VALIDATION HELPERS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Validate request body against Zod schema
 * Throws ValidationError if validation fails
 */
export async function validateRequestBody<T>(
    req: Request,
    schema: import('zod').ZodSchema<T>
): Promise<T> {
    try {
        const body = await req.json();
        return schema.parse(body);
    } catch (error) {
        if (error instanceof ZodError) {
            throw new ValidationError(
                error.errors[0].message,
                error.errors,
                error.errors[0].path.join('.')
            );
        }
        throw error;
    }
}

/**
 * Validate query parameters against Zod schema
 */
export function validateQueryParams<T>(
    searchParams: URLSearchParams,
    schema: import('zod').ZodSchema<T>
): T {
    try {
        const params = Object.fromEntries(searchParams.entries());
        return schema.parse(params);
    } catch (error) {
        if (error instanceof ZodError) {
            throw new ValidationError(
                error.errors[0].message,
                error.errors,
                error.errors[0].path.join('.')
            );
        }
        throw error;
    }
}
