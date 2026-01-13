/**
 * CORE API - Branch Operations (Individual)
 * Route: /api/core/branches/[id]
 */

import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { core } from '@/lib/supabase';
import { getUserTenantScope } from '@/middleware/tenantFilter';
import { getUserIdFromToken } from '@/lib/jwt';
import { AuditService } from '@/lib/services/AuditService';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);

        const scope = await getUserTenantScope(userId);
        const { id } = params;

        // Fetch branch to check ownership
        const { data: branch, error: fetchError } = await core.branches()
            .select('*')
            .eq('id', id)
            .single();

        if (fetchError || !branch) return errorResponse('NOT_FOUND', 'Branch not found', 404);

        // Permission Check: Target Company Admin or Platform Admin
        if (scope.roleLevel < 5 && (scope.companyId !== (branch as any).company_id)) {
            return errorResponse('FORBIDDEN', 'Permission Denied', 403);
        }

        const updates = await req.json();
        delete updates.company_id;

        const { data, error } = await core.branches()
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) throw new Error(error.message);

        // Audit Log
        await AuditService.logAction({
            userId,
            action: 'UPDATE',
            tableName: 'branches',
            schemaName: 'core',
            recordId: id,
            oldData: branch,
            newData: data,
            companyId: (branch as any).company_id,
            ipAddress: AuditService.getIP(req),
            userAgent: req.headers.get('user-agent') || 'unknown'
        });

        return successResponse(data, 'Branch updated successfully');

    } catch (error: any) {
        return errorResponse('INTERNAL_ERROR', error.message, 500);
    }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);

        const scope = await getUserTenantScope(userId);
        const { id } = params;

        // Reason might be passed in query or body (standardizing on query or header for DELETE, 
        // but user requested a form, so client will likely send a body if supported or we use query params)
        const url = new URL(req.url);
        const reason = url.searchParams.get('reason') || 'Administrative removal';

        // Check ownership
        const { data: branch } = await core.branches()
            .select('*')
            .eq('id', id)
            .single();

        if (!branch) return errorResponse('NOT_FOUND', 'Branch not found', 404);

        if (scope.roleLevel < 5 && (scope.companyId !== (branch as any).company_id)) {
            return errorResponse('FORBIDDEN', 'Permission Denied', 403);
        }

        // Soft Delete with full metadata
        const { error } = await core.branches()
            .update({
                is_active: false,
                deleted_at: new Date().toISOString(),
                deleted_by: userId,
                delete_reason: reason
            })
            .eq('id', id);

        if (error) throw new Error(error.message);

        // Audit Log with Reason
        await AuditService.logAction({
            userId,
            action: 'DELETE',
            tableName: 'branches',
            schemaName: 'core',
            recordId: id,
            oldData: branch,
            newData: { delete_reason: reason, is_active: false, deleted_at: new Date().toISOString() },
            companyId: (branch as any).company_id,
            ipAddress: AuditService.getIP(req),
            userAgent: req.headers.get('user-agent') || 'unknown'
        });

        return successResponse(null, 'Branch archived successfully');

    } catch (error: any) {
        return errorResponse('INTERNAL_ERROR', error.message, 500);
    }
}
