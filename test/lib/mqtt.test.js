import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { mqttOptionsFor } from '../../lib/mqtt.js'

describe('lib/mqtt', () => {
  it('prioritizes --url option over MQTT_URL and extracts host/port/protocol', () => {
    const result = mqttOptionsFor({ url: 'mqtt://cli-host:1884' }, { MQTT_URL: 'mqtt://env-host:1883' })

    assert.equal(result.url, 'mqtt://cli-host:1884')
    assert.equal(result.protocol, 'mqtt')
    assert.equal(result.host, 'cli-host')
    assert.equal(result.port, 1884)
  })

  it('falls back to MQTT_URL when --url is omitted and treats empty MQTT_URL as unset', () => {
    const fromEnvUrl = mqttOptionsFor({}, { MQTT_URL: 'ws://env-host/mqtt' })
    assert.equal(fromEnvUrl.url, 'ws://env-host/mqtt')
    assert.equal(fromEnvUrl.protocol, 'ws')
    assert.equal(fromEnvUrl.host, 'env-host')
    assert.equal(fromEnvUrl.port, 80)

    const fromHostPort = mqttOptionsFor({}, { MQTT_URL: '', MQTT_HOST: '127.0.0.1', MQTT_PORT: '1889' })
    assert.equal(fromHostPort.url, 'mqtt://127.0.0.1:1889')
    assert.equal(fromHostPort.host, '127.0.0.1')
    assert.equal(fromHostPort.port, 1889)
  })

  it('defaults to standard MQTT 5.0 values with unique clientIds', () => {
    const res1 = mqttOptionsFor()
    const res2 = mqttOptionsFor({}, {})

    assert.equal(res2.url, 'mqtt://localhost:1883')
    assert.equal(res2.host, 'localhost')
    assert.equal(res2.port, 1883)
    assert.equal(res2.protocol, 'mqtt')
    assert.equal(res2.cleanStart, true)
    assert.equal(res2.keepAlive, 60)
    assert.equal('username' in res2, false)
    assert.equal('password' in res2, false)
    assert.match(res2.clientId, /^mqtt-replay-[a-f0-9]+$/)
    assert.notEqual(res1.clientId, res2.clientId)
  })

  it('extracts URL credentials, handles IPv6 hosts, and maps env/programmatic options', () => {
    const fromUrlCreds = mqttOptionsFor({ url: 'wss://sensor%401:s%3Aecret@[::1]' }, {})
    assert.equal(fromUrlCreds.url, 'wss://[::1]/')
    assert.equal(fromUrlCreds.protocol, 'wss')
    assert.equal(fromUrlCreds.host, '::1')
    assert.equal(fromUrlCreds.port, 443)
    assert.equal(fromUrlCreds.username, 'sensor@1')
    assert.equal(fromUrlCreds.password, 's:ecret')

    const userOnlyUrl = mqttOptionsFor({ url: 'mqtt://onlyuser@broker.local' }, {})
    assert.equal(userOnlyUrl.username, 'onlyuser')
    assert.equal('password' in userOnlyUrl, false)

    const mapped = mqttOptionsFor({
      clean: false,
      tls: { rejectUnauthorized: false },
      servername: 'broker.hivemq.com',
      properties: { sessionExpiryInterval: 300 }
    }, {
      MQTT_PROTOCOL: 'mqtts:',
      MQTT_HOST: '::1',
      MQTT_USERNAME: 'my-user',
      MQTT_PASSWORD: 'my-password',
      MQTT_CLIENT_ID: 'fixed-id',
      MQTT_KEEPALIVE: '30'
    })

    assert.equal(mapped.url, 'mqtts://[::1]:8883')
    assert.equal(mapped.protocol, 'mqtts')
    assert.equal(mapped.host, '::1')
    assert.equal(mapped.port, 8883)
    assert.equal(mapped.username, 'my-user')
    assert.equal(mapped.password, 'my-password')
    assert.equal(mapped.clientId, 'fixed-id')
    assert.equal(mapped.cleanStart, false)
    assert.equal(mapped.keepAlive, 30)
    assert.deepEqual(mapped.tls, { rejectUnauthorized: false, servername: 'broker.hivemq.com' })
    assert.deepEqual(mapped.properties, { sessionExpiryInterval: 300 })

    const boolTls = mqttOptionsFor({ cleanStart: false, keepAlive: 0, clientId: '', tls: true }, {})
    assert.equal(boolTls.cleanStart, false)
    assert.equal(boolTls.keepAlive, 0)
    assert.equal(boolTls.clientId, '')
    assert.equal(boolTls.tls, true)
  })

  it('throws on invalid URLs, unsupported protocols, invalid ports, or invalid keepAlive', () => {
    assert.throws(() => mqttOptionsFor({ url: '' }, {}), /--url cannot be empty/)
    assert.throws(() => mqttOptionsFor({ url: '   ' }, {}), /--url cannot be empty/)
    assert.throws(() => mqttOptionsFor({ url: 'not-a-url' }, {}), /Invalid MQTT URL/)
    assert.throws(() => mqttOptionsFor({ url: 'http://localhost:1883' }, {}), /Unsupported MQTT URL/)
    assert.throws(() => mqttOptionsFor({ url: 'mqtt:///no-host' }, {}), /Unsupported MQTT URL/)
    assert.throws(() => mqttOptionsFor({}, { MQTT_PROTOCOL: 'http' }), /Unsupported MQTT protocol/)
    assert.throws(() => mqttOptionsFor({}, { MQTT_PORT: '0' }), /Invalid MQTT port/)
    assert.throws(() => mqttOptionsFor({}, { MQTT_PORT: '70000' }), /Invalid MQTT port/)
    assert.throws(() => mqttOptionsFor({}, { MQTT_PORT: 'abc' }), /Invalid MQTT port/)
    assert.throws(() => mqttOptionsFor({ keepAlive: -1 }, {}), /Invalid MQTT keepAlive/)
    assert.throws(() => mqttOptionsFor({}, { MQTT_KEEPALIVE: '70000' }), /Invalid MQTT keepAlive/)
    assert.throws(() => mqttOptionsFor({}, { MQTT_KEEPALIVE: 'abc' }), /Invalid MQTT keepAlive/)
  })
})
