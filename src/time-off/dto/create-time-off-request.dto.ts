import { z } from 'zod';

export const createTimeOffRequestSchema = z.object({
  employeeId: z.string().trim().min(1, 'employeeId is required.'),
  locationId: z.string().trim().min(1, 'locationId is required.'),
  amount: z.coerce
    .number()
    .positive('amount must be greater than 0.'),
});

export class CreateTimeOffRequestDto {
  public static readonly schema = createTimeOffRequestSchema;

  public employeeId!: string;
  public locationId!: string;
  public amount!: number;
}
