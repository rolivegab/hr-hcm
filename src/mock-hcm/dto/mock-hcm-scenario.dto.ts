import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsOptional } from 'class-validator';

import { MockHcmOperations } from '../mock-hcm.types.js';

export class MockHcmScenarioDto {
  @IsOptional()
  @IsArray()
  @IsIn(MockHcmOperations, { each: true })
  public unavailableOperations?: (typeof MockHcmOperations)[number][];

  @IsOptional()
  @IsArray()
  @IsIn(MockHcmOperations, { each: true })
  public invalidResponseOperations?: (typeof MockHcmOperations)[number][];

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  public injectMalformedSnapshotRow?: boolean;
}
