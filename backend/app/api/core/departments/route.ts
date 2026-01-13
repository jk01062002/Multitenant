/**
 * CORE API - Departments (Multi-Tenant)
 * Route: /api/core/departments
 */

import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { core } from '@/lib/supabase';
import { applyTenantFilter, autoAssignCompany } from '@/middleware/tenantFilter';
import { getUserIdFromToken } from '@/lib/jwt';

export async function GET(req: NextRequest) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);

        let query = core.departments()
            .select(`
                *,
                companies:company_id (id, name),
                branches:branch_id (id, name)
            `)
            .eq('is_active', true)
            .order('name');

        query = await applyTenantFilter(userId, query);

        const { data, error } = await query;
        if (error) throw new Error(error.message);

        return successResponse(data, `Departments fetched successfully (${data?.length || 0} records)`);

    } catch (error: any) {
        return errorResponse('INTERNAL_ERROR', error.message || 'Failed to fetch departments', 500);
    }
}

export async function POST(req: NextRequest) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);

        let data = await req.json();
        data = await autoAssignCompany(userId, data);

        if (!data.name || !data.code) {
            return errorResponse('VALIDATION_ERROR', 'name and code are required', 400);
        }

        const { data: department, error } = await core.departments()
            .insert(data)
            .select('*, companies:company_id (id, name)')
            .single();

        if (error) throw new Error(error.message);

        return successResponse(department, 'Department created successfully', 201);

    } catch (error: any) {
        return errorResponse('INTERNAL_ERROR', error.message || 'Failed to create department', 500);
    }
}
