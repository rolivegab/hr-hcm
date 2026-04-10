import { z } from 'zod';

export const upsertManagerAssignmentSchema = z.object({
  managerId: z.string().trim().min(1, 'managerId is required.'),
  employeeId: z.string().trim().min(1, 'employeeId is required.'),
  locationId: z.string().trim().min(1, 'locationId is required.'),
});

export class UpsertManagerAssignmentDto {
  public static readonly schema = upsertManagerAssignmentSchema;

  public managerId!: string;
  public employeeId!: string;
  public locationId!: string;
}
