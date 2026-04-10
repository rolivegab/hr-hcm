import { z } from 'zod';

export const mockHcmMutationSchema = z.object({
  employeeId: z.string().trim().min(1, 'employeeId is required.'),
  locationId: z.string().trim().min(1, 'locationId is required.'),
  amount: z.coerce
    .number()
    .positive('amount must be greater than 0.'),
  requestId: z.string().trim().min(1, 'requestId is required.'),
});

export class MockHcmMutationDto {
  public static readonly schema = mockHcmMutationSchema;

  public employeeId!: string;
  public locationId!: string;
  public amount!: number;
  public requestId!: string;
}
