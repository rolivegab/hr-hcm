import { Controller, Get, Post, Query } from '@nestjs/common';

import { CurrentEmployeeId } from '../auth/current-employee-id.decorator.js';
import { ListBalancesQueryDto } from './dto/list-balances-query.dto.js';
import { BalancesService } from './balances.service.js';

@Controller('balances')
export class BalancesController {
  public constructor(private readonly balancesService: BalancesService) {}

  @Get()
  public listBalances(
    @CurrentEmployeeId() employeeId: string,
    @Query() query: ListBalancesQueryDto,
  ) {
    return {
      items: this.balancesService.listBalances(employeeId, query),
    };
  }

  @Post('sync')
  public syncBalances(@CurrentEmployeeId() employeeId: string) {
    return this.balancesService.syncBalances(employeeId);
  }
}
