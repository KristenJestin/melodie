import { QueryClientProvider } from "@tanstack/solid-query"
import { createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/solid-router"
import { createMemo, Match, Switch } from "solid-js"

import { queries, signedOut, unreachable, useAccount } from "~/lib/account"
import { Home } from "~/pages/home"
import { NotFound } from "~/pages/not-found"
import { Failed, SignIn, Starting } from "~/pages/outside"
import { Shell } from "~/shell/shell"

const root = createRootRoute({ component: Shell, notFoundComponent: NotFound })
const home = createRoute({ getParentRoute: () => root, path: "/", component: Home })
const router = createRouter({ routeTree: root.addChildren([home]) })

declare module "@tanstack/solid-router" {
  interface Register {
    router: typeof router
  }
}

type View = "starting" | "out" | "gone" | "failed" | "in"

/** The page itself is served to anybody: here, the server is asked who is there. */
const Door = () => {
  const account = useAccount()
  const view = createMemo<View>((before) => {
    if (account.known()) return "in"
    const failure = account.failure()
    if (failure) return signedOut(failure) ? "out" : unreachable(failure) ? "gone" : "failed"
    // Asked again after a refusal or a failure: what is shown stays until there is an answer.
    return before && before !== "in" ? before : "starting"
  })
  return (
    <Switch>
      <Match when={view() === "starting"}><Starting /></Match>
      <Match when={view() === "out"}><SignIn /></Match>
      <Match when={view() === "gone" || view() === "failed"}><Failed gone={view() === "gone"} again={account.again} /></Match>
      <Match when={view() === "in"}><RouterProvider router={router} /></Match>
    </Switch>
  )
}

export const App = () => (
  <QueryClientProvider client={queries}>
    <Door />
  </QueryClientProvider>
)
