import test from 'node:test'
import assert from 'node:assert'
import { topicMatches, calculateDelay } from '../index.js'
import { mqttOptionsFor } from '../lib/mqtt.js'

test()

test('Config Logic', () => {
  process.env.MQTT_HOST = 'test-host'
  const config = mqttOptionsFor({})
  assert.strictEqual(config.host, 'test-host')
  assert.ok(config.clientId.startsWith('mqtt-replay-'))
})

test('Timing Logic', () => {
  // 1000ms delta / speed 2 = 500ms wait
  assert.strictEqual(calculateDelay(2000, 1000, 2, null), 500)
  // Cap at maxIdle
  assert.strictEqual(calculateDelay(10000, 1000, 1, 100), 100)
})
