import assert from "node:assert/strict"
import test from "node:test"

import tui from "../src/tui.ts"

interface Command {
  readonly id?: string
  readonly run: (input?: string, event?: unknown) => void | false | Promise<void>
}

interface InboxEnqueuedEvent {
  data: {
    sessionID: string
    item:
      | {
          type: "synthetic"
          payload: { text: string; description?: string; metadata?: Record<string, unknown> }
        }
      | { type: "user"; payload: { text: string } }
  }
}

test("resolves the RPC client per call and syncs an uncached session", async () => {
  const toasts: Array<{ message: string; sessionID?: string }> = []
  const synced: string[] = []
  let rpcCalls = 0
  let cached: { location: { directory: string } } | undefined
  let createLayer: (() => { commands?: readonly Command[] }) | undefined

  const context = {
    options: { commandSurface: "tui" },
    location: { directory: "/local" },
    client: {
      rpc() {
        rpcCalls += 1
        const version = rpcCalls
        return {
          async status(
            _input: { sessionID: string },
            options: { location: { directory: string } },
          ) {
            return { text: `client ${version} ${options.location.directory}` }
          },
          async enable() {
            return { text: "enabled" }
          },
        }
      },
    },
    data: {
      session: {
        get() {
          return cached
        },
        async sync(sessionID: string) {
          synced.push(sessionID)
          cached = { location: { directory: "/remote" } }
        },
      },
      location: {
        default() {
          return { directory: "/default" }
        },
      },
    },
    ui: {
      router: {
        current() {
          return { type: "session", sessionID: "ses_tui" }
        },
      },
      toast: {
        show(toast: { message: string; sessionID?: string }) {
          toasts.push(toast)
        },
      },
    },
    keymap: {
      layer(factory: () => { commands?: readonly Command[] }) {
        createLayer = factory
      },
    },
  }

  await tui.setup(context as never)

  const commands = createLayer?.().commands ?? []
  const status = commands.find((command) => command.id === "retitle.status")
  assert.ok(status)
  await status.run()
  await status.run()

  assert.equal(rpcCalls, 2, "the client is resolved for each call")
  assert.deepEqual(synced, ["ses_tui"], "the session is synced once before choosing a location")
  assert.deepEqual(
    toasts.map((toast) => toast.message),
    ["client 1 /remote", "client 2 /remote"],
  )
  assert.ok(toasts.every((toast) => toast.sessionID === "ses_tui"))
})

test("auto surface toasts server notices without registering slash commands", async () => {
  let layerCalls = 0
  let subscribed: string | undefined
  let unsubscribed = false
  let handler: ((event: InboxEnqueuedEvent) => void) | undefined
  const toasts: Array<{ title?: string; message: string; sessionID?: string }> = []

  const context = {
    data: {
      on(type: string, callback: (event: InboxEnqueuedEvent) => void) {
        subscribed = type
        handler = callback
        return () => {
          unsubscribed = true
        }
      },
    },
    keymap: {
      layer() {
        layerCalls += 1
      },
    },
    ui: {
      toast: {
        show(toast: { title?: string; message: string; sessionID?: string }) {
          toasts.push(toast)
        },
      },
    },
  }

  const cleanup = await tui.setup(context as never)

  assert.equal(layerCalls, 0, "the server half owns both slash commands in auto mode")
  assert.equal(subscribed, "session.inbox.enqueued")

  handler?.({
    data: {
      sessionID: "ses_auto",
      item: {
        type: "synthetic",
        payload: {
          text: "Title origin: auto (default)",
          metadata: { source: "opencode-retitle" },
        },
      },
    },
  })
  handler?.({
    data: {
      sessionID: "ses_auto",
      item: {
        type: "synthetic",
        payload: { text: "Other plugin", metadata: { source: "other" } },
      },
    },
  })
  handler?.({
    data: {
      sessionID: "ses_auto",
      item: {
        type: "user",
        payload: { text: "Title origin: not a notice" },
      },
    },
  })

  assert.deepEqual(toasts, [
    {
      title: "opencode-retitle",
      message: "Title origin: auto (default)",
      sessionID: "ses_auto",
    },
  ])
  assert.equal(typeof cleanup, "function")
  cleanup?.()
  assert.equal(unsubscribed, true)
})

test("the server command surface leaves the TUI keymap untouched", async () => {
  let layerCalls = 0
  const context = {
    options: { commandSurface: "server" },
    keymap: {
      layer() {
        layerCalls += 1
      },
    },
  }

  await tui.setup(context as never)

  assert.equal(layerCalls, 0, "the server half owns both slash commands in server mode")
})
