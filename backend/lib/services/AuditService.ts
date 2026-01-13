import { supabaseService } from '@/lib/supabase';
import { SCHEMAS } from '@/config/constants';

/**
 * Service for Security and Audit Logging
 */
export class AuditService {
    /**
     * Helper to get IP from Request
     */
    static getIP(req: any): string {
        const forwarded = req.headers.get('x-forwarded-for');
        if (forwarded) return forwarded.split(',')[0].trim();
        return req.headers.get('x-real-ip') || '127.0.0.1';
    }

    static async logAction(params: {
        userId?: number;
        userEmail?: string;
        action: string;
        tableName: string;
        schemaName?: string;
        recordId?: string;
        oldData?: any;
        newData?: any;
        ipAddress?: string;
        userAgent?: string;
        companyId?: number;
    }) {
        try {
            console.log('🔵 AuditService.logAction called with params:', {
                userId: params.userId,
                action: params.action,
                tableName: params.tableName,
                schemaName: params.schemaName,
                recordId: params.recordId,
                hasOldData: !!params.oldData,
                hasNewData: !!params.newData
            });

            const auditLogData = {
                user_id: params.userId,
                user_email: params.userEmail,
                action: params.action,
                resource_type: params.tableName,
                table_name: params.tableName,
                schema_name: params.schemaName || 'core',
                resource_id: params.recordId ? parseInt(params.recordId.toString()) : null,
                old_values: params.oldData,
                new_values: params.newData,
                ip_address: params.ipAddress,
                user_agent: params.userAgent,
                company_id: params.companyId || null,
                created_at: new Date().toISOString()
            };

            console.log('📝 Prepared audit log data:', JSON.stringify(auditLogData, null, 2));

            const { data, error } = await supabaseService
                .schema(SCHEMAS.AUTH)
                .from('audit_logs')
                .insert(auditLogData)
                .select();

            if (error) {
                console.error('❌ Failed to write audit log - Supabase error:', error);
                console.error('❌ Error details:', JSON.stringify(error, null, 2));
                return;
            }

            console.log('✅ Audit log created successfully:', data);
            return data;
        } catch (err) {
            console.error('❌ Audit logger exception:', err);
            console.error('❌ Exception stack:', err instanceof Error ? err.stack : 'No stack trace');
        }
    }

    /**
     * Record a login attempt
     */
    static async logLogin(params: {
        userId: number;
        email?: string;
        ipAddress?: string;
        userAgent?: string;
        status: 'SUCCESS' | 'FAILED';
        failureReason?: string;
    }) {
        try {
            const { error } = await supabaseService
                .schema(SCHEMAS.AUTH)
                .from('login_history')
                .insert({
                    user_id: params.userId,
                    email: params.email,
                    logged_in_at: new Date().toISOString(),
                    ip_address: params.ipAddress,
                    user_agent: params.userAgent,
                    login_status: params.status,
                    failure_reason: params.failureReason
                });

            if (error) console.error('Failed to write login history:', error);
        } catch (err) {
            console.error('Login history logger error:', err);
        }
    }
}
