import { NextRequest } from 'next/server';
import { supabaseService } from '@/lib/supabase';
import { SCHEMAS } from '@/config/constants';
import { successResponse, errorResponse } from '@/lib/errorHandler';

/**
 * AUTH: Audit Logs API
 * Route: /api/auth/audit-logs
 */
export async function GET(_req: NextRequest) {
    try {
        const { data, error } = await supabaseService
            .schema(SCHEMAS.AUTH)
            .from('audit_logs')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Audit logs query error:', error);
            throw new Error(error.message);
        }

        console.log(`API fetched ${data?.length || 0} audit logs`);
        return successResponse(data || [], 'Audit logs fetched successfully');
    } catch (error: any) {
        return errorResponse('INTERNAL_ERROR', error.message || 'Failed to fetch audit logs', 500);
    }
}
