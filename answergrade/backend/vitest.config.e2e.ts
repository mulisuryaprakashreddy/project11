import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // One file at a time. Each file boots a whole app on the shared database, and an app that starts puts
    // back every exam and sheet that was being read: side by side, one file would undo the other's work.
    fileParallelism: false,
  },
});
