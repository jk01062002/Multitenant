/**
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * MULTI-TENANT SECURITY MIDDLEWARE
 * Durkkas Innovations Private Limited
 * Enterprise-Grade | High Security | Production-Ready
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * 
 * PURPOSE:
 * Automatic data isolation for multi-tenant SaaS platform
 * 
 * SECURITY MODEL:
 * - PLATFORM_ADMIN (Level 5): Access ALL companies
 * - COMPANY_ADMIN (Level 4): Access ONLY their assigned company
 * - Others: Access based on company/branch assignment
 * 
 * USAGE:
 * ```typescript
 * let query = supabase.from('employees').select('*');
 * query = await applyTenantFilter(userId, query);
 * const { data } = await query;
 * ```
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 */

import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface TenantScope {
    userId: number;
    roleLevel: number;
    roleName: string;
    roleType: string;
    companyId: number | null;
    branchId: number | null;
}

export interface TenantFilterOptions {
    companyColumn?: string;  // Default: 'company_id'
    branchColumn?: string;   // Default: 'branch_id'
    isTableBranches?: boolean; // If true, filter 'id' by branchId for non-platform users
    skipFilter?: boolean;    // Dangerous! Use only for global tables
    logAccess?: boolean;     // Log access for audit
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CORE FUNCTIONS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Get user's tenant scope (company, role level, etc.)
 * 
 * @param userId - User ID from JWT token
 * @returns Tenant scope information
 * @throws Error if user has no valid role assignment
 */
// Refactored to use direct query instead of RPC to avoid schema/path issues
// Refactored to use direct query instead of RPC to avoid schema/path issues
export async function getUserTenantScope(userId: number): Promise<TenantScope> {
    // Rerunning the logic with the correct schema accessor
    try {
        // 1. Get User Roles
        const { data: userRoles, error: rolesError } = await supabase
            .schema('app_auth')
            .from('user_roles')
            .select(`
                company_id,
                branch_id,
                role_id
            `)
            .eq('user_id', userId)
            .eq('is_active', true);

        if (rolesError) throw rolesError;

        if (!userRoles || userRoles.length === 0) {
            logger.warn('[TenantFilter] User has no active role assignment', { userId });
            throw new Error('User has no active role assignment.');
        }

        // 2. Get Role Details for all assigned roles
        const roleIds = userRoles.map(ur => ur.role_id);
        const { data: roles, error: roleDefError } = await supabase
            .schema('app_auth')
            .from('roles')
            .select('id, name, level, role_type')
            .in('id', roleIds);

        if (roleDefError) throw roleDefError;

        // 3. Merge and find highest level
        const combined = userRoles.map(ur => {
            const role = roles?.find(r => r.id === ur.role_id);
            return {
                ...ur,
                role_level: role?.level || 0,
                role_name: role?.name || 'Unknown',
                role_type: role?.role_type || 'Custom'
            };
        }).sort((a, b) => b.role_level - a.role_level); // Descending order

        const highestRole = combined[0];

        const tenantScope: TenantScope = {
            userId,
            roleLevel: highestRole.role_level,
            roleName: highestRole.role_name,
            roleType: highestRole.role_type,
            companyId: highestRole.company_id,
            branchId: highestRole.branch_id
        };

        return tenantScope;

    } catch (error: any) {
        logger.error('[TenantFilter] Error in getUserTenantScope', {
            userId,
            error: error.message
        });
        throw new Error(`Failed to get tenant scope: ${error.message}`);
    }
}

/**
 * Apply multi-tenant filter to a Supabase query
 * 
 * SECURITY: This is the CORE security function for data isolation
 * 
 * @param userId - User ID from JWT token
 * @param query - Supabase query builder
 * @param options - Filter options
 * @returns Filtered query
 * 
 * @example
 * ```typescript
 * // Basic usage
 * let query = supabase.from('employees').select('*');
 * query = await applyTenantFilter(userId, query);
 * 
 * // Custom column name
 * query = await applyTenantFilter(userId, query, {
 *   companyColumn: 'organization_id'
 * });
 * 
 * // Skip filter for global tables (USE WITH EXTREME CAUTION!)
 * query = await applyTenantFilter(userId, query, {
 *   skipFilter: true  // Only for countries, currencies, etc.
 * });
 * ```
 */
export async function applyTenantFilter(
    userId: number,
    query: any,
    options: TenantFilterOptions = {}
): Promise<any> {
    const {
        companyColumn = 'company_id',
        branchColumn = 'branch_id',
        isTableBranches = false,
        skipFilter = false,
        logAccess = true
    } = options;

    // Skip filter if explicitly requested (for global tables like countries)
    if (skipFilter) {
        logger.warn('[TenantFilter] Filter skipped (skipFilter=true)', {
            userId,
            warning: 'Ensure this is for global data only!'
        });
        return query;
    }

    try {
        // Get user's tenant scope
        const scope = await getUserTenantScope(userId);

        // PLATFORM_ADMIN (Level 5+): No filter - can see ALL companies
        if (scope.roleLevel >= 5) {
            logger.info('[TenantFilter] Platform Admin - No filter applied', {
                userId,
                roleName: scope.roleName,
                roleLevel: scope.roleLevel
            });

            // Log access for audit (platform admin accessing all data)
            if (logAccess) {
                await logTenantAccess(userId, scope, null, 'PLATFORM_ACCESS');
            }

            return query;
        }

        // COMPANY_ADMIN & Others: Apply company filter
        if (scope.companyId === null) {
            // This should NEVER happen due to database constraint
            // But we check anyway for defense in depth
            logger.error('[TenantFilter] SECURITY VIOLATION: Non-platform user with NULL company_id', {
                userId,
                roleName: scope.roleName,
                roleLevel: scope.roleLevel
            });

            throw new Error(`SECURITY ERROR: User ${userId} has no company assignment.`);
        }

        // 1. Apply Company Filter (Fundamental isolation)
        query = query.eq(companyColumn, scope.companyId);

        // 2. Apply Branch Filter (Granular isolation for Level < 4)
        // If user has a specific branch assignment and is NOT a Company Admin
        if (scope.roleLevel < 4 && scope.branchId) {
            if (isTableBranches) {
                // If we are querying the branches table itself, the 'id' must be the user's branch
                logger.debug('[TenantFilter] Applying branch self-filter (id)', { userId, branchId: scope.branchId });
                query = query.eq('id', scope.branchId);
            } else {
                // For other tables, filter by the branch column (if it exists in the query)
                // Note: We assume the table has the branch column if it's not a global table.
                // Designations don't have branch_id, so we might need to skip for them or handle it.
                // For now, only apply if branchColumn is not specifically disabled.
                if (branchColumn) {
                    logger.debug('[TenantFilter] Applying branch filter', { userId, branchId: scope.branchId, branchColumn });
                    query = query.eq(branchColumn, scope.branchId);
                }
            }
        }

        // Log access for audit
        if (logAccess) {
            await logTenantAccess(userId, scope, scope.companyId, 'TENANT_ACCESS');
        }

        return query;

    } catch (error: any) {
        logger.error('[TenantFilter] Error applying tenant filter', {
            userId,
            error: error.message,
            stack: error.stack
        });
        throw error;
    }
}

/**
 * Check if user can access a specific company
 * 
 * @param userId - User ID
 * @param companyId - Company ID to check
 * @returns true if user can access, false otherwise
 */
export async function canAccessCompany(
    userId: number,
    companyId: number
): Promise<boolean> {
    try {
        const scope = await getUserTenantScope(userId);

        // Platform Admin (Level 5+): Can access ALL companies
        if (scope.roleLevel >= 5) {
            return true;
        }

        // Company Admin (Level 4): Can only access their assigned company
        if (scope.roleLevel === 4) {
            return scope.companyId === companyId;
        }

        // Others: Check company assignment
        return scope.companyId === companyId;

    } catch (error: any) {
        logger.error('[TenantFilter] Exception in canAccessCompany', {
            userId,
            companyId,
            error: error.message
        });
        return false;
    }
}

/**
 * Validate company access and throw error if denied
 * Use this in API routes that accept company_id as parameter
 * 
 * @param userId - User ID
 * @param companyId - Company ID to validate
 * @throws Error if access is denied
 * 
 * @example
 * ```typescript
 * // In API route
 * const { company_id } = await req.json();
 * await validateCompanyAccess(userId, company_id);
 * // If we reach here, access is granted
 * ```
 */
export async function validateCompanyAccess(
    userId: number,
    companyId: number
): Promise<void> {
    const hasAccess = await canAccessCompany(userId, companyId);

    if (!hasAccess) {
        const scope = await getUserTenantScope(userId);

        logger.warn('[TenantFilter] SECURITY: Company access denied', {
            userId,
            requestedCompanyId: companyId,
            userCompanyId: scope.companyId,
            roleName: scope.roleName
        });

        throw new Error(
            `Access Denied: You do not have permission to access company ${companyId}. ` +
            `Your access is restricted to company ${scope.companyId || 'None'}.`
        );
    }
}

/**
 * Get list of companies user can access
 * 
 * @param userId - User ID
 * @returns Array of company IDs
 */
export async function getUserAccessibleCompanies(
    userId: number
): Promise<number[]> {
    try {
        const scope = await getUserTenantScope(userId);

        // Platform Admin: Get all active companies
        if (scope.roleLevel >= 5) {
            const { data, error } = await supabase
                .from('companies')
                .select('id')
                .eq('is_active', true);

            if (error) {
                logger.error('[TenantFilter] Error fetching companies', { error: error.message });
                return [];
            }

            return (data as any)?.map((c: any) => c.id) || [];
        }

        // Company Admin & Others: Only their company
        return scope.companyId ? [scope.companyId] : [];

    } catch (error: any) {
        logger.error('[TenantFilter] Error in getUserAccessibleCompanies', {
            userId,
            error: error.message
        });
        return [];
    }
}

/**
 * Auto-assign company_id for INSERT operations
 * 
 * @param userId - User ID
 * @param data - Data object to insert
 * @returns Data with company_id assigned
 * 
 * @example
 * ```typescript
 * let employeeData = { first_name: 'John', last_name: 'Doe' };
 * employeeData = await autoAssignCompany(userId, employeeData);
 * // employeeData now has company_id set
 * ```
 */
export async function autoAssignCompany<T extends Record<string, any>>(
    userId: number,
    data: T
): Promise<T> {
    try {
        const scope = await getUserTenantScope(userId);

        // Platform Admin: Must explicitly specify company_id
        if (scope.roleLevel >= 5) {
            if (!data.company_id) {
                throw new Error(
                    'Platform Admin must explicitly specify company_id when creating records'
                );
            }

            // Validate company exists
            const { data: company, error } = await supabase
                .from('companies')
                .select('id')
                .eq('id', data.company_id)
                .single();

            if (error || !company) {
                throw new Error(`Invalid company_id: ${data.company_id}`);
            }

            return data;
        }

        // Company Admin & Others: Auto-assign their company
        if (scope.companyId) {
            (data as any).company_id = scope.companyId;
            logger.debug('[TenantFilter] Auto-assigned company_id', {
                userId,
                companyId: scope.companyId
            });
            return data;
        }

        throw new Error('User has no company assignment');

    } catch (error: any) {
        logger.error('[TenantFilter] Error in autoAssignCompany', {
            userId,
            error: error.message
        });
        throw error;
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// AUDIT LOGGING
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Log tenant access for audit trail
 * (Internal function - called automatically by applyTenantFilter)
 */
async function logTenantAccess(
    userId: number,
    scope: TenantScope,
    accessedCompanyId: number | null,
    accessType: string
): Promise<void> {
    try {
        await (supabase.from('audit_logs') as any).insert({
            user_id: userId,
            company_id: accessedCompanyId,
            action: accessType,
            resource_type: 'TENANT_ACCESS',
            new_values: {
                role_level: scope.roleLevel,
                role_name: scope.roleName,
                user_company_id: scope.companyId,
                accessed_company_id: accessedCompanyId
            }
        });
    } catch (error: any) {
        // Don't throw - logging failure shouldn't break the request
        logger.error('[TenantFilter] Failed to log tenant access', {
            userId,
            error: error.message
        });
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECURITY NOTES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * 1. NEVER skip tenant filter unless absolutely necessary (global tables only)
 * 2. ALWAYS use applyTenantFilter for company-scoped queries
 * 3. ALWAYS use autoAssignCompany for INSERT operations
 * 4. ALWAYS use validateCompanyAccess when company_id is in request
 * 5. Database constraint ensures COMPANY_ADMIN must have company_id
 * 6. All access is logged for audit trail
 * 7. Platform Admin access is logged separately for monitoring
 */

