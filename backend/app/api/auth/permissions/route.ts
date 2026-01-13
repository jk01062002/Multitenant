import { NextRequest } from 'next/server';
import { supabaseService } from '@/lib/supabase';
import { SCHEMAS } from '@/config/constants';
import { successResponse, errorResponse } from '@/lib/errorHandler';

/**
 * AUTH: Permissions API
 * Route: /api/auth/permissions
 */
export async function GET(_req: NextRequest) {
    try {
        const { data, error } = await supabaseService
            .schema(SCHEMAS.AUTH)
            .from('permissions')
            .select('*');

        if (error) throw new Error(error.message);
        return successResponse(data, 'Permissions fetched successfully');
    } catch (error: any) {
        return errorResponse(null, error.message || 'Failed to fetch permissions');
    }
}
