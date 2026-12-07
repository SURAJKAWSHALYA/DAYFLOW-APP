import { PrismaService } from '../src/prisma/prisma.service';
import { DemoService } from '../src/demo/demo.service';
import { AuthService } from '../src/auth/auth.service';

async function main() {
  const args = process.argv.slice(2);
  const prisma = new PrismaService();
  await prisma.$connect();

  try {
    const demoService = new DemoService(prisma, {} as AuthService);
    demoService.assertDemoEnabled();

    if (args.includes('--reset')) {
      const res = await demoService.resetDemoData();
      console.log('Demo data reset:', JSON.stringify(res, null, 2));
      return;
    }

    if (args.includes('--regenerate')) {
      const res = await demoService.regenerateDemoData();
      console.log('Demo data regenerated:', JSON.stringify(res, null, 2));
      return;
    }

    const res = await demoService.seedDemoData();
    console.log(
      res.alreadySeeded
        ? 'Demo data already seeded (idempotent no-op):'
        : 'Demo data seeded successfully:',
      JSON.stringify(res, null, 2),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Demo seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
