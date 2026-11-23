export interface Permission { key: string; label: string; reserved: boolean; roomScoped: boolean }
export interface ManagementRole { id: string; code: string; name: string; scopeType: 'ALL_ROOMS' | 'ASSIGNED_ROOMS'; builtin: boolean; version: string; permissions: string[] }
export interface ManagementAccount { id: string; loginName: string; email: string; roleIds: string[]; roomIds: string[]; version: string }
