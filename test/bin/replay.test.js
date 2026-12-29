import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import process from 'node:process'
import { describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { connect, createServer } from 'mqisdp'

const captureBin = fileURLToPath(new URL('../../bin/capture.js', import.meta.url))
const replayBin = fileURLToPath(new URL('../../bin/replay.js', import.meta.url))
const replayBinUrl = pathToFileURL(replayBin).href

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

    it('exits 1 on invalid --speed, --max-idle, --remap, or --url values', () => {
      const invalidCases = [
        ['--speed', '0'],
        ['--speed', '-2'],
        ['--speed', 'abc'],
        ['--speed', '   '],
        ['--max-idle', '-1'],
        ['--max-idle', 'abc'],
        ['--max-idle', ''],
        ['--remap', ''],
        ['--remap', '   '],
        ['--remap', 'sensors='],
        ['--url', ''],
        ['--url', 'not-a-url'],
        ['--url', 'http://127.0.0.1:1883']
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
    it('parses JSONL, skips malformed lines, filters/remaps topics, and writes exclusively to stderr', () => {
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
        [replayBin, '--dry-run', '--filter', 'sensors/+', '--remap', 'sensors=replayed/sensors', '--speed', '10', '--max-idle', '50'],
        { input, encoding: 'utf8' }
      )

      assert.equal(res.status, 0)
      assert.equal(res.stdout, '')
      assert.match(res.stderr, /Dry-run mode/)
      assert.match(res.stderr, /Skipping invalid JSON line/)
      assert.match(res.stderr, /Skipping message without valid topic/)
      assert.match(res.stderr, /\[1\]\[0B\] replayed\/sensors\/clear \(0B, QoS 0\)/)
      assert.match(res.stderr, /\[3\]\[3B\] replayed\/sensors\/temp \(2B, QoS 1\)/)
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
    it('replays capture output preserving binary/UTF-8 payloads, QoS 0/1/2, retain, backpressure, remap, and MQTT 5.0 properties', async () => {
      await using sourceBroker = createServer()
      await using targetBroker = createServer({ receiveMaximum: 2 })
      const sourcePort = await sourceBroker.listen(0, '127.0.0.1')
      const targetPort = await targetBroker.listen(0, '127.0.0.1')
      const sourceUrl = `mqtt://127.0.0.1:${sourcePort}`
      const targetUrl = `mqtt://127.0.0.1:${targetPort}`

      await using pub = await connect(sourceUrl)
      await using sub = await connect(targetUrl)
      await using targetSub = await sub.subscribe('#', { qos: 2, retainAsPublished: true })
      let captureCp

      try {
        const captureConnected = once(sourceBroker, 'client')
        captureCp = spawn(captureBin, ['-s', '--url', sourceUrl, 'ecoflow/#'])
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

        const [captureSession] = await captureConnected
        while (captureSession.subs.size === 0) {
          await new Promise((resolve) => setTimeout(resolve, 5))
        }

        const protoBytes = Buffer.from([0x0a, 0x75, 0x00, 0xff, 0x42])
        const corrBytes = Buffer.from([0x01, 0x02, 0x03])
        await pub.publish('ecoflow/protobuf', protoBytes, {
          qos: 2,
          retain: true,
          properties: {
            payloadFormatIndicator: 0,
            messageExpiryInterval: 300,
            contentType: 'application/x-protobuf',
            responseTopic: 'ecoflow/ack',
            correlationData: corrBytes,
            userProperties: [['sn', 'R331'], ['unit', 'W']]
          }
        })
        await waitForCapturedLines(1)

        await pub.publish('ecoflow/status', 'charging', {
          qos: 1,
          properties: { payloadFormatIndicator: 1, contentType: 'text/plain' }
        })
        await waitForCapturedLines(2)

        await pub.publish('ecoflow/ping', 'alive', { qos: 0 })
        await waitForCapturedLines(3)
        await stopChild(captureCp, 'SIGTERM')

        const received = new Map()
        const collectMessages = (async () => {
          for await (const pkt of targetSub) {
            received.set(pkt.topic, pkt)
            if (received.size === 3) break
          }
        })()

        const replayCp = spawn(replayBin, [
          '--url', targetUrl,
          '--remap', 'ecoflow=mirror/ecoflow',
          '--speed', '20',
          '--max-idle', '15'
        ])
        let replayStderr = ''
        replayCp.stderr.on('data', (d) => { replayStderr += d.toString() })
        replayCp.stdin.end(capturedJsonl)

        const [exitCode] = await Promise.all([
          once(replayCp, 'close').then(([code]) => code),
          collectMessages
        ])

        assert.equal(exitCode, 0)

        const protobufMsg = received.get('mirror/ecoflow/protobuf')
        assert.ok(protobufMsg)
        assert.equal(protobufMsg.qos, 2)
        assert.equal(protobufMsg.retain, true)
        assert.deepEqual(protobufMsg.payload, protoBytes)
        assert.equal(protobufMsg.properties.payloadFormatIndicator, 0)
        assert.equal(protobufMsg.properties.messageExpiryInterval, 300)
        assert.equal(protobufMsg.properties.contentType, 'application/x-protobuf')
        assert.equal(protobufMsg.properties.responseTopic, 'ecoflow/ack')
        assert.deepEqual(protobufMsg.properties.correlationData, corrBytes)
        assert.deepEqual(protobufMsg.properties.userProperties, [['sn', 'R331'], ['unit', 'W']])

        const statusMsg = received.get('mirror/ecoflow/status')
        assert.ok(statusMsg)
        assert.equal(statusMsg.qos, 1)
        assert.equal(statusMsg.retain, false)
        assert.equal(statusMsg.payload.toString(), 'charging')
        assert.equal(statusMsg.properties.payloadFormatIndicator, 1)
        assert.equal(statusMsg.properties.contentType, 'text/plain')

        const pingMsg = received.get('mirror/ecoflow/ping')
        assert.ok(pingMsg)
        assert.equal(pingMsg.qos, 0)
        assert.equal(pingMsg.payload.toString(), 'alive')

        await using lateJoiner = await connect(targetUrl)
        await using retainedSub = await lateJoiner.subscribe('mirror/ecoflow/protobuf', { qos: 2 })
        const { value: retainedPkt } = await retainedSub[Symbol.asyncIterator]().next()
        assert.equal(retainedPkt.retain, true)
        assert.deepEqual(retainedPkt.payload, protoBytes)

        assert.match(replayStderr, /Connected to 127\.0\.0\.1/)
        assert.match(replayStderr, /Replay complete \(3 messages\)/)
      } finally {
        if (captureCp) await stopChild(captureCp)
      }
    })

    it('replays in --loop mode against a broker after transient auth error and terminates cleanly on SIGTERM', async () => {
      let rejectNext = false
      await using broker = createServer({
        authenticate: () => {
          if (rejectNext) {
            rejectNext = false
            return false
          }
          return true
        }
      })
      const port = await broker.listen(0, '127.0.0.1')
      const url = `mqtt://127.0.0.1:${port}`
      await using sub = await connect(url)
      await using loopSub = await sub.subscribe('loop/#', { qos: 1 })
      rejectNext = true

      let cp
      try {
        const loopedMultipleCycles = (async () => {
          let seen = 0
          for await (const pkt of loopSub) {
            assert.match(pkt.topic, /^loop\//)
            if (++seen >= 5) break
          }
        })()

        cp = spawn(replayBin, ['--url', url, '--loop', '--speed', '100'])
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
      }
    })

    it('propagates broker publish errors cleanly to stderr and exits 1', async () => {
      await using broker = createServer({
        authorizePublish: () => false
      })
      const port = await broker.listen(0, '127.0.0.1')
      const url = `mqtt://127.0.0.1:${port}`

      const cp = spawn(replayBin, ['--url', url])
      let stdout = ''
      let stderr = ''
      cp.stdout.on('data', (d) => { stdout += d.toString() })
      cp.stderr.on('data', (d) => { stderr += d.toString() })
      cp.stdin.end(JSON.stringify({ topic: 'forbidden/topic', qos: 1, payload: 'denied' }) + '\n')

      const [code] = await once(cp, 'close')
      assert.equal(code, 1)
      assert.equal(stdout, '')
      assert.match(stderr, /Error: PUBACK rejected/)
    })
  })
})
