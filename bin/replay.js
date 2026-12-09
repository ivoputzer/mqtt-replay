#!/usr/bin/env node

import { Buffer } from 'node:buffer'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

import mqtt from 'mqtt'

import { calculateDelay, normalizePayload, topicMatches } from '../index.js'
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

if (!values['dry-run'] && values.url !== undefined && values.url.trim() === '') {
  console.error('Error: --url cannot be empty')
  process.exit(1)
}

let client = null
if (!values['dry-run']) {
  try {
    client = mqtt.connect(mqttOptionsFor(values))
  } catch (err) {
    console.error(`Error: ${err.message}`)
    process.exit(1)
  }
}

const log = values.silent ? () => {} : console.error
const messageBuffer = []
let lastTs = null
let count = 0
let bytes = 0
let timer

function wait (ms) {
  return new Promise((resolve) => {
    timer = setTimeout(resolve, ms)
  })
}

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
  clearTimeout(timer)
  if (client) {
    client.end(!client.connected, () => {
      process.exit(0)
    })
  } else {
    process.exit(0)
  }
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)

async function publishMessage (msg) {
  const ts = msg.time ?? msg.date ?? msg.ts ?? null
  const delay = calculateDelay(ts, lastTs, speed, maxIdle)
  if (delay > 0) await wait(delay)

  const payload = normalizePayload(msg.payload)
  const qos = msg.qos ?? 0
  const retain = Boolean(msg.retain)
  const len = Buffer.byteLength(payload)
  bytes += len
  log('[%s][%d][%s] %s (%dB, QoS %d)', formatTime(), ++count, formatBytes(bytes), msg.topic, len, qos)

  if (client) {
    await new Promise((resolve) => {
      client.publish(msg.topic, payload, { qos, retain }, resolve)
    })
  }

  if (ts !== null) lastTs = ts
}

async function startReplay () {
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
      await wait(0)
    }
  } else {
    log('[%s] Replay complete (%d messages)', formatTime(), count)
    shutdown()
  }
}

if (client) {
  client.on('connect', () => {
    log('[%s] Connected to %s', formatTime(), client.options.host)
  })
  client.on('error', (err) => {
    log('[%s] Error: %s', formatTime(), err.message)
  })
  client.once('connect', () => {
    startReplay()
  })
} else {
  log('[%s] Dry-run mode', formatTime())
  startReplay()
}
