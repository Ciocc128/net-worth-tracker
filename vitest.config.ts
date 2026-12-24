import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { configDefaults, defineConfig } from 'vitest/config'

// Loading modules, not running assertions, is what the suite spends its time on. A file that
// touches no shared state can reuse an already loaded worker (`isolate: false`); the others keep a
// fresh one each. The split is read from the source, so a new test that starts mocking moves to the
// isolated group by itself instead of leaking its mock into the next file.
const TOUCHES_SHARED_STATE = /\bvi\.(?!fn\b|mocked\b)\w+|\bprocess\.env\b|\bglobalThis\b/

// Compiles every component through the React Compiler: about 50 s on its own, so CI runs it apart.
const COMPILER_TEST = '__tests__/reactCompilerCoverage.test.ts'

const isolated = readdirSync(path.resolve(__dirname, '__tests__'), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.test.ts'))
  .map((file) => `__tests__/${file.split(path.sep).join('/')}`)
  .filter((file) => file !== COMPILER_TEST)
  .filter((file) => TOUCHES_SHARED_STATE.test(readFileSync(path.resolve(__dirname, file), 'utf8')))

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'shared',
          include: ['__tests__/**/*.test.ts'],
          exclude: [...configDefaults.exclude, ...isolated, COMPILER_TEST],
          isolate: false,
        },
      },
      { extends: true, test: { name: 'isolated', include: isolated } },
      { extends: true, test: { name: 'compiler', include: [COMPILER_TEST] } },
    ],
  },
})
