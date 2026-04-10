import { Type } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CreateTimeOffRequestDto {
  @IsString()
  @IsNotEmpty()
  public employeeId!: string;

  @IsString()
  @IsNotEmpty()
  public locationId!: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.01)
  public amount!: number;

  @IsOptional()
  @IsBoolean()
  public validateWithHcm?: boolean;
}
