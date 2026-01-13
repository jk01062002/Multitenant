
import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/errorHandler';
import { supabase } from '@/lib/supabase';
import { getUserIdFromToken } from '@/lib/jwt';
import { getUserTenantScope } from '@/middleware/tenantFilter';
import bcrypt from 'bcryptjs';

export async function POST(req: NextRequest) {
    let companyId: number | null = null;
    let userId: number | null = null;

    try {
        // 1. Auth Check (Platform Admin Only)
        const requestUserId = await getUserIdFromToken(req);
        if (!requestUserId) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);

        const scope = await getUserTenantScope(requestUserId);
        if (scope.roleLevel < 5) {
            return errorResponse('FORBIDDEN', 'Permission Denied: Only Platform Admin can perform this action', 403);
        }

        // 2. Parse Body
        const body = await req.json();
        const { company, admin } = body;

        if (!company?.name || !company?.code || !admin?.email || !admin?.password) {
            return errorResponse('VALIDATION_ERROR', 'Missing required fields (Company Name, Code, Admin Email, Password)', 400);
        }

        // 3. Create Company with Comprehensive Fields
        const { data: newCompany, error: companyError } = await supabase
            .schema('core')
            .from('companies')
            .insert({
                name: company.name,
                code: company.code,
                legal_name: company.legal_name,
                email: company.email,
                phone: company.phone,
                website: company.website,
                address_line1: company.address_line1,
                address_line2: company.address_line2,
                city: company.city,
                state: company.state,
                country: company.country || 'India',
                postal_code: company.postal_code,
                tax_id: company.tax_id,
                pan_number: company.pan_number,
                registration_number: company.registration_number,
                subscription_plan: company.subscription_plan || 'TRIAL'
            } as any)
            .select()
            .single();

        if (companyError) throw new Error(`Company Creation Failed: ${companyError.message}`);
        companyId = (newCompany as any).id;

        // 4. Create Admin User (In custom auth system)
        const passwordHash = await bcrypt.hash(admin.password, 10);

        const { data: newUser, error: userError } = await supabase
            .schema('app_auth')
            .from('users')
            .insert({
                email: admin.email,
                password_hash: passwordHash,
                first_name: admin.firstName,
                last_name: admin.lastName || 'Admin',
                display_name: `${admin.firstName} ${admin.lastName || ''}`.trim(),
                is_active: true,
                is_verified: true
            } as any)
            .select()
            .single();

        if (userError) {
            // Check for duplicate email
            if (userError.message.includes('unique constraint')) {
                throw new Error('User with this email already exists.');
            }
            throw new Error(`User Creation Failed: ${userError.message}`);
        }
        userId = (newUser as any).id;

        // 5. Assign COMPANY_ADMIN Role
        // First get the Role ID for COMPANY_ADMIN
        const { data: roleData, error: roleError } = await supabase
            .schema('app_auth')
            .from('roles')
            .select('id')
            .eq('name', 'COMPANY_ADMIN')
            .single();

        if (roleError || !roleData) throw new Error('System Error: COMPANY_ADMIN role not found');

        const { error: assignmentError } = await supabase
            .schema('app_auth')
            .from('user_roles')
            .insert({
                user_id: userId,
                role_id: (roleData as any).id,
                company_id: companyId
            } as any);

        if (assignmentError) throw new Error(`Role Assignment Failed: ${assignmentError.message}`);

        return successResponse({
            company: newCompany,
            admin: {
                id: (newUser as any).id,
                email: (newUser as any).email,
                name: (newUser as any).display_name
            }
        }, 'Company and Admin created successfully', 201);

    } catch (error: any) {
        // COMPENSATION logic (Rollback)
        if (userId) {
            await supabase.schema('app_auth').from('users').delete().eq('id', userId);
        }
        if (companyId) {
            await supabase.schema('core').from('companies').delete().eq('id', companyId);
        }

        return errorResponse('TRANSACTION_FAILED', error.message || 'Transaction failed', 500);
    }
}
