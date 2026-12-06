import mqtt from 'mqtt'
import { getMqttOpts, createLogger } from './lib/utils.js'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  options: {
    silent: { type: 'boolean', short: 's' }
  },
  allowPositionals: true
})

const log = createLogger(values.silent)
const topics = positionals

if (topics.length === 0) {
  log('ERROR', 'No topics provided to capture', 'magenta')
  process.exit(1)
}

const client = mqtt.connect(getMqttOpts())

client.on('connect', () => {
  log('CONNECTED', `Broker: ${getMqttOpts().host}`, 'green')
  client.subscribe(topics, (err) => {
    if (err) log('ERROR', err.message, 'magenta')
    else log('SUBSCRIBE', `Capturing: ${topics.join(', ')}`, 'yellow')
  })
})

client.on('message', (topic, payload, packet) => {
  const entry = {
    ts: Date.now(),
    topic,
    payload: payload.toString(), // Store as string for JSONL safety
    qos: packet.qos,
    retain: packet.retain
  }

  // Output JSONL to stdout
  process.stdout.write(JSON.stringify(entry) + '\n')
  log('CAPTURED', `${topic} (${payload.length} bytes)`, 'blue')
})
