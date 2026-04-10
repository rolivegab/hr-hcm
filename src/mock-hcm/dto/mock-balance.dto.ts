import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class MockBalanceDto {
  @IsString()
  @IsNotEmpty()
  public employeeId!: string;

  @IsString()
  @IsNotEmpty()
  public employeeName!: string;

  @IsString()
  @IsNotEmpty()
  public locationId!: string;

  @IsString()
  @IsNotEmpty()
  public locationName!: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  public balance!: number;

  @IsOptional()
  @IsISO8601()
  public updatedAt?: string;

  @IsOptional()
  @IsString()
  public sourceVersion?: string;
}

export class UpsertMockBalancesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => MockBalanceDto)
  public balances!: MockBalanceDto[];
}
