import { BadRequestException, Controller, Headers, Post } from '@nestjs/common';

import { UserRoles } from '../auth/authenticated-request.js';
import { Roles } from '../auth/roles.decorator.js';

import { HcmSubscriptionsService } from './hcm-subscriptions.service.js';

@Controller('integrations/hcm')
export class HcmIntegrationsController {
  public constructor(
    private readonly hcmSubscriptionsService: HcmSubscriptionsService,
  ) {}

  @Roles(UserRoles.Admin)
  @Post('webhook-subscriptions')
  public createWebhookSubscription(
    @Headers('host') host: string | undefined,
    @Headers('x-forwarded-proto') forwardedProto: string | undefined,
  ) {
    if (!host) {
      throw new BadRequestException('Host header is required.');
    }

    const protocol = forwardedProto?.split(',')[0]?.trim() || 'http';
    const callbackUrl = `${protocol}://${host}/webhooks/hcm/balances`;

    return this.hcmSubscriptionsService.subscribeToBalanceWebhooks(callbackUrl);
  }
}
