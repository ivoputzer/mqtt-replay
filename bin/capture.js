#!/usr/bin/env node

import process from 'node:process'
import { parseArgs } from 'node:util'

import mqtt from 'mqtt'

import { capture as help } from '../lib/man.js'
import { mqttOptionsFor } from '../lib/mqtt.js'

let parsed
try {
  parsed = parseArgs({
    options: {
      url: { type: 'string' },
      silent: { type: 'boolean', short: 's', default: false },
      help: { type: 'boolean', short: 'h', default: false }
    },
    allowPositionals: true
  })
} catch (err) {
  console.error(`Error: ${err.message}`)
  process.exit(1)
}

const { values, positionals } = parsed

if (values.help) {
  process.stderr.write(help)
  process.exit(0)
}

if (positionals.length === 0) {
  console.error('Error: at least one topic is required (see --help)')
  process.exit(1)
}

if (values.url !== undefined && values.url.trim() === '') {
  console.error('Error: --url cannot be empty')
  process.exit(1)
}

let client
try {
  client = mqtt.connect(mqttOptionsFor(values))
} catch (err) {
  console.error(`Error: ${err.message}`)
  process.exit(1)
}

const log = values.silent ? () => {} : console.error
let count = 0
let bytes = 0
let closing = false

function formatBytes (n) {
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(n) / Math.log(1024))
  return `${parseFloat((n / (1024 ** i)).toFixed(1))}${sizes[i]}`
}

function formatTime () {
  return new Date().toISOString().slice(11, -1)
}

function shutdown () {
  if (closing) return
  closing = true
  client.end(!client.connected, () => {
    process.exit(0)
  })
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
process.stdout.on('error', shutdown)

client.on('connect', () => {
  log('[%s] Connected to %s', formatTime(), client.options.host)
  client.subscribe(positionals, { qos: 2 }, (err) => {
    if (err) log('[%s] Subscribe error: %s', formatTime(), err.message)
    else log('[%s] Subscribed to %s', formatTime(), positionals.join(', '))
  })
})

client.on('error', (err) => {
  log('[%s] Error: %s', formatTime(), err.message)
})

client.on('message', (topic, payload, { qos, retain }) => {
  const data = JSON.stringify({ topic, qos, retain, payload, time: Date.now() }) + '\n'
  bytes += Buffer.byteLength(data)
  log('[%s][%d][%s] %s (%dB)', formatTime(), ++count, formatBytes(bytes), topic, payload.length)
  process.stdout.write(data)
})
