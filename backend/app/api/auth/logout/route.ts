import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { invalidateUserCaches } from '@/lib/redis';
import { AuditService } from '@/lib/services/AuditService';

/**
 * AUTH: Logout API
 * Invalidates user session and logs out
 */
export async function POST(req: NextRequest) {
    try {
        const userId = req.headers.get('x-user-id');
        const ipAddress = AuditService.getIP(req);
        const userAgent = req.headers.get('user-agent') || 'unknown';
        if (userId) {
            const uid = parseInt(userId);
            // 1. Invalidate Redis Caches
            await invalidateUserCaches(uid);

            // 2. Log Action
            await AuditService.logAction({
                userId: uid,
                action: 'LOGOUT',
                tableName: 'users',
                recordId: userId,
                ipAddress,
                userAgent
            });
        }

        return successResponse({}, 'Logout successful');
    } catch (error) {
        console.error('Logout error:', error);
        return errorResponse('INTERNAL_SERVER_ERROR', 'Failed to logout', 500);
    }
}
