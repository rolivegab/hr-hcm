import { z } from 'zod';

export const listBalancesQuerySchema = z.object({
  employeeId: z.string().trim().min(1).optional(),
  locationId: z.string().trim().min(1).optional(),
});

export class ListBalancesQueryDto {
  public static readonly schema = listBalancesQuerySchema;

  public employeeId?: string;
  public locationId?: string;
}
