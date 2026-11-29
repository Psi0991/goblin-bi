import { loadEnv } from 'vite'
import { resolve } from 'node:path'
import type { Connect, Plugin, ResolvedConfig } from 'vite'
import { localMarketMiddleware } from './local-setup'

export function marketPlugin(): Plugin {
  let config: ResolvedConfig
  function middleware(): Connect.NextHandleFunction {
    const env = loadEnv(config.mode, config.envDir, 'BLIZZARD_')
    return localMarketMiddleware(config.envDir || resolve(config.root, '..'), {
      BLIZZARD_CLIENT_ID: env.BLIZZARD_CLIENT_ID,
      BLIZZARD_CLIENT_SECRET: env.BLIZZARD_CLIENT_SECRET,
    })
  }
  return {
    name: 'goblin-bi-market',
    configResolved(resolved) {
      config = resolved
    },
    configureServer(server) {
      server.middlewares.use(middleware())
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware())
    },
  }
}
