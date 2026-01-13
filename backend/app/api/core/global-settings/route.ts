/**
 * CORE API - Global Settings (Platform Admin Only)
 * Route: /api/core/global-settings
 */

import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { core } from '@/lib/supabase';
import { getUserIdFromToken } from '@/lib/jwt';
import { getUserTenantScope } from '@/middleware/tenantFilter';

export async function GET(_req: NextRequest) {
    try {
        const { data, error } = await core.globalSettings()
            .select('*')
            .order('group');

        if (error) throw new Error(error.message);

        return successResponse(data, 'Global settings fetched successfully');
    } catch (error: any) {
        return errorResponse(null, error.message || 'Failed to fetch global settings');
    }
}

export async function POST(req: NextRequest) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse(null, 'Unauthorized', 401);

        const scope = await getUserTenantScope(userId);

        // Only Platform Admin (Level 5) can modify global settings
        if (scope.roleLevel < 5) {
            return errorResponse(null, 'Permission Denied: Only Platform Admin can manage global settings', 403);
        }

        const data = await req.json();

        if (!data.key || !data.value) {
            return errorResponse(null, 'key and value are required', 400);
        }

        const { data: record, error } = await core.globalSettings()
            .insert(data)
            .select()
            .single();

        if (error) throw new Error(error.message);

        return successResponse(record, 'Global setting created successfully', 201);

    } catch (error: any) {
        return errorResponse(null, error.message || 'Failed to create global setting');
    }
}
