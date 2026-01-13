
import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { supabase } from '@/lib/supabase';
import { getUserIdFromToken } from '@/lib/jwt';
import { getUserTenantScope } from '@/middleware/tenantFilter';

export async function GET(req: NextRequest) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse(null, 'Unauthorized', 401);

        const scope = await getUserTenantScope(userId);
        if (!scope.companyId) {
            return errorResponse(null, 'No Company Scope Found', 400);
        }

        const key = `company_${scope.companyId}_menu_config`;

        const { data, error } = await supabase
            .from('global_settings')
            .select('value')
            .eq('key', key)
            .single();

        if (error && error.code !== 'PGRST116') { // PGRST116 is "No rows found"
            throw new Error(error.message);
        }

        const config = data?.value ? JSON.parse(data.value) : {};
        return successResponse(config, 'Menu configuration fetched');

    } catch (error: any) {
        return errorResponse(null, error.message || 'Failed to fetch menu config');
    }
}

export async function POST(req: NextRequest) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse(null, 'Unauthorized', 401);

        const scope = await getUserTenantScope(userId);

        // Only Company Admin (Level 4) or Platform Admin (Level 5) can edit
        if (scope.roleLevel < 4) {
            return errorResponse(null, 'Permission Denied', 403);
        }

        if (!scope.companyId) {
            return errorResponse(null, 'No Company Context', 400);
        }

        const body = await req.json();
        const { config } = body; // Expecting { "BRANCH_ADMIN": { "reports": false }, ... }

        const key = `company_${scope.companyId}_menu_config`;
        const value = JSON.stringify(config);

        // Upsert logic using Supabase
        const { data, error } = await supabase
            .from('global_settings')
            .upsert(
                { key: key, value: value, group: 'MENU_ACCESS', is_system_setting: false },
                { onConflict: 'key' }
            )
            .select()
            .single();

        if (error) throw new Error(error.message);

        return successResponse(data, 'Menu configuration saved');

    } catch (error: any) {
        return errorResponse(null, error.message || 'Failed to save menu config');
    }
}
