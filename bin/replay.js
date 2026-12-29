#!/usr/bin/env node

import { Buffer } from 'node:buffer'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

import { connect } from 'mqisdp'

import { calculateDelay, normalizePayload, normalizeProperties, remapTopic, sleep, topicMatches } from '../index.js'
import { replay as help } from '../lib/man.js'
import { mqttOptionsFor } from '../lib/mqtt.js'

let parsed
try {
  parsed = parseArgs({
    options: {
      url: { type: 'string' },
      speed: { type: 'string', default: '1' },
      'max-idle': { type: 'string' },
      filter: { type: 'string' },
      remap: { type: 'string' },
      loop: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      silent: { type: 'boolean', short: 's', default: false },
      help: { type: 'boolean', short: 'h', default: false }
    }
  })
} catch (err) {
  console.error(`Error: ${err.message}`)
  process.exit(1)
}

const { values } = parsed

if (values.help) {
  process.stderr.write(help)
  process.exit(0)
}

if (process.stdin.isTTY) {
  console.error('Error: no JSONL data piped to stdin (see --help)')
  process.exit(1)
}

const speed = Number(values.speed)
if (values.speed.trim() === '' || !Number.isFinite(speed) || speed <= 0) {
  console.error('Error: --speed must be a positive number')
  process.exit(1)
}

let maxIdle = null
if (values['max-idle'] !== undefined) {
  maxIdle = Number(values['max-idle'])
  if (values['max-idle'].trim() === '' || !Number.isFinite(maxIdle) || maxIdle < 0) {
    console.error('Error: --max-idle must be a non-negative number')
    process.exit(1)
  }
}

if (values.remap !== undefined && (values.remap.trim() === '' || values.remap.endsWith('='))) {
  console.error('Error: --remap must be a non-empty prefix or from=to mapping')
  process.exit(1)
}

let options = null
if (!values['dry-run']) {
  try {
    options = mqttOptionsFor(values)
  } catch (err) {
    console.error(`Error: ${err.message}`)
    process.exit(1)
  }
}

const ac = new AbortController()
const log = values.silent ? () => {} : console.error
const messageBuffer = []
let client = null
let lastTs = null
let count = 0
let bytes = 0

function formatBytes (n) {
  if (n === 0) return '0B'
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(n) / Math.log(1024))
  return `${parseFloat((n / (1024 ** i)).toFixed(1))}${sizes[i]}`
}

function formatTime () {
  return new Date().toISOString().slice(11, -1)
}

function shutdown () {
  ac.abort()
  process.stdin.destroy()
  if (client) client.disconnect()
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)

async function publishMessage (msg) {
  const ts = msg.time ?? msg.date ?? msg.ts ?? null
  const delay = calculateDelay(ts, lastTs, speed, maxIdle)
  if (delay > 0) await sleep(delay, { signal: ac.signal })

  const topic = remapTopic(msg.topic, values.remap)
  const payload = normalizePayload(msg.payload)
  const properties = normalizeProperties(msg.properties ?? msg)
  const qos = msg.qos ?? 0
  const retain = Boolean(msg.retain)
  const len = Buffer.byteLength(payload)
  bytes += len
  log('[%s][%d][%s] %s (%dB, QoS %d)', formatTime(), ++count, formatBytes(bytes), topic, len, qos)

  if (client) {
    await client.publish(topic, payload, { qos, retain, properties })
  }

  if (ts !== null) lastTs = ts
}

try {
  if (options) {
    while (!client) {
      try {
        client = await connect(options)
      } catch (err) {
        log('[%s] Error: %s', formatTime(), err.message)
        await sleep(200, { signal: ac.signal })
      }
    }
    log('[%s] Connected to %s', formatTime(), options.host)
  } else {
    log('[%s] Dry-run mode', formatTime())
  }

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })

  for await (const line of rl) {
    if (!line.trim()) continue

    let msg
    try {
      msg = JSON.parse(line)
    } catch {
      log('[%s] Skipping invalid JSON line', formatTime())
      continue
    }

    if (typeof msg?.topic !== 'string' || !msg.topic) {
      log('[%s] Skipping message without valid topic', formatTime())
      continue
    }

    if (values.filter && !topicMatches(values.filter, msg.topic)) continue
    if (values.loop) messageBuffer.push(msg)

    await publishMessage(msg)
  }

  if (values.loop && messageBuffer.length > 0) {
    while (true) {
      log('[%s] Looping %d buffered messages', formatTime(), messageBuffer.length)
      lastTs = null
      for (const msg of messageBuffer) {
        await publishMessage(msg)
      }
      await sleep(0, { signal: ac.signal })
    }
  } else {
    log('[%s] Replay complete (%d messages)', formatTime(), count)
    if (client) await client.disconnect()
  }
} catch (err) {
  if (!ac.signal.aborted) {
    console.error(`Error: ${err.message}`)
    await client.disconnect()
    process.exit(1)
  }
}
