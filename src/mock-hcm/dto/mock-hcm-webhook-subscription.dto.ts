import { z } from 'zod';

export const mockHcmWebhookSubscriptionSchema = z.object({
  callbackUrl: z.url(),
  eventTypes: z.array(z.string().trim().min(1)).min(1),
});

export class MockHcmWebhookSubscriptionDto {
  public static readonly schema = mockHcmWebhookSubscriptionSchema;

  public callbackUrl!: string;
  public eventTypes!: string[];
}
