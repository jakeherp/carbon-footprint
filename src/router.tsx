import { QueryClient } from '@tanstack/react-query'
import { createRouter } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  const queryClient = new QueryClient({
    defaultOptions: {
      // Upstream data changes at most every half-hour, and Climatiq's free tier has a monthly quota
      queries: { staleTime: 5 * 60_000, retry: 1, refetchOnWindowFocus: false },
    },
  })
  const router = createRouter({ routeTree, context: { queryClient }, scrollRestoration: true, defaultPreload: 'intent' })
  // Provides the QueryClient to the app (and would hydrate any queries prefetched on the server)
  setupRouterSsrQueryIntegration({ router, queryClient })
  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
