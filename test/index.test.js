import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { describe, it } from 'node:test'

import { calculateDelay, normalizePayload, sleep, topicMatches } from '../index.js'

describe('index', () => {
  describe('sleep', () => {
    it('resolves after the given delay in milliseconds', async () => {
      const start = Date.now()
      await sleep(20)
      assert.ok(Date.now() - start >= 15)
    })
  })

  describe('topicMatches', () => {
    it('matches exact topic strings', () => {
      assert.equal(topicMatches('sensors/temp', 'sensors/temp'), true)
      assert.equal(topicMatches('sensors/temp', 'sensors/humidity'), false)
      assert.equal(topicMatches('sensors/temp', 'sensors/temp/1'), false)
    })

    it('matches single-level + wildcards accurately', () => {
      assert.equal(topicMatches('sensors/+/temp', 'sensors/living/temp'), true)
      assert.equal(topicMatches('+/+', 'home/kitchen'), true)
      assert.equal(topicMatches('sensors/+', 'sensors/'), true)
      assert.equal(topicMatches('sensors/+', 'sensors'), false)
      assert.equal(topicMatches('sensors/+/temp', 'sensors/living/humidity'), false)
    })

    it('matches multi-level # wildcards including parent level', () => {
      assert.equal(topicMatches('#', 'a/b/c'), true)
      assert.equal(topicMatches('sensors/#', 'sensors'), true)
      assert.equal(topicMatches('sensors/#', 'sensors/temp'), true)
      assert.equal(topicMatches('sensors/#', 'sensors/living/temp/1'), true)
      assert.equal(topicMatches('sensors/+/#', 'sensors'), false)
      assert.equal(topicMatches('sensors/+/#', 'sensors/living'), true)
      assert.equal(topicMatches('sensors/#', 'home/temp'), false)
    })

    it('isolates $-prefixed system topics from leading wildcards per MQTT spec', () => {
      assert.equal(topicMatches('#', '$SYS/broker/uptime'), false)
      assert.equal(topicMatches('+/broker/uptime', '$SYS/broker/uptime'), false)
      assert.equal(topicMatches('$SYS/#', '$SYS/broker/uptime'), true)
      assert.equal(topicMatches('$SYS/+/uptime', '$SYS/broker/uptime'), true)
    })

    it('rejects invalid wildcard positions and non-string or empty inputs', () => {
      assert.equal(topicMatches('sensors/#/temp', 'sensors/a/temp'), false)
      assert.equal(topicMatches('sensors/temp+', 'sensors/temp1'), false)
      assert.equal(topicMatches('sensors/temp#', 'sensors/temp1'), false)
      assert.equal(topicMatches('', 'sensors/temp'), false)
      assert.equal(topicMatches('sensors/temp', ''), false)
      assert.equal(topicMatches(null, 'sensors/temp'), false)
      assert.equal(topicMatches('sensors/temp', undefined), false)
    })
  })

  describe('calculateDelay', () => {
    it('calculates scaled delays and caps idle gaps with maxIdle', () => {
      assert.equal(calculateDelay(2000, 1000, 2, null), 500)
      assert.equal(calculateDelay(2000, 1000, 0.5), 2000)
      assert.equal(calculateDelay(10000, 1000, 1, 100), 100)
      assert.equal(calculateDelay(10000, 1000, 2, 100), 50)
      assert.equal(calculateDelay(10000, 1000, 1, 0), 0)
    })

    it('handles epoch 0, missing timestamps, and negative clock drift', () => {
      assert.equal(calculateDelay(500, 0, 1), 500)
      assert.equal(calculateDelay(1000, null, 1), 0)
      assert.equal(calculateDelay(null, 1000, 1), 0)
      assert.equal(calculateDelay(900, 1000, 1), 0)
    })

    it('throws RangeError on invalid speed or maxIdle', () => {
      for (const badSpeed of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, '2']) {
        assert.throws(() => calculateDelay(2000, 1000, badSpeed), RangeError)
      }
      for (const badMaxIdle of [-1, Number.NaN, '100']) {
        assert.throws(() => calculateDelay(2000, 1000, 1, badMaxIdle), RangeError)
      }
    })
  })

  describe('normalizePayload', () => {
    it('passes through Buffer and string payloads unchanged', () => {
      const buf = Buffer.from([1, 2, 3])
      assert.equal(normalizePayload(buf), buf)
      assert.equal(normalizePayload('hello'), 'hello')
    })

    it('reconstructs serialized Buffer JSON objects', () => {
      const out = normalizePayload({ type: 'Buffer', data: [10, 117, 0, 255] })
      assert.ok(Buffer.isBuffer(out))
      assert.deepEqual(out, Buffer.from([10, 117, 0, 255]))
    })

    it('converts null and undefined into empty Buffers and stringifies plain values', () => {
      assert.deepEqual(normalizePayload(null), Buffer.alloc(0))
      assert.deepEqual(normalizePayload(undefined), Buffer.alloc(0))
      assert.equal(normalizePayload({ temp: 21.5 }), '{"temp":21.5}')
      assert.equal(normalizePayload(42), '42')
    })
  })
})
