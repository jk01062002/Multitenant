import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { supabaseService } from '@/lib/supabase';
import { generateTokenPair } from '@/lib/jwt';
import { cacheUserSession } from '@/lib/redis';
import { getUserRolesDetailed, Role } from '@/lib/menuAccess';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { AuditService } from '@/lib/services/AuditService';

const loginSchema = z.object({
    email: z.string().email('Invalid email address'),
    password: z.string().min(6, 'Password must be at least 6 characters'),
});

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const validatedData = loginSchema.parse(body);
        const { email, password } = validatedData;

        const ipAddress = AuditService.getIP(req);
        const userAgent = req.headers.get('user-agent') || 'unknown';

        // Find user by email
        const { data: user, error: userError } = await supabaseService
            .schema('app_auth')
            .from('users')
            .select('id, email, password_hash, first_name, last_name, is_active, is_locked')
            .eq('email', email.toLowerCase())
            .single();

        if (userError) {
            // Handle specific Supabase error: schema not exposed or table not found
            if (userError.code === 'PGRST106') {
                return errorResponse(
                    'DATABASE_ERROR',
                    'Schema "app_auth" is not exposed in Supabase API settings. Please add it in Settings -> API -> Exposed schemas.',
                    500
                );
            }

            // If user not found, Supabase returns 'PGRST116' for .single()
            if (userError.code === 'PGRST116') {
                return errorResponse('INVALID_CREDENTIALS', 'Invalid email or password', 401);
            }

            return errorResponse('DATABASE_ERROR', userError.message, 500);
        }

        if (!user) {
            return errorResponse('INVALID_CREDENTIALS', 'Invalid email or password', 401);
        }

        if (!user.is_active) {
            await AuditService.logLogin({
                userId: user.id,
                email: user.email,
                ipAddress,
                userAgent,
                status: 'FAILED',
                failureReason: 'Account inactive'
            });
            return errorResponse('ACCOUNT_INACTIVE', 'Account inactive', 403);
        }

        if (user.is_locked) {
            await AuditService.logLogin({
                userId: user.id,
                email: user.email,
                ipAddress,
                userAgent,
                status: 'FAILED',
                failureReason: 'Account locked'
            });
            return errorResponse('ACCOUNT_LOCKED', 'Account locked', 403);
        }

        const isPasswordValid = await bcrypt.compare(password, user.password_hash);
        if (!isPasswordValid) {
            await AuditService.logLogin({
                userId: user.id,
                email: user.email,
                ipAddress,
                userAgent,
                status: 'FAILED',
                failureReason: 'Invalid password'
            });
            return errorResponse('INVALID_CREDENTIALS', 'Invalid email or password', 401);
        }

        const rolesDetailed = await getUserRolesDetailed(user.id);
        const roleNames = rolesDetailed.map((r: Role) => r.name);
        const { accessToken, refreshToken } = generateTokenPair(user.id, user.email, roleNames);

        const sessionData = {
            userId: user.id,
            email: user.email,
            firstName: user.first_name,
            lastName: user.last_name,
            roles: roleNames,
            loginAt: new Date().toISOString(),
        };

        await cacheUserSession(user.id, sessionData);

        // Security Log: Successful Login
        await AuditService.logLogin({
            userId: user.id,
            email: user.email,
            ipAddress,
            userAgent,
            status: 'SUCCESS'
        });

        await AuditService.logAction({
            userId: user.id,
            action: 'LOGIN',
            tableName: 'users',
            recordId: user.id.toString(),
            ipAddress,
            userAgent
        });

        return successResponse({
            user: {
                id: user.id,
                email: user.email,
                firstName: user.first_name,
                lastName: user.last_name,
                roles: rolesDetailed,
            },
            tokens: { accessToken, refreshToken }
        }, 'Login successful');

    } catch (error) {
        if (error instanceof z.ZodError) {
            return errorResponse('VALIDATION_ERROR', 'Validation Error', 400, error.errors);
        }
        return errorResponse('INTERNAL_SERVER_ERROR', 'Internal Server Error', 500);
    }
}
