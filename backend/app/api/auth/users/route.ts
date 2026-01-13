/**
 * AUTH API - System Users
 * Route: /api/auth/users
 */

import { NextRequest } from 'next/server';
import { app_auth } from '@/lib/supabase';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { getUserIdFromToken } from '@/lib/jwt';
import { getUserTenantScope } from '@/middleware/tenantFilter';
import bcrypt from 'bcryptjs';

export async function GET(req: NextRequest) {
    try {
        const actingUserId = await getUserIdFromToken(req);
        if (!actingUserId) return errorResponse(null, 'Unauthorized', 401);

        const scope = await getUserTenantScope(actingUserId);

        // Multi-tenant check: 
        // Platform Admin (5) can see all users
        // Company Admin (4) can see users associated with their company via user_roles

        let query = app_auth.users().select(`
            id, email, first_name, last_name, display_name, 
            is_active, last_login_at, created_at,
            user_roles!inner(
                company_id,
                role_id,
                roles(name, level)
            )
        `);

        if (scope.roleLevel < 5) {
            query = query.eq('user_roles.company_id', scope.companyId);
        }

        const { data, error } = await query;
        if (error) throw new Error(error.message);

        return successResponse(data, 'Users fetched successfully');
    } catch (error: any) {
        return errorResponse(null, error.message);
    }
}

export async function POST(req: NextRequest) {
    try {
        const actingUserId = await getUserIdFromToken(req);
        if (!actingUserId) return errorResponse(null, 'Unauthorized', 401);

        const scope = await getUserTenantScope(actingUserId);
        if (scope.roleLevel < 4) return errorResponse(null, 'Forbidden', 403);

        const body = await req.json();
        const { email, password, first_name, last_name, display_name, role_id, company_id, branch_id } = body;

        if (!email || !password) return errorResponse(null, 'Email and password required', 400);

        // Security: Ensure Company Admin only creates users for their company
        const targetCompanyId = scope.roleLevel >= 5 ? company_id : scope.companyId;

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const password_hash = await bcrypt.hash(password, salt);

        // 1. Create User
        const { data: user, error: userError } = await app_auth.users().insert({
            email,
            password_hash,
            first_name,
            last_name,
            display_name: display_name || `${first_name} ${last_name}`,
            is_active: true
        }).select().single();

        if (userError) throw new Error(userError.message);

        // 2. Assign Role
        if (role_id) {
            const { error: roleError } = await app_auth.userRoles().insert({
                user_id: user.id,
                role_id: role_id,
                company_id: targetCompanyId,
                branch_id: branch_id || null,
                is_active: true
            });
            if (roleError) {
                // Consider rolling back user creation or handling it
                console.error("Failed to assign role to new user:", roleError);
            }
        }

        return successResponse(user, 'User created and role assigned', 201);
    } catch (error: any) {
        return errorResponse(null, error.message);
    }
}
