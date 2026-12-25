import { QueryClient, useQuery, useQueryClient } from "@tanstack/solid-query"
import { createMemo } from "solid-js"

import { account as askAccount, signOut as askSignOut, type SignedIn } from "~/client"

/** An answer that is not the one asked for. `status` is undefined when nothing answered. */
export class Failure extends Error {
  constructor(readonly status: number | undefined) {
    super(`the server answered ${status ?? "nothing"}`)
  }
}

/** Nothing answers, or a proxy says so in the place of the server, or the server says it cannot now. */
export const unreachable = (error: unknown) => !(error instanceof Failure) || error.status === undefined || [502, 503, 504].includes(error.status)
export const signedOut = (error: unknown) => error instanceof Failure && error.status === 401

/** What the generated client gives, or a `Failure`. */
export async function answered<Data>(asked: Promise<{ data?: Data; response?: Response }>): Promise<Data> {
  const { data, response } = await asked
  if (!response?.ok) throw new Failure(response?.status)
  return data as Data
}

export const queries = new QueryClient({
  defaultOptions: {
    queries: {
      // The server is on a private network: a browser that says it is offline may still reach it.
      networkMode: "always",
      retry: (failures, error) => failures < 1 && !(error instanceof Failure && error.status !== undefined),
    },
  },
})

const key = ["account"]

/** Who is signed in, asked again while the page is seen: this is how it learns that the session ended or that the
 *  server is gone, and that it is back, sooner. */
export function useAccount() {
  const client = useQueryClient()
  const asked = useQuery(() => ({
    queryKey: key,
    queryFn: () => answered(askAccount()),
    refetchInterval: (query: { state: { status: string } }) => (query.state.status === "error" ? 5_000 : 30_000),
  }))
  return {
    /** The last answer. It stays while the server is gone. */
    known: createMemo(() => (asked.dataUpdatedAt ? client.getQueryData<SignedIn>(key) : undefined)),
    failure: () => (asked.status === "error" ? asked.error : null),
    again: () => asked.refetch(),
  }
}

/** Ends the session, then asks who is there: nobody. A session that had already ended is no failure. */
export async function signOut() {
  await answered(askSignOut()).catch((error: unknown) => {
    if (!signedOut(error)) throw error
  })
  await queries.resetQueries()
}

/** To the login provider. Waits until the page is left, or brought back by the browser. Nothing tells everywhere that
 *  the person stopped it: after 10 s they can ask again. */
export function signIn() {
  location.assign("/v1/sign-in")
  return new Promise<void>((back) => {
    addEventListener("pageshow", () => back(), { once: true })
    setTimeout(back, 10_000)
  })
}
