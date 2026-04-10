import { z } from 'zod';

export const createHcmWebhookSubscriptionRequestSchema = z.object({
  callbackUrl: z.url(),
  eventTypes: z.array(z.string().trim().min(1)).min(1),
});

export class CreateHcmWebhookSubscriptionRequestDto {
  public static readonly schema = createHcmWebhookSubscriptionRequestSchema;

  public callbackUrl!: string;
  public eventTypes!: string[];
}
