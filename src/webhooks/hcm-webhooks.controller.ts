import { Body, Controller, Headers, Post, RawBody } from '@nestjs/common';

import { Public } from '../auth/public.decorator.js';
import { BalancesService } from '../balances/balances.service.js';
import { HcmSubscriptionsService } from '../hcm/hcm-subscriptions.service.js';
import { HcmBalanceWebhookDto } from './dto/hcm-balance-webhook.dto.js';

@Controller('webhooks/hcm')
export class HcmWebhooksController {
  public constructor(
    private readonly balancesService: BalancesService,
    private readonly hcmSubscriptionsService: HcmSubscriptionsService,
  ) {}

  @Public()
  @Post('balances')
  public receiveBalanceWebhook(
    @Headers('x-hcm-subscription-id') subscriptionId: string | undefined,
    @Headers('x-hcm-timestamp') timestamp: string | undefined,
    @Headers('x-hcm-signature') signature: string | undefined,
    @RawBody() rawBody: Buffer | undefined,
    @Body() body: HcmBalanceWebhookDto,
  ) {
    this.hcmSubscriptionsService.verifyIncomingWebhook({
      subscriptionId,
      timestamp,
      signatureHeader: signature,
      rawBody: rawBody?.toString('utf8') ?? '',
    });

    return this.balancesService.applyHcmBalanceWebhook(body.events);
  }
}
