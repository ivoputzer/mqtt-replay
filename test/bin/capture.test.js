import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import http from 'node:http'
import net from 'node:net'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { REASON, connect, createServer } from 'mqisdp'

const bin = fileURLToPath(new URL('../../bin/capture.js', import.meta.url))

function createLineReader (stream) {
  const rl = createInterface({ input: stream })
  const queue = []
  const waiters = []

  rl.on('line', (line) => {
    if (!line) return
    const parsed = JSON.parse(line)
    const waiter = waiters.shift()
    if (waiter) waiter(parsed)
    else queue.push(parsed)
  })

  return {
    next () {
      if (queue.length > 0) return Promise.resolve(queue.shift())
      return new Promise((resolve) => waiters.push(resolve))
    },
    close () {
      rl.close()
    }
  }
}

async function stopChild (cp, signal = 'SIGTERM') {
  if (cp.exitCode !== null) return cp.exitCode
  const closed = once(cp, 'close')
  cp.kill(signal)
  const [code] = await closed
  return code
}

function waitForStderr (cp, pattern) {
  return new Promise((resolve) => {
    let buf = ''
    const onData = (chunk) => {
      buf += chunk.toString()
      if (pattern.test(buf)) {
        cp.stderr.off('data', onData)
        resolve(buf)
      }
    }
    cp.stderr.on('data', onData)
  })
}

describe('bin/capture', () => {
  describe('cli flags and validation', () => {
    it('prints manual to stderr and exits 0 on --help and -h', () => {
      for (const flag of ['--help', '-h']) {
        const res = spawnSync(process.execPath, [bin, flag], { encoding: 'utf8' })
        assert.equal(res.status, 0)
        assert.equal(res.stdout, '')
        assert.match(res.stderr, /USAGE/)
        assert.match(res.stderr, /mqtt-capture/)
      }
    })

    it('exits 1 when no topic arguments are provided', () => {
      const res = spawnSync(process.execPath, [bin], { encoding: 'utf8' })
      assert.equal(res.status, 1)
      assert.equal(res.stdout, '')
      assert.match(res.stderr, /at least one topic is required/)
    })

    it('exits 1 on unknown CLI options', () => {
      const res = spawnSync(process.execPath, [bin, '--unknown-flag', '#'], { encoding: 'utf8' })
      assert.equal(res.status, 1)
      assert.equal(res.stdout, '')
      assert.match(res.stderr, /Error:/)
    })

    it('exits 1 on empty, malformed, or unsupported --url', () => {
      for (const badUrl of ['', '   ', 'not-a-url', 'http://127.0.0.1:1883']) {
        const res = spawnSync(process.execPath, [bin, '--url', badUrl, '#'], { encoding: 'utf8' })
        assert.equal(res.status, 1)
        assert.equal(res.stdout, '')
        assert.match(res.stderr, /Error:/)
      }
    })
  })

  describe('live broker capture', () => {
    it('captures binary/utf8 payloads, qos 0/1/2, retain, and MQTT 5.0 properties', async () => {
      await using broker = createServer()
      const port = await broker.listen(0, '127.0.0.1')
      const url = `mqtt://127.0.0.1:${port}`
      await using pub = await connect(url, { topicAliasMaximum: 4 })
      let cp

      try {
        const retainedPayload = Buffer.from('boot-ok')
        await pub.publish('sensors/boot', retainedPayload, { qos: 1, retain: true })

        cp = spawn(bin, ['--url', url, 'sensors/#', 'home/+'])
        let stderr = ''
        cp.stderr.on('data', (chunk) => { stderr += chunk.toString() })

        const reader = createLineReader(cp.stdout)
        const first = await reader.next()

        await pub.publish('ignored/topic', 'skip-me', { qos: 1 })
        const rawBinary = Buffer.from([0x0a, 0x75, 0x00, 0xff])
        await pub.publish('sensors/ecoflow', rawBinary, {
          qos: 2,
          retain: true,
          properties: {
            payloadFormatIndicator: 0,
            messageExpiryInterval: 60,
            contentType: 'application/octet-stream',
            responseTopic: 'reply/ecoflow',
            correlationData: Buffer.from([0xca, 0xfe]),
            userProperties: [['device', 'delta'], ['fw', '1.2']]
          }
        })
        const second = await reader.next()

        await pub.publish('home/kitchen', '21.5C', { qos: 0 })
        const third = await reader.next()
        reader.close()

        assert.equal(first.topic, 'sensors/boot')
        assert.equal(first.qos, 1)
        assert.equal(first.retain, true)
        assert.equal('properties' in first, false)
        assert.deepEqual(Buffer.from(first.payload.data), retainedPayload)

        assert.equal(second.topic, 'sensors/ecoflow')
        assert.equal(second.qos, 2)
        assert.equal(second.retain, true)
        assert.deepEqual(Buffer.from(second.payload.data), rawBinary)
        assert.equal(typeof second.time, 'number')
        assert.deepEqual(second.properties, {
          payloadFormatIndicator: 0,
          messageExpiryInterval: 60,
          contentType: 'application/octet-stream',
          responseTopic: 'reply/ecoflow',
          correlationData: { type: 'Buffer', data: [0xca, 0xfe] },
          userProperties: [['device', 'delta'], ['fw', '1.2']]
        })

        assert.equal(third.topic, 'home/kitchen')
        assert.equal(third.qos, 0)
        assert.equal(third.retain, false)
        assert.equal(Buffer.from(third.payload.data).toString(), '21.5C')

        const code = await stopChild(cp, 'SIGTERM')
        assert.equal(code, 0)
        assert.match(stderr, /Connected to 127\.0\.0\.1/)
        assert.match(stderr, /Subscribed to sensors\/#, home\/\+/)
        assert.match(stderr, /sensors\/ecoflow \(4B\)/)
      } finally {
        if (cp) await stopChild(cp)
      }
    })

    it('suppresses stderr under --silent / -s and captures over WebSocket (ws://)', async () => {
      await using broker = createServer()
      const httpServer = http.createServer()
      httpServer.on('upgrade', (req, socket, head) => broker.handleUpgrade(req, socket, head))
      await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
      const { port } = httpServer.address()
      const wsUrl = `ws://127.0.0.1:${port}/mqtt`
      let cp

      try {
        await using pub = await connect(wsUrl)
        const connectedClient = once(broker, 'client')
        cp = spawn(bin, ['-s', 'ecoflow/#'], {
          env: {
            ...process.env,
            MQTT_URL: '',
            MQTT_PROTOCOL: 'ws',
            MQTT_HOST: '127.0.0.1',
            MQTT_PORT: String(port)
          }
        })

        let stderr = ''
        cp.stderr.on('data', (chunk) => { stderr += chunk.toString() })

        const reader = createLineReader(cp.stdout)
        const [session] = await connectedClient
        while (session.subs.size === 0) {
          await new Promise((resolve) => setTimeout(resolve, 5))
        }

        await pub.publish('ecoflow/status', 'online', { qos: 1 })
        const msg = await reader.next()
        reader.close()

        assert.equal(msg.topic, 'ecoflow/status')
        assert.equal(msg.qos, 1)
        assert.equal(Buffer.from(msg.payload.data).toString(), 'online')

        const code = await stopChild(cp, 'SIGINT')
        assert.equal(code, 0)
        assert.equal(stderr, '')
      } finally {
        if (cp) await stopChild(cp)
        await new Promise((resolve) => httpServer.close(resolve))
      }
    })

    it('exits 0 cleanly on downstream stdout EPIPE (e.g. piping into head)', async () => {
      await using broker = createServer()
      const port = await broker.listen(0, '127.0.0.1')
      const url = `mqtt://127.0.0.1:${port}`
      await using pub = await connect(url)
      let cp

      try {
        const connectedClient = once(broker, 'client')
        cp = spawn(bin, ['-s', '--url', url, 'pipe/#'])

        const reader = createLineReader(cp.stdout)
        const [session] = await connectedClient
        while (session.subs.size === 0) {
          await new Promise((resolve) => setTimeout(resolve, 5))
        }

        await pub.publish('pipe/test', 'first')
        await reader.next()
        reader.close()

        const exited = once(cp, 'close')
        cp.stdout.destroy()

        await pub.publish('pipe/test', 'second-triggers-epipe')
        const [code] = await exited
        assert.equal(code, 0)
      } finally {
        if (cp) await stopChild(cp)
      }
    })

    it('cancels cleanly during initial connect retry when broker is unreachable', async () => {
      const probe = net.createServer()
      await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
      const { port } = probe.address()
      await new Promise((resolve) => probe.close(resolve))

      const cp = spawn(bin, ['--url', `mqtt://127.0.0.1:${port}`, '#'])
      try {
        const stderr = await waitForStderr(cp, /Error:/)
        assert.match(stderr, /Error:/)
        const code = await stopChild(cp, 'SIGTERM')
        assert.equal(code, 0)
      } finally {
        await stopChild(cp)
      }
    })

    it('logs connection, mid-session disconnect, and subscribe errors and reconnects cleanly', async () => {
      let attempts = 0
      let denySubscribe = false
      await using broker = createServer({
        authenticate: () => ++attempts > 1,
        authorizeSubscribe: () => !denySubscribe
      })
      const port = await broker.listen(0, '127.0.0.1')
      let latestSession = null
      broker.on('client', (c) => { latestSession = c })

      let cp
      try {
        cp = spawn(bin, ['restricted/#'], {
          env: {
            ...process.env,
            MQTT_URL: '',
            MQTT_HOST: '127.0.0.1',
            MQTT_PORT: String(port)
          }
        })

        let stderr = ''
        await new Promise((resolve) => {
          const onData = (chunk) => {
            stderr += chunk.toString()
            if (stderr.includes('Subscribed to restricted/#')) {
              cp.stderr.off('data', onData)
              resolve()
            }
          }
          cp.stderr.on('data', onData)
        })

        denySubscribe = true
        const resubAttempt = new Promise((resolve) => {
          const onData = (chunk) => {
            stderr += chunk.toString()
            if (stderr.includes('Subscribe error:')) {
              cp.stderr.off('data', onData)
              resolve()
            }
          }
          cp.stderr.on('data', onData)
        })
        latestSession.drop(REASON.SERVER_SHUTTING_DOWN, false)
        await resubAttempt

        assert.match(stderr, /Error: Connection refused/)
        assert.match(stderr, /Connected to 127\.0\.0\.1/)
        assert.match(stderr, /Error: Server sent DISCONNECT/)
        assert.match(stderr, /Subscribe error: SUBACK rejected/)

        const code = await stopChild(cp, 'SIGTERM')
        assert.equal(code, 0)
      } finally {
        if (cp) await stopChild(cp)
      }
    })
  })
})
