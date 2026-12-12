import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { AUTOSAVE_MS, createDebouncer } from '../../src/client/logic/debounce.ts'

test('[REQ-02.2] saves 1 s after the last keystroke, not before', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let saves = 0
    const d = createDebouncer(() => { saves++ }, AUTOSAVE_MS)
    assert.equal(AUTOSAVE_MS, 1000)
    d.trigger(); mock.timers.tick(600)
    d.trigger(); mock.timers.tick(600)          // keystroke 600 ms later restarts the wait
    assert.equal(saves, 0)
    d.trigger(); mock.timers.tick(999)
    assert.equal(saves, 0)
    mock.timers.tick(1)
    assert.equal(saves, 1)
    mock.timers.tick(5000)
    assert.equal(saves, 1)
  } finally { mock.timers.reset() }
})

test('[REQ-02.2] flush saves at once and cancel drops a pending save', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let saves = 0
    const d = createDebouncer(() => { saves++ }, AUTOSAVE_MS)
    d.trigger(); d.flush()
    assert.equal(saves, 1); assert.equal(d.pending(), false)
    d.trigger(); d.cancel(); mock.timers.tick(2000)
    assert.equal(saves, 1)
    d.flush()
    assert.equal(saves, 1)
  } finally { mock.timers.reset() }
})
