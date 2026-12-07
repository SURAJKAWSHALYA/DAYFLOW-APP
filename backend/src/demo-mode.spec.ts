import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DemoService } from './demo/demo.service';

describe('Demo Mode — Production Guard & Safety', () => {
  it('blocks seeding, reset, and demo login in production unless DAYFLOW_DEMO_MODE=true', async () => {
    const prodConfig = {
      get: jest.fn((key: string) => {
        if (key === 'NODE_ENV') return 'production';
        if (key === 'DAYFLOW_DEMO_MODE') return '';
        return undefined;
      }),
    } as unknown as ConfigService;

    const service = new DemoService({} as any, {} as any, prodConfig);
    expect(service.isDemoModeEnabled()).toBe(false);

    const status = await service.getStatus('demo@dayflow.local');
    expect(status.enabled).toBe(false);
    expect(status.seeded).toBe(false);

    await expect(service.seedDemoData()).rejects.toThrow(ForbiddenException);
    await expect(service.resetDemoData()).rejects.toThrow(ForbiddenException);
    await expect(service.loginDemo()).rejects.toThrow(ForbiddenException);
  });

  it('allows demo mode in development', () => {
    const devConfig = {
      get: jest.fn((key: string) => (key === 'NODE_ENV' ? 'development' : undefined)),
    } as unknown as ConfigService;

    const service = new DemoService({} as any, {} as any, devConfig);
    expect(service.isDemoModeEnabled()).toBe(true);
  });
});
