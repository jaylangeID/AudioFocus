// Runs only when the toolbar action injects it, in the extension's isolated world.
(() => {
  if (window !== window.top) return false
  const key = Symbol.for('AudioFocus.player')
  if (globalThis[key]) {
    globalThis[key]()
    return false
  }

  const held = new Map()
  let animation, pending

  function findPlayers(doc, players) {
    for (const node of doc.querySelectorAll('video,audio,iframe,frame')) {
      if (node.localName === 'iframe' || node.localName === 'frame') {
        // Cross-origin documents are inaccessible. Never request extra access.
        try {
          const child = node.contentDocument
          if (child) findPlayers(child, players)
        } catch { /* This frame navigated or disallows access. */ }
      } else if (Number.isFinite(node.volume)) players.add(node)
    }
  }

  function release(player, state) {
    held.delete(player)
    if (!state) return
    try {
      if (player.volume === state.last && state.last !== state.base)
        player.volume = state.base
    } catch { /* Frame unloaded during restoration. */ }
  }

  function restore() {
    clearTimeout(animation)
    animation = undefined
    held.forEach((state, player) => release(player, state))
  }

  // Measure elapsed time so a throttled tab catches up instead of replaying steps.
  function frame() {
    animation = undefined
    const now = performance.now()
    let moving = false
    for (const [player, state] of held) {
      if (!state) continue
      try {
        if (player.volume !== state.last) {
          held.set(player, null) // Manual adjustment. Leave it alone until focus returns.
          continue
        }
        if (state.last === state.target) continue
        const t = state.duration ? Math.min(1, (now - state.start) / state.duration) : 1
        const volume = t === 1 ? state.target :
          state.from + (state.target - state.from) * t * t * (3 - 2 * t)
        if (volume !== state.last) player.volume = volume
        state.last = player.volume
        if (t < 1) moving = true
        else state.target = state.last // Account for rounding by the media element.
      } catch { held.set(player, null) }
    }
    if (moving) animation = setTimeout(frame, 25)
  }

  function apply(players, gain, fade) {
    if (!Number.isFinite(gain) || gain < 0 || gain > 1) return restore()
    for (const [player, state] of held)
      if (!players.has(player)) release(player, state)
    for (const player of players) {
      let state = held.get(player)
      if (state === null && gain !== 1) continue
      if (!state) {
        const base = player.volume
        state = {base, last: base, target: base, gain: 1}
        held.set(player, state)
      }
      if (state.gain === gain) continue
      state.gain = gain
      state.from = state.last
      state.target = state.base * gain
      state.start = performance.now()
      state.duration = Number.isFinite(fade) ? Math.max(0, Math.min(5000, fade)) : 0
    }
    if (animation === undefined) frame()
  }

  async function poll() {
    const now = performance.now()
    if (pending && now - pending.start < 2500) return
    if (pending) restore()
    const request = pending = {start: now}
    try {
      const players = new Set()
      findPlayers(document, players)
      const result = await chrome.runtime.sendMessage({
        type: 'poll', left: screen.availLeft, width: screen.width, players: players.size
      })
      if (pending !== request) return
      if (performance.now() - request.start >= 2500) return restore()
      apply(players, result?.gain, result?.fade)
    } catch {
      if (pending !== request) return
      restore()
      if (!globalThis.chrome?.runtime?.id) stop()
    } finally {
      if (pending === request) pending = undefined
    }
  }

  function stop() {
    pending = undefined
    clearInterval(timer)
    window.removeEventListener('pagehide', stop)
    delete globalThis[key]
    restore()
  }

  globalThis[key] = stop
  window.addEventListener('pagehide', stop)
  const timer = setInterval(poll, 180)
  poll()
  return true
})()
