import { Body, Controller, Post } from '@nestjs/common';

import { Public } from '../auth/public.decorator.js';
import { BalancesService } from '../balances/balances.service.js';
import { HcmBalanceWebhookDto } from './dto/hcm-balance-webhook.dto.js';

@Controller('webhooks/hcm')
export class HcmWebhooksController {
  public constructor(private readonly balancesService: BalancesService) {}

  @Public()
  @Post('balances')
  public receiveBalanceWebhook(@Body() body: HcmBalanceWebhookDto) {
    return this.balancesService.applyHcmBalanceWebhook(body.events);
  }
}
