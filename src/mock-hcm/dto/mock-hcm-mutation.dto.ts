import { Type } from 'class-transformer';
import { IsNotEmpty, IsNumber, IsString, Min } from 'class-validator';

export class MockHcmMutationDto {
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

  @IsString()
  @IsNotEmpty()
  public requestId!: string;
}
