export const UserRoles = {
  Employee: 'employee',
  Manager: 'manager',
  Admin: 'admin',
} as const;

export type UserRole = (typeof UserRoles)[keyof typeof UserRoles];

export interface AuthenticatedUser {
  userId: string;
  roles: UserRole[];
}

export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  authUser?: AuthenticatedUser;
}

export function isUserRole(value: string): value is UserRole {
  return (
    value === UserRoles.Employee ||
    value === UserRoles.Manager ||
    value === UserRoles.Admin
  );
}
