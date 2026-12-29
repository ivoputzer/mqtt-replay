#!/usr/bin/env node

import { Buffer } from 'node:buffer'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { connect } from 'mqisdp'

import { normalizeProperties, sleep } from '../index.js'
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

let options
try {
  options = mqttOptionsFor(values)
} catch (err) {
  console.error(`Error: ${err.message}`)
  process.exit(1)
}

const ac = new AbortController()
const log = values.silent ? () => {} : console.error
let client = null
let count = 0
let bytes = 0

function formatBytes (n) {
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(n) / Math.log(1024))
  return `${parseFloat((n / (1024 ** i)).toFixed(1))}${sizes[i]}`
}

function formatTime () {
  return new Date().toISOString().slice(11, -1)
}

function shutdown () {
  ac.abort()
  if (client) client.disconnect()
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
process.stdout.once('error', shutdown)

const onError = (err) => {
  log('[%s] Error: %s', formatTime(), err.message)
}

try {
  while (!ac.signal.aborted) {
    try {
      client = await connect(options)
    } catch (err) {
      log('[%s] Error: %s', formatTime(), err.message)
      await sleep(200, { signal: ac.signal })
      continue
    }

    client.once('error', onError)
    log('[%s] Connected to %s', formatTime(), options.host)

    let sub
    try {
      sub = await client.subscribe(positionals, { qos: 2, retainAsPublished: true })
    } catch (err) {
      client.off('error', onError)
      log('[%s] Subscribe error: %s', formatTime(), err.message)
      await client.disconnect()
      await sleep(200, { signal: ac.signal })
      continue
    }

    log('[%s] Subscribed to %s', formatTime(), positionals.join(', '))

    for await (const pkt of sub) {
      const properties = normalizeProperties(pkt.properties)
      const data = JSON.stringify({
        topic: pkt.topic,
        qos: pkt.qos,
        retain: pkt.retain,
        payload: pkt.payload,
        properties,
        time: Date.now()
      }) + '\n'
      bytes += Buffer.byteLength(data)
      log('[%s][%d][%s] %s (%dB)', formatTime(), ++count, formatBytes(bytes), pkt.topic, pkt.payload.length)
      process.stdout.write(data)
    }

    client.off('error', onError)
  }
} catch {}
