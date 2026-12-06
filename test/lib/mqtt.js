import { describe, it } from 'node:test'
import { match, strictEqual, notStrictEqual } from 'node:assert'
import { mqttOptionsFor } from '../../lib/mqtt.js'

describe('lib/mqtt', () => {
  it('prioritizes --url option when available', () => {
    const result = mqttOptionsFor({ url: 'mqtt://cli-host:1883' }, { MQTT_URL: 'mqtt://env-host:1883' })

    strictEqual(result, 'mqtt://cli-host:1883')
  })

  it('falls back env in absence of --url', () => {
    const result = mqttOptionsFor({}, { MQTT_URL: 'mqtt://env-host:1883' })

    strictEqual(result, 'mqtt://env-host:1883')
  })

  it('defaults to standard values', () => {
    const result = mqttOptionsFor({}, {})

    strictEqual(result.host, 'localhost')
    strictEqual(result.port, 1883)
    strictEqual(result.protocol, 'mqtt')
    strictEqual(result.clean, true)
    strictEqual(result.connectTimeout, 5000)
    match(result.clientId, /^mqtt-replay-[a-f0-9]+$/)
  })

  it('converts port to number', () => {
    const result = mqttOptionsFor({}, { MQTT_PORT: '1234' })

    strictEqual(result.port, 1234)
    strictEqual(typeof result.port, 'number')
  })

  it('generates different IDs on every call', () => {
    const res1 = mqttOptionsFor({}, {})
    const res2 = mqttOptionsFor({}, {})

    notStrictEqual(res1.clientId, res2.clientId)
  })

  it('maps env variables', () => {
    const result = mqttOptionsFor({}, {
      MQTT_PROTOCOL: 'mqtts',
      MQTT_HOST: 'broker.hivemq.com',
      MQTT_PORT: '8883',
      MQTT_USERNAME: 'my-user',
      MQTT_PASSWORD: 'my-password',
      MQTT_CLIENT_ID: 'fixed-id'
    })

    strictEqual(result.protocol, 'mqtts')
    strictEqual(result.host, 'broker.hivemq.com')
    strictEqual(result.port, 8883)
    strictEqual(result.username, 'my-user')
    strictEqual(result.password, 'my-password')
    strictEqual(result.clientId, 'fixed-id')
  })
})
