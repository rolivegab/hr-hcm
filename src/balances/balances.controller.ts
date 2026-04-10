import { Controller, Get, Post, Query } from '@nestjs/common';

import { CurrentUser } from '../auth/current-user.decorator.js';
import { UserRoles, type AuthenticatedUser } from '../auth/authenticated-request.js';
import { Roles } from '../auth/roles.decorator.js';
import { ListBalancesQueryDto } from './dto/list-balances-query.dto.js';
import { SyncBalancesQueryDto } from './dto/sync-balances-query.dto.js';
import { BalancesService } from './balances.service.js';

@Controller('balances')
export class BalancesController {
  public constructor(private readonly balancesService: BalancesService) {}

  @Roles(UserRoles.Employee, UserRoles.Manager)
  @Get()
  public async listBalances(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListBalancesQueryDto,
  ) {
    return {
      items: await this.balancesService.listBalances(user, query),
    };
  }

  @Roles(UserRoles.Admin)
  @Post('sync')
  public syncBalances(@Query() query: SyncBalancesQueryDto) {
    return this.balancesService.syncBalances(query);
  }
}
