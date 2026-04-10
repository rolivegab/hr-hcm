export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  authEmployeeId?: string;
}
