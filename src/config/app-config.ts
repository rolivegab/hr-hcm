export interface AppConfig {
  port: number;
  databasePath: string;
  hcmBaseUrl: string;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export function readAppConfigFromEnv(): AppConfig {
  return {
    port: Number(process.env.PORT ?? '3000'),
    databasePath: process.env.DATABASE_PATH ?? './readyon.sqlite',
    hcmBaseUrl: process.env.HCM_BASE_URL ?? 'http://127.0.0.1:4100',
  };
}
