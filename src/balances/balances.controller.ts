import { Controller, Get, Post, Query } from '@nestjs/common';

import { CurrentUser } from '../auth/current-user.decorator.js';
import { UserRoles, type AuthenticatedUser } from '../auth/authenticated-request.js';
import { Roles } from '../auth/roles.decorator.js';
import { ListBalancesQueryDto } from './dto/list-balances-query.dto.js';
import { BalancesService } from './balances.service.js';

@Controller('balances')
export class BalancesController {
  public constructor(private readonly balancesService: BalancesService) {}

  @Roles(UserRoles.Employee)
  @Get()
  public listBalances(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListBalancesQueryDto,
  ) {
    return {
      items: this.balancesService.listBalances(user, query),
    };
  }

  @Roles(UserRoles.Employee)
  @Post('sync')
  public syncBalances(@CurrentUser() user: AuthenticatedUser) {
    return this.balancesService.syncBalances(user);
  }
}
