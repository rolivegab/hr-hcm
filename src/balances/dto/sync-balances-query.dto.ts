import { z } from 'zod';

export const syncBalancesQuerySchema = z.object({
  employeeId: z.string().trim().min(1).optional(),
});

export class SyncBalancesQueryDto {
  public static readonly schema = syncBalancesQuerySchema;

  public employeeId?: string;
}
