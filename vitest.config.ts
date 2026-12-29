import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/{unit,integracion}/**/*.test.ts'], globalSetup: ['tests/preparar.ts'], testTimeout: 20000, hookTimeout: 60000 } });
