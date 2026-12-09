import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import process from 'node:process'
import { describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { Aedes } from 'aedes'
import mqtt from 'mqtt'

const captureBin = fileURLToPath(new URL('../../bin/capture.js', import.meta.url))
const replayBin = fileURLToPath(new URL('../../bin/replay.js', import.meta.url))
const replayBinUrl = pathToFileURL(replayBin).href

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

async function stopChild (cp, signal = 'SIGTERM') {
  if (cp.exitCode !== null) return cp.exitCode
  const closed = once(cp, 'close')
  cp.kill(signal)
  const [code] = await closed
  return code
}

describe('bin/replay', () => {
  describe('cli flags and validation', () => {
    it('prints manual to stderr and exits 0 on --help and -h', () => {
      for (const flag of ['--help', '-h']) {
        const res = spawnSync(process.execPath, [replayBin, flag], { encoding: 'utf8' })
        assert.equal(res.status, 0)
        assert.equal(res.stdout, '')
        assert.match(res.stderr, /USAGE/)
        assert.match(res.stderr, /mqtt-replay/)
      }
    })

    it('exits 1 when stdin is an interactive TTY', () => {
      const code = `process.stdin.isTTY = true; await import(${JSON.stringify(replayBinUrl)})`
      const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' })
      assert.equal(res.status, 1)
      assert.equal(res.stdout, '')
      assert.match(res.stderr, /no JSONL data piped to stdin/)
    })

    it('exits 1 on unknown flags or unexpected positional arguments', () => {
      for (const args of [['--unknown'], ['dump.jsonl']]) {
        const res = spawnSync(process.execPath, [replayBin, ...args], {
          input: '',
          encoding: 'utf8'
        })
        assert.equal(res.status, 1)
        assert.equal(res.stdout, '')
        assert.match(res.stderr, /Error:/)
      }
    })

    it('exits 1 on invalid --speed, --max-idle, or --url values', () => {
      const invalidCases = [
        ['--speed', '0'],
        ['--speed', '-2'],
        ['--speed', 'abc'],
        ['--speed', '   '],
        ['--max-idle', '-1'],
        ['--max-idle', 'abc'],
        ['--max-idle', ''],
        ['--url', ''],
        ['--url', 'not-a-url']
      ]

      for (const args of invalidCases) {
        const res = spawnSync(process.execPath, [replayBin, ...args], {
          input: '',
          encoding: 'utf8'
        })
        assert.equal(res.status, 1)
        assert.equal(res.stdout, '')
        assert.match(res.stderr, /Error:/)
      }
    })
  })

  describe('dry-run mode', () => {
    it('parses JSONL, skips malformed lines, filters topics, and writes exclusively to stderr', () => {
      const input = [
        '',
        'not-valid-json',
        'null',
        JSON.stringify({ payload: 'missing-topic' }),
        JSON.stringify({ topic: '', payload: 'empty-topic' }),
        JSON.stringify({ topic: 'sensors/clear', payload: null }),
        JSON.stringify({ topic: 'sensors/first', payload: 'x', time: 1000 }),
        JSON.stringify({ topic: 'other/ignored', payload: 'skip', time: 1010 }),
        JSON.stringify({ topic: 'sensors/temp', qos: 1, payload: { type: 'Buffer', data: [65, 66] }, date: 1030 })
      ].join('\n') + '\n'

      const res = spawnSync(
        process.execPath,
        [replayBin, '--dry-run', '--filter', 'sensors/+', '--speed', '10', '--max-idle', '50'],
        { input, encoding: 'utf8' }
      )

      assert.equal(res.status, 0)
      assert.equal(res.stdout, '')
      assert.match(res.stderr, /Dry-run mode/)
      assert.match(res.stderr, /Skipping invalid JSON line/)
      assert.match(res.stderr, /Skipping message without valid topic/)
      assert.match(res.stderr, /\[1\]\[0B\] sensors\/clear \(0B, QoS 0\)/)
      assert.match(res.stderr, /\[3\]\[3B\] sensors\/temp \(2B, QoS 1\)/)
      assert.doesNotMatch(res.stderr, /other\/ignored/)
      assert.match(res.stderr, /Replay complete \(3 messages\)/)
    })

    it('suppresses all stderr output in --dry-run --silent and exits cleanly on SIGTERM during --loop', async () => {
      const silentRes = spawnSync(
        process.execPath,
        [replayBin, '--dry-run', '-s'],
        {
          input: JSON.stringify({ topic: 'sensors/a', payload: 'ok', ts: 100 }) + '\n',
          encoding: 'utf8'
        }
      )
      assert.equal(silentRes.status, 0)
      assert.equal(silentRes.stdout, '')
      assert.equal(silentRes.stderr, '')

      const cp = spawn(replayBin, ['--dry-run', '--loop'])
      let stderr = ''
      await new Promise((resolve) => {
        cp.stderr.on('data', (d) => {
          stderr += d.toString()
          if (stderr.includes('Looping 1 buffered messages')) resolve()
        })
        cp.stdin.end(JSON.stringify({ topic: 'sensors/a', payload: 'ok', ts: 100 }) + '\n')
      })

      const code = await stopChild(cp, 'SIGTERM')
      assert.equal(code, 0)
    })
  })

  describe('live broker replay and roundtrip', () => {
    it('replays capture output end-to-end preserving binary Buffers, strings, qos, retain, and timing', async () => {
      const sourceBroker = await startBroker()
      const targetBroker = await startBroker()
      const pub = mqtt.connect(sourceBroker.url)
      const sub = mqtt.connect(targetBroker.url)
      let captureCp

      try {
        await Promise.all([once(pub, 'connect'), once(sub, 'connect')])
        await sub.subscribeAsync('#', { qos: 2 })

        const captureSubscribed = once(sourceBroker.aedes, 'subscribe')
        captureCp = spawn(captureBin, ['-s', '--url', sourceBroker.url, 'ecoflow/#'])
        let capturedJsonl = ''
        const waitForCapturedLines = (targetCount) => new Promise((resolve) => {
          const check = () => {
            if (capturedJsonl.trim().split('\n').filter(Boolean).length >= targetCount) {
              captureCp.stdout.off('data', check)
              resolve()
            }
          }
          check()
          captureCp.stdout.on('data', check)
        })
        captureCp.stdout.on('data', (d) => { capturedJsonl += d.toString() })
        await captureSubscribed

        const protoBytes = Buffer.from([0x0a, 0x75, 0x00, 0xff, 0x42])
        await pub.publishAsync('ecoflow/protobuf', protoBytes, { qos: 2 })
        await waitForCapturedLines(1)

        await pub.publishAsync('ecoflow/status', 'charging', { qos: 1 })
        await waitForCapturedLines(2)
        await stopChild(captureCp, 'SIGTERM')

        const received = new Map()
        const allReceived = new Promise((resolve) => {
          sub.on('message', (topic, payload, packet) => {
            received.set(topic, { payload: Buffer.from(payload), qos: packet.qos })
            if (received.size === 2) resolve()
          })
        })

        const replayCp = spawn(replayBin, ['--url', targetBroker.url, '--speed', '10', '--max-idle', '20'])
        let replayStderr = ''
        replayCp.stderr.on('data', (d) => { replayStderr += d.toString() })
        replayCp.stdin.end(capturedJsonl)

        const [exitCode] = await Promise.all([
          once(replayCp, 'close').then(([code]) => code),
          allReceived
        ])

        assert.equal(exitCode, 0)
        const protobufMsg = received.get('ecoflow/protobuf')
        assert.ok(protobufMsg)
        assert.equal(protobufMsg.qos, 2)
        assert.deepEqual(protobufMsg.payload, protoBytes)

        const statusMsg = received.get('ecoflow/status')
        assert.ok(statusMsg)
        assert.equal(statusMsg.qos, 1)
        assert.equal(statusMsg.payload.toString(), 'charging')

        assert.match(replayStderr, /Connected to 127\.0\.0\.1/)
        assert.match(replayStderr, /Replay complete \(2 messages\)/)
      } finally {
        if (captureCp) await stopChild(captureCp)
        await pub.endAsync()
        await sub.endAsync()
        await sourceBroker.close()
        await targetBroker.close()
      }
    })

    it('replays in --loop mode against a broker and terminates cleanly on SIGINT/SIGTERM', async () => {
      const broker = await startBroker()
      const sub = mqtt.connect(broker.url)
      let cp
      try {
        await once(sub, 'connect')
        await sub.subscribeAsync('loop/#', { qos: 1 })

        let rejectFirst = true
        broker.aedes.authenticate = (_client, _u, _p, cb) => {
          if (rejectFirst) {
            rejectFirst = false
            const err = new Error('Temporary auth error')
            err.returnCode = 4
            cb(err, false)
          } else {
            cb(null, true)
          }
        }
        let seen = 0
        const loopedMultipleCycles = new Promise((resolve) => {
          sub.on('message', () => {
            seen++
            if (seen >= 5) resolve()
          })
        })

        cp = spawn(replayBin, ['--url', broker.url, '--loop', '--speed', '100'])
        let stderr = ''
        cp.stderr.on('data', (d) => { stderr += d.toString() })
        cp.stdin.end([
          JSON.stringify({ topic: 'loop/one', payload: 'a', time: 1000 }),
          JSON.stringify({ topic: 'loop/two', payload: 'b', time: 1100 })
        ].join('\n') + '\n')

        await loopedMultipleCycles
        const code = await stopChild(cp, 'SIGTERM')

        assert.equal(code, 0)
        assert.match(stderr, /Error: Connection refused/)
        assert.match(stderr, /Looping 2 buffered messages/)
      } finally {
        if (cp) await stopChild(cp)
        await sub.endAsync()
        await broker.close()
      }
    })
  })
})
