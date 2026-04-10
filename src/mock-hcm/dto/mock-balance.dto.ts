import { z } from 'zod';

export const mockBalanceSchema = z.object({
  employeeId: z.string().trim().min(1, 'employeeId is required.'),
  employeeName: z.string().trim().min(1, 'employeeName is required.'),
  locationId: z.string().trim().min(1, 'locationId is required.'),
  locationName: z.string().trim().min(1, 'locationName is required.'),
  balance: z.coerce
    .number()
    .min(0, 'balance must be greater than or equal to 0.'),
  updatedAt: z.iso.datetime().optional(),
  sourceVersion: z.coerce.number().int().positive().optional(),
});

export const upsertMockBalancesSchema = z.object({
  balances: z.array(mockBalanceSchema).min(1, 'balances must contain at least one item.'),
});

export class MockBalanceDto {
  public static readonly schema = mockBalanceSchema;

  public employeeId!: string;
  public employeeName!: string;
  public locationId!: string;
  public locationName!: string;
  public balance!: number;
  public updatedAt?: string;
  public sourceVersion?: number;
}

export class UpsertMockBalancesDto {
  public static readonly schema = upsertMockBalancesSchema;

  public balances!: MockBalanceDto[];
}
