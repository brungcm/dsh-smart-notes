import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatDuration, formatTimestamp } from '../../src/client/logic/time.ts'

test('[REQ-05.4] transcript timestamps are m:ss below an hour', () => {
  assert.equal(formatTimestamp(0), '0:00')
  assert.equal(formatTimestamp(5_000), '0:05')
  assert.equal(formatTimestamp(65_999), '1:05')
  assert.equal(formatTimestamp(750_000), '12:30')
})

test('[REQ-05.4] transcript timestamps are h:mm:ss from an hour', () => {
  assert.equal(formatTimestamp(3_600_000), '1:00:00')
  assert.equal(formatTimestamp(3_723_000), '1:02:03')
})

test('[REQ-05.4] invalid input formats as 0:00 and durations use seconds', () => {
  assert.equal(formatTimestamp(Number.NaN), '0:00')
  assert.equal(formatTimestamp(-10), '0:00')
  assert.equal(formatDuration(1385), '23:05')
  assert.equal(formatDuration(null), '')
})
