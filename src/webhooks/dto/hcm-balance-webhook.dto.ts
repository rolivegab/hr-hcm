import { z } from 'zod';

export const hcmBalanceWebhookEventSchema = z.object({
  employeeId: z.string().trim().min(1, 'employeeId is required.'),
  employeeName: z.string().trim().min(1, 'employeeName is required.'),
  locationId: z.string().trim().min(1, 'locationId is required.'),
  locationName: z.string().trim().min(1, 'locationName is required.'),
  balance: z.coerce.number().min(0, 'balance must be greater than or equal to 0.'),
  updatedAt: z.iso.datetime(),
  sourceVersion: z.coerce.number().int().positive(),
});

export const hcmBalanceWebhookDtoSchema = z.object({
  events: z.array(hcmBalanceWebhookEventSchema).min(1, 'events must contain at least one item.'),
});

export class HcmBalanceWebhookEventDto {
  public static readonly schema = hcmBalanceWebhookEventSchema;

  public employeeId!: string;
  public employeeName!: string;
  public locationId!: string;
  public locationName!: string;
  public balance!: number;
  public updatedAt!: string;
  public sourceVersion!: number;
}

export class HcmBalanceWebhookDto {
  public static readonly schema = hcmBalanceWebhookDtoSchema;

  public events!: HcmBalanceWebhookEventDto[];
}
