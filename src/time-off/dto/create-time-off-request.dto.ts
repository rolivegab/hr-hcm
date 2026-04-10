import { z } from 'zod';

import { booleanFromUnknown } from '../../shared/zod-validation.js';

export const createTimeOffRequestSchema = z.object({
  employeeId: z.string().trim().min(1, 'employeeId is required.'),
  locationId: z.string().trim().min(1, 'locationId is required.'),
  amount: z.coerce
    .number()
    .positive('amount must be greater than 0.'),
  validateWithHcm: booleanFromUnknown().optional(),
});

export class CreateTimeOffRequestDto {
  public static readonly schema = createTimeOffRequestSchema;

  public employeeId!: string;
  public locationId!: string;
  public amount!: number;
  public validateWithHcm?: boolean;
}
