import { sentryVitePlugin } from '@sentry/vite-plugin'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

import { inProduction, inStaging, inCI } from './src/config'

// eslint-disable-next-line no-nested-ternary
const ciBase = '/'
const developmentBase = '/'
const stagingBase = '/gptwrapper'
const productionBase = '/chat'

let base = developmentBase

if (inStaging) {
  base = stagingBase
}

if (inProduction) {
  base = productionBase
}

if (inCI) {
  base = ciBase
}

// with this undefined is not string 'undefined' when testing.
const defineEnv = (name: string): string => {
  const value = process.env[name]
  return value === undefined ? 'undefined' : JSON.stringify(value)
}

export default defineConfig({
  test: {
    setupFiles: ['./src/test/setup.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'client',
          include: ['src/client/**/*.test.{ts,tsx}'],
          environment: 'happy-dom',
        },
      },
      {
        extends: true,
        test: {
          name: 'server',
          include: ['src/server/**/*.test.ts', 'src/shared/**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
  plugins: [
    react({
      babel: {
        plugins: [
          // other Babel plugins
          [
            '@locator/babel-jsx/dist',
            {
              env: 'development',
            },
          ],
        ],
      },
    }),
    sentryVitePlugin({
      org: 'sentry',
      project: 'currechat-frontend',
      url: 'https://toska.it.helsinki.fi/',
      telemetry: false,
      bundleSizeOptimizations: {
        excludeDebugStatements: true,
      },
    }),
  ],
  base,
  build: {
    // TODO: update dependencies, so vite can be updated to use OXC as minifier. esbuild is deprecated and crashes build
    // minify: inCI ? false : 'esbuild',
    minify: false,
    sourcemap: true,
  },
  server: {
    proxy: {
      '/api/': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        secure: false,
        // The chat WebSocket (/api/ai/v4/ws)
        ws: true,
      },
    },
    watch: {
      usePolling: true,
    },
    host: true,
    strictPort: true,
    port: 3000,
  },
  // Only expose the env vars the client bundle actually reads (via src/config.ts).
  // Passing the whole `process.env` bakes every build-time secret (tokens, PATH, …)
  // into the client-side JS, which is a security leak.
  define: {
    'process.env.NODE_ENV': defineEnv('NODE_ENV'),
    'process.env.STAGING': defineEnv('STAGING'),
    'process.env.CI': defineEnv('CI'),
    'process.env.REACT_APP_GIT_SHA': defineEnv('REACT_APP_GIT_SHA'),
    'process.env.PUBLIC_URL': defineEnv('PUBLIC_URL'),
    'process.env.DEFAULT_TOKEN_LIMIT': defineEnv('DEFAULT_TOKEN_LIMIT'),
    'process.env.DEFAULT_MODEL': defineEnv('DEFAULT_MODEL'),
  },
  resolve: {
    alias: {
      '@shared': '/src/shared',
      '@config': '/src/config.ts',
      src: '/src',
    },
  },
})
