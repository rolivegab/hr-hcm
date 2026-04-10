import { Body, Controller, Get, Param, Post } from '@nestjs/common';

import { UpsertMockBalancesDto } from './dto/mock-balance.dto.js';
import { MockHcmMutationDto } from './dto/mock-hcm-mutation.dto.js';
import { MockHcmScenarioDto } from './dto/mock-hcm-scenario.dto.js';
import { MockHcmWebhookSubscriptionDto } from './dto/mock-hcm-webhook-subscription.dto.js';
import { MockHcmService } from './mock-hcm.service.js';

@Controller()
export class MockHcmController {
  public constructor(private readonly mockHcmService: MockHcmService) {}

  @Get('hcm/balances/:employeeId/:locationId')
  public getBalance(
    @Param('employeeId') employeeId: string,
    @Param('locationId') locationId: string,
  ) {
    return this.mockHcmService.getBalance(employeeId, locationId);
  }

  @Post('hcm/time-off/deduct')
  public async deduct(@Body() body: MockHcmMutationDto) {
    return this.mockHcmService.deduct(body);
  }

  @Post('hcm/time-off/restore')
  public async restore(@Body() body: MockHcmMutationDto) {
    return this.mockHcmService.restore(body);
  }

  @Get('hcm/balances/snapshot')
  public snapshot() {
    return this.mockHcmService.snapshot();
  }

  @Post('mock-hcm/admin/reset')
  public reset() {
    return this.mockHcmService.reset();
  }

  @Post('mock-hcm/admin/balances')
  public async upsertBalances(@Body() body: UpsertMockBalancesDto) {
    return {
      items: await this.mockHcmService.upsertBalances(body.balances),
    };
  }

  @Post('mock-hcm/admin/scenario')
  public setScenario(@Body() body: MockHcmScenarioDto) {
    return this.mockHcmService.setScenario(body);
  }

  @Post('hcm/webhooks')
  public createWebhookSubscription(@Body() body: MockHcmWebhookSubscriptionDto) {
    return this.mockHcmService.createWebhookSubscription(body);
  }
}
