import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_BUILTIN_GRACE_MS,
  defaultConfig,
  loadConfig,
  normalizeConfig,
  parseModelRef,
} from "../src/config.ts"

test("normalizeConfig keeps valid settings and drops bad ones", () => {
  assert.deepEqual(
    normalizeConfig({
      turns: 7,
      onCompaction: false,
      onFork: "yes",
      respectManualRename: false,
      lockExistingTitles: false,
      builtinGraceMs: 45000,
      model: " anthropic/claude-sonnet-4-5 ",
      titleMaxLength: 40,
      minPromptLength: 0,
      commandSurface: "server",
      debug: true,
      unknown: 1,
    }),
    {
      turns: 7,
      onCompaction: false,
      respectManualRename: false,
      lockExistingTitles: false,
      builtinGraceMs: 45000,
      model: "anthropic/claude-sonnet-4-5",
      titleMaxLength: 40,
      minPromptLength: 0,
      commandSurface: "server",
      debug: true,
    },
  )
})

test("normalizeConfig accepts only known command surfaces", () => {
  assert.deepEqual(normalizeConfig({ commandSurface: "auto" }), { commandSurface: "auto" })
  assert.deepEqual(normalizeConfig({ commandSurface: "tui" }), { commandSurface: "tui" })
  assert.deepEqual(normalizeConfig({ commandSurface: "server" }), { commandSurface: "server" })
  assert.deepEqual(normalizeConfig({ commandSurface: "extension" }), {})
  assert.equal(loadConfig({ options: { commandSurface: "extension" } }).commandSurface, "auto")
})

test("normalizeConfig accepts an explicit null model", () => {
  assert.deepEqual(normalizeConfig({ model: null }), { model: null })
})

test("the default command surface works in every client", () => {
  assert.equal(defaultConfig.commandSurface, "auto")
})

test("normalizeConfig rejects negative and non-finite numbers", () => {
  assert.deepEqual(
    normalizeConfig({
      turns: -1,
      titleMaxLength: 0,
      minPromptLength: Number.NaN,
      builtinGraceMs: -1,
    }),
    {},
  )
})

test("parseModelRef splits on the first slash", () => {
  assert.deepEqual(parseModelRef("anthropic/claude-sonnet-4-5"), {
    providerID: "anthropic",
    id: "claude-sonnet-4-5",
  })
  assert.deepEqual(parseModelRef("opencode/go/kimi"), { providerID: "opencode", id: "go/kimi" })
  assert.equal(parseModelRef("noslash"), undefined)
  assert.equal(parseModelRef("/id"), undefined)
  assert.equal(parseModelRef("provider/"), undefined)
})

test("parseModelRef splits an inline #variant", () => {
  assert.deepEqual(parseModelRef("openai/gpt-5#high"), {
    providerID: "openai",
    id: "gpt-5",
    variant: "high",
  })
  assert.deepEqual(parseModelRef(" openai/gpt-5#high "), {
    providerID: "openai",
    id: "gpt-5",
    variant: "high",
  })
  // A half-written reference is a typo, not a request for the model default.
  assert.equal(parseModelRef("openai/gpt-5#"), undefined)
  assert.equal(parseModelRef("openai/#high"), undefined)
})

test("loadConfig applies defaults, then plugin options", () => {
  const config = loadConfig({
    options: { turns: 9, onFork: false, titleMaxLength: 12 },
  })

  assert.equal(config.turns, 9)
  assert.equal(config.onFork, false)
  assert.equal(config.titleMaxLength, 12)
  assert.equal(config.onCompaction, defaultConfig.onCompaction)
})

test("loadConfig falls back to defaults with no options", () => {
  assert.deepEqual(loadConfig(), defaultConfig)
})

test("the default built-in attribution window is short because the response refreshes it", () => {
  // The marker is refreshed when the title request's response arrives, so the
  // window only has to cover the rename that follows it, not a slow model call.
  assert.equal(DEFAULT_BUILTIN_GRACE_MS, 2 * 60 * 1000)
  assert.equal(defaultConfig.builtinGraceMs, DEFAULT_BUILTIN_GRACE_MS)
})
