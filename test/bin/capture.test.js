import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { Aedes } from 'aedes'
import mqtt from 'mqtt'

const bin = fileURLToPath(new URL('../../bin/capture.js', import.meta.url))

async function startBroker () {
  const aedes = await Aedes.createBroker()
  const server = createServer(aedes.handle)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()

  return {
    aedes,
    port,
    url: `mqtt://127.0.0.1:${port}`,
    async close () {
      await new Promise((resolve) => aedes.close(resolve))
      await new Promise((resolve) => server.close(resolve))
    }
  }
}

function nextLines (stream, count) {
  return new Promise((resolve, reject) => {
    const rl = createInterface({ input: stream })
    const items = []
    rl.on('line', (line) => {
      if (!line) return
      try {
        items.push(JSON.parse(line))
        if (items.length === count) {
          rl.close()
          resolve(items)
        }
      } catch (err) {
        rl.close()
        reject(err)
      }
    })
  })
}

async function stopChild (cp, signal = 'SIGTERM') {
  if (cp.exitCode !== null) return cp.exitCode
  const exited = once(cp, 'exit')
  cp.kill(signal)
  const [code] = await exited
  return code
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

    it('exits 1 on empty or protocol-less --url', () => {
      for (const badUrl of ['', '   ', 'not-a-url']) {
        const res = spawnSync(process.execPath, [bin, '--url', badUrl, '#'], { encoding: 'utf8' })
        assert.equal(res.status, 1)
        assert.equal(res.stdout, '')
        assert.match(res.stderr, /Error:/)
      }
    })
  })

  describe('live broker capture', () => {
    it('captures binary and utf8 payloads with qos, retain, and stderr metering', async () => {
      const broker = await startBroker()
      const pub = mqtt.connect(broker.url)
      let cp

      try {
        await once(pub, 'connect')
        const retainedPayload = Buffer.from('boot-ok')
        await pub.publishAsync('sensors/boot', retainedPayload, { qos: 1, retain: true })

        const subscribed = once(broker.aedes, 'subscribe')
        cp = spawn(bin, ['--url', broker.url, 'sensors/#', 'home/+'])

        let stderr = ''
        cp.stderr.on('data', (chunk) => { stderr += chunk.toString() })

        const incoming = nextLines(cp.stdout, 3)
        await subscribed

        const rawBinary = Buffer.from([0x0a, 0x75, 0x00, 0xff])
        await pub.publishAsync('sensors/ecoflow', rawBinary, { qos: 2 })
        await pub.publishAsync('home/kitchen', '21.5C', { qos: 0 })
        await pub.publishAsync('ignored/topic', 'skip-me', { qos: 0 })

        const [first, second, third] = await incoming

        assert.equal(first.topic, 'sensors/boot')
        assert.equal(first.qos, 1)
        assert.equal(first.retain, true)
        assert.deepEqual(Buffer.from(first.payload.data), retainedPayload)

        assert.equal(second.topic, 'sensors/ecoflow')
        assert.equal(second.qos, 2)
        assert.equal(second.retain, false)
        assert.deepEqual(Buffer.from(second.payload.data), rawBinary)
        assert.equal(typeof second.time, 'number')
        assert.equal('packet' in second, false)

        assert.equal(third.topic, 'home/kitchen')
        assert.equal(third.qos, 0)
        assert.equal(Buffer.from(third.payload.data).toString(), '21.5C')

        const exited = once(cp, 'exit')
        cp.kill('SIGINT')
        cp.kill('SIGTERM')
        const [code] = await exited
        assert.equal(code, 0)
        assert.match(stderr, /Connected to 127\.0\.0\.1/)
        assert.match(stderr, /Subscribed to sensors\/#, home\/\+/)
        assert.match(stderr, /sensors\/ecoflow \(4B\)/)
      } finally {
        if (cp) await stopChild(cp)
        await pub.endAsync()
        await broker.close()
      }
    })

    it('suppresses all stderr output under --silent / -s and honors MQTT_HOST + MQTT_PORT', async () => {
      const broker = await startBroker()
      const pub = mqtt.connect(broker.url)
      let cp

      try {
        await once(pub, 'connect')
        const subscribed = once(broker.aedes, 'subscribe')
        cp = spawn(bin, ['-s', 'ecoflow/#'], {
          env: {
            ...process.env,
            MQTT_URL: '',
            MQTT_HOST: '127.0.0.1',
            MQTT_PORT: String(broker.port)
          }
        })

        let stderr = ''
        cp.stderr.on('data', (chunk) => { stderr += chunk.toString() })

        const incoming = nextLines(cp.stdout, 1)
        await subscribed

        await pub.publishAsync('ecoflow/status', 'online', { qos: 1 })
        const [msg] = await incoming

        assert.equal(msg.topic, 'ecoflow/status')
        assert.equal(msg.qos, 1)
        assert.equal(Buffer.from(msg.payload.data).toString(), 'online')

        const code = await stopChild(cp, 'SIGINT')
        assert.equal(code, 0)
        assert.equal(stderr, '')
      } finally {
        if (cp) await stopChild(cp)
        await pub.endAsync()
        await broker.close()
      }
    })

    it('exits 0 cleanly on downstream stdout EPIPE (e.g. piping into head)', async () => {
      const broker = await startBroker()
      const pub = mqtt.connect(broker.url)
      let cp

      try {
        await once(pub, 'connect')
        const subscribed = once(broker.aedes, 'subscribe')
        cp = spawn(bin, ['-s', '--url', broker.url, 'pipe/#'])

        const firstLine = nextLines(cp.stdout, 1)
        await subscribed

        await pub.publishAsync('pipe/test', 'first')
        await firstLine

        const exited = once(cp, 'exit')
        cp.stdout.destroy()

        await pub.publishAsync('pipe/test', 'second-triggers-epipe')
        const [code] = await exited
        assert.equal(code, 0)
      } finally {
        if (cp) await stopChild(cp)
        await pub.endAsync()
        await broker.close()
      }
    })

    it('logs connection and subscribe errors to stderr without crashing', async () => {
      const broker = await startBroker()
      let rejectAuth = true
      broker.aedes.authenticate = (_client, _username, _password, cb) => {
        if (rejectAuth) {
          rejectAuth = false
          const err = new Error('Auth rejected')
          err.returnCode = 4
          cb(err, false)
        } else {
          cb(null, true)
        }
      }
      broker.aedes.authorizeSubscribe = (_client, _sub, cb) => {
        cb(new Error('Topic forbidden'))
      }

      let cp
      try {
        cp = spawn(bin, ['restricted/#'], {
          env: {
            ...process.env,
            MQTT_URL: '',
            MQTT_HOST: '127.0.0.1',
            MQTT_PORT: String(broker.port)
          }
        })

        let stderr = ''
        await new Promise((resolve) => {
          cp.stderr.on('data', (chunk) => {
            stderr += chunk.toString()
            if (stderr.includes('Subscribe error:')) resolve()
          })
        })

        assert.match(stderr, /Error: Connection refused/)
        assert.match(stderr, /Connected to 127\.0\.0\.1/)
        assert.match(stderr, /Subscribe error:/)

        const exited = once(cp, 'exit')
        cp.kill('SIGINT')
        cp.kill('SIGTERM')
        const [code] = await exited
        assert.equal(code, 0)
      } finally {
        if (cp) await stopChild(cp)
        await broker.close()
      }
    })
  })
})
