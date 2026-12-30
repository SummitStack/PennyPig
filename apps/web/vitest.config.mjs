import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Component tests render JSX without importing React.
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['tests/**/*.test.{js,ts}'],
    environment: 'node',
  },
})
