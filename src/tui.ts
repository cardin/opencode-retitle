import { Plugin } from "@opencode/plugin/tui"

import { loadConfig } from "./config.ts"
import { NOTICE_SOURCE, Retitle, type RetitleTextResult } from "./rpc.ts"

type Location = NonNullable<Plugin.Context["location"]>

interface RetitleClient {
  status(
    input: { sessionID: string },
    options: { location: Location },
  ): Promise<RetitleTextResult>
  enable(
    input: { sessionID: string },
    options: { location: Location },
  ): Promise<RetitleTextResult>
}

/**
 * TUI half. In the default "auto" surface the commands live on the server and
 * this half turns their notices into toasts. In the legacy "tui" surface the
 * commands live here and report over RPC. Neither path schedules a model run.
 */
export default Plugin.define({
  id: "opencode-retitle.tui",
  setup(context) {
    const config = loadConfig({ options: context.options })

    // The server half registers the commands for every client in auto and
    // server mode. In auto mode the TUI adds its own feedback by turning those
    // notices into toasts; registering slash commands too would duplicate
    // every entry. In server mode the notice is the only output.
    if (config.commandSurface === "server") return
    if (config.commandSurface === "auto") {
      // The server command posts its report through ctx.session.synthetic, which
      // OpenCode admits as a synthetic inbox item and publishes as session.inbox.enqueued.
      return context.data.on("session.inbox.enqueued", (event) => {
        const item = event.data.item
        if (item.type !== "synthetic") return
        if (item.payload.metadata?.source !== NOTICE_SOURCE) return
        context.ui.toast.show({
          title: "opencode-retitle",
          message: item.payload.text,
          sessionID: event.data.sessionID,
        })
      })
    }

    // "tui" is the legacy surface: commands live here and report over RPC, so
    // clients that only know server commands cannot run them.
    // Resolve the RPC client per call: a TUI can reconnect or switch servers
    // while this plugin instance stays loaded.
    const retitleClient = (): RetitleClient =>
      context.client.rpc(Retitle) as unknown as RetitleClient

    const toast = (message: string, sessionID?: string): void => {
      context.ui.toast.show({
        title: "opencode-retitle",
        message,
        ...(sessionID === undefined ? {} : { sessionID }),
      })
    }

    const currentSession = (): string | undefined => {
      const route = context.ui.router.current()
      return route.type === "session" ? route.sessionID : undefined
    }

    // A TUI can have several locations open, and a remote server has its own.
    // Send the session's location with every RPC so the call reaches the plugin
    // instance that owns this session instead of the default location's instance.
    // The session cache may not have this session yet; sync it first.
    const currentLocation = async (sessionID: string): Promise<Location> => {
      let session = context.data.session.get(sessionID)
      if (!session) {
        await context.data.session.sync(sessionID)
        session = context.data.session.get(sessionID)
      }
      return session?.location ?? context.location ?? context.data.location.default()
    }

    const run = async (
      label: string,
      call: (sessionID: string) => Promise<RetitleTextResult>,
    ): Promise<void> => {
      const sessionID = currentSession()
      if (!sessionID) {
        toast("No active session.")
        return
      }
      try {
        const result = await call(sessionID)
        toast(result.text, sessionID)
      } catch (error) {
        toast(
          `${label} failed: ${error instanceof Error ? error.message : String(error)}`,
          sessionID,
        )
      }
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "retitle.status",
          title: "Retitle: show title status",
          description: "Report whether this session's title was renamed manually",
          group: "Retitle",
          slash: { name: "retitle-status" },
          run: () =>
            run("Status", async (sessionID) =>
              retitleClient().status(
                { sessionID },
                { location: await currentLocation(sessionID) },
              ),
            ),
        },
        {
          id: "retitle.enable",
          title: "Retitle: re-enable retitling",
          description: "Clear a manual-rename pause and retitle this session now",
          group: "Retitle",
          slash: { name: "retitle-enable" },
          run: () =>
            run("Enable", async (sessionID) =>
              retitleClient().enable(
                { sessionID },
                { location: await currentLocation(sessionID) },
              ),
            ),
        },
      ],
    }))
  },
})
