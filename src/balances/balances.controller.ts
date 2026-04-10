import { Controller, Get, Post, Query } from '@nestjs/common';

import { ListBalancesQueryDto } from './dto/list-balances-query.dto.js';
import { BalancesService } from './balances.service.js';

@Controller('balances')
export class BalancesController {
  public constructor(private readonly balancesService: BalancesService) {}

  @Get()
  public listBalances(@Query() query: ListBalancesQueryDto) {
    return {
      items: this.balancesService.listBalances(query),
    };
  }

  @Post('sync')
  public syncBalances() {
    return this.balancesService.syncBalances();
  }
}
