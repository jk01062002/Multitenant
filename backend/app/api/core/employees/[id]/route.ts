/**
 * CORE API - Employee Operations (Individual)
 * Route: /api/core/employees/[id]
 */

import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { hrms } from '@/lib/supabase';
import { getUserTenantScope } from '@/middleware/tenantFilter';
import { getUserIdFromToken } from '@/lib/jwt';
import { AuditService } from '@/lib/services/AuditService';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);

        const scope = await getUserTenantScope(userId);
        const { id } = params;

        const { data: employee } = await hrms.employees().select('*').eq('id', id).single();
        if (!employee) return errorResponse('NOT_FOUND', 'Employee not found', 404);

        if (scope.roleLevel < 4 && (scope.companyId !== (employee as any).company_id)) {
            return errorResponse('FORBIDDEN', 'Permission Denied', 403);
        }

        const updates = await req.json();
        delete updates.company_id;

        const { data, error } = await hrms.employees()
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) throw new Error(error.message);

        await AuditService.logAction({
            userId,
            action: 'UPDATE',
            tableName: 'employees',
            recordId: id,
            oldData: employee,
            newData: data,
            companyId: (employee as any).company_id,
            ipAddress: AuditService.getIP(req)
        } as any);

        return successResponse(data, 'Employee updated successfully');

    } catch (error: any) {
        return errorResponse('INTERNAL_ERROR', error.message);
    }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
    try {
        const userId = await getUserIdFromToken(req);
        if (!userId) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);

        const scope = await getUserTenantScope(userId);
        const { id } = params;

        const url = new URL(req.url);
        const reason = url.searchParams.get('reason') || 'Administrative termination';

        const { data: employee } = await hrms.employees().select('*').eq('id', id).single();
        if (!employee) return errorResponse('NOT_FOUND', 'Employee not found', 404);

        if (scope.roleLevel < 4 && (scope.companyId !== (employee as any).company_id)) {
            return errorResponse('FORBIDDEN', 'Permission Denied', 403);
        }

        const { error } = await hrms.employees()
            .update({
                is_active: false,
                deleted_at: new Date().toISOString(),
                deleted_by: userId,
                delete_reason: reason
            })
            .eq('id', id);

        if (error) throw new Error(error.message);

        await AuditService.logAction({
            userId,
            action: 'DELETE',
            tableName: 'employees',
            schemaName: 'hrms',
            recordId: id,
            oldData: employee,
            newData: { delete_reason: reason, is_active: false, deleted_at: new Date().toISOString() },
            companyId: (employee as any).company_id,
            ipAddress: AuditService.getIP(req),
            userAgent: req.headers.get('user-agent') || 'unknown'
        });

        return successResponse(null, 'Employee record archived');

    } catch (error: any) {
        return errorResponse('INTERNAL_ERROR', error.message);
    }
}
