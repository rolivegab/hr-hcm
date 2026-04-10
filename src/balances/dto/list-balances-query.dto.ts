import { IsOptional, IsString } from 'class-validator';

export class ListBalancesQueryDto {
  @IsOptional()
  @IsString()
  public employeeId?: string;

  @IsOptional()
  @IsString()
  public locationId?: string;
}
