#!/usr/bin/env node

import { parseArgs } from 'node:util'
import { EOL } from 'node:os'

import mqtt from 'mqtt'

import { createLogger } from '../lib/logger.js'
import { capture as help } from '../lib/man.js'
import { mqttOptionsFor } from '../lib/mqtt.js'

const { values, positionals } = parseArgs({
  options: {
    url: { type: 'string' },
    silent: { type: 'boolean', short: 's' },
    help: { type: 'boolean', short: 'h' }
  },
  allowPositionals: true
})

if (values.help) {
  process.stderr.write(help)
  process.exit()
}

const { write, meter } = createLogger(values)
const client = mqtt.connect(mqttOptionsFor(values))

client.on('connect', () => {
  write('Connected to: %s', client.options.host)
  client.subscribe(positionals, (err) => {
    if (err) write('Error: %s', err.message)
    else write('Subscribed to: %s', positionals.join(', '))
  })
})

client.on('message', (topic, packet, { qos, retain, length }) => {
  const data = JSON.stringify({ topic, qos, retain, packet, time: Date.now() }) + EOL
  meter(`${topic} (${length}B)`, Buffer.byteLength(data))
  process.stdout.write(data)
})
