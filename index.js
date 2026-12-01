/**
 * Host half of the context-limit reminder bundle.
 *
 * Two jobs, no other side effects:
 *
 * 1. Resolve the reminder thresholds from the row's `config` in
 *    `cordis.patch.yml`, falling back to the bundle's own `config.json` and
 *    then to the built-in defaults.
 * 2. Publish them to the Client half, which cannot read the Loader's config.
 *    The page index gets one inert `<script type="application/json">` data
 *    block through `webServer.tapIndex`; `client.js` reads it from the DOM and
 *    therefore needs no HTTP route, no credential, and no dependency.
 *
 * The plugin writes no session event, makes no model request, and registers
 * nothing model-facing.
 */

import { readFileSync } from 'node:fs'

/** Injected data block marker, matched by `client.js`. */
const DATA_ATTRIBUTE = 'data-dsh-context-limit-reminder'

/** Thresholds used when neither the row config nor `config.json` supplies one. */
const DEFAULTS = { limitTokens: 180000, warnRatio: 0.85 }

/**
 * Accept a positive whole token count.
 * @param value - candidate value from configuration.
 * @returns the rounded count, or undefined when unusable.
 */
function positiveTokens(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined
  return Math.round(value)
}

/**
 * Accept a ratio in (0, 1]: `0.85` warns at 85% of the effective limit.
 * @param value - candidate value from configuration.
 * @returns the ratio, or undefined when unusable.
 */
function boundedRatio(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return value > 0 && value <= 1 ? value : undefined
}

/**
 * Merge configuration sources into one usable threshold pair. Later sources win
 * per field; invalid fields are ignored instead of failing activation.
 * @param sources - plain objects, in increasing precedence.
 * @returns the effective thresholds.
 */
export function resolveConfig(...sources) {
  const merged = {}
  for (const source of sources) {
    if (source === null || typeof source !== 'object') continue
    const limitTokens = positiveTokens(source.limitTokens)
    if (limitTokens !== undefined) merged.limitTokens = limitTokens
    const warnRatio = boundedRatio(source.warnRatio)
    if (warnRatio !== undefined) merged.warnRatio = warnRatio
  }
  return { ...DEFAULTS, ...merged }
}

/**
 * Read the bundle's own `config.json`, which ships next to this module.
 * @returns the parsed object, or undefined when absent or unreadable.
 */
function readConfigFile() {
  try {
    return JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'))
  } catch {
    return undefined
  }
}

/**
 * Render the inert data block the Client half reads.
 * @param config - effective thresholds.
 * @returns one HTML fragment.
 */
export function indexScript(config) {
  const json = JSON.stringify({
    limitTokens: config.limitTokens,
    warnRatio: config.warnRatio,
  }).replace(/</g, '\\u003c')
  return `<script type="application/json" ${DATA_ATTRIBUTE}>${json}</script>`
}

/**
 * Insert the data block into the page index.
 * @param html - the index response being served.
 * @param config - effective thresholds.
 * @returns the index with the block before `</body>`.
 */
export function injectConfig(html, config) {
  const script = indexScript(config)
  const at = html.lastIndexOf('</body>')
  return at === -1 ? `${html}${script}` : `${html.slice(0, at)}${script}${html.slice(at)}`
}

/**
 * Activate the Host half.
 * @param ctx - the plugin's Cordis context.
 * @param config - the row's `config` object, when declared.
 */
export function apply(ctx, config) {
  const resolved = resolveConfig(readConfigFile(), config)

  // Optional service: carriers without the Web HTTP server (CLI, ACP) stay
  // active and simply have no page to hand the thresholds to.
  ctx.inject(['webServer'], (webctx) => {
    webctx.effect(
      () => webctx.webServer.tapIndex(html => injectConfig(html, resolved)),
      'context-limit-reminder: publish thresholds to the page',
    )
  })
}
