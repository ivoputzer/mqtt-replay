import mqtt from 'mqtt'
import readline from 'node:readline'
import { parseArgs } from 'node:util'
import { sleep, topicMatches } from '../index.js'
import { createLogger } from '../lib/logger.js'
import { replay as help } from '../lib/man.js'
import { mqttOptionsFor } from '../lib/mqtt.js'

const { values } = parseArgs({
  options: {
    speed: { type: 'string', default: '1' },
    'max-idle': { type: 'string' },
    filter: { type: 'string' },
    loop: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    silent: { type: 'boolean', short: 's' },
    help: { type: 'boolean', short: 'h' },
    url: { type: 'string' }
  }
})

if (values.help) {
  process.stderr.write(help)
  process.exit(0)
}

if (process.stdin.isTTY && !values.help) {
  process.stdout.write('No data piped to stdin. Waiting for input or use --help.')
}

const { error } = createLogger(values)
const speed = parseFloat(values.speed)
const maxIdle = values['max-idle'] ? parseInt(values['max-idle']) : Infinity
const messageBuffer = []
let lastTs = null

const client = values['dry-run'] ? null : mqtt.connect(mqttOptionsFor(values))

const publishMessage = async (msg) => {
  if (values.filter && !topicMatches(values.filter, msg.topic)) return

  if (lastTs) {
    let delta = (msg.ts - lastTs) / speed
    if (delta > maxIdle) delta = maxIdle / speed
    if (delta > 0) await sleep(delta)
  }

  log('REPLAY', `[${msg.topic}] (QoS ${msg.qos})`, 'green')

  if (!values['dry-run']) {
    client.publish(msg.topic, msg.payload, { qos: msg.qos, retain: msg.retain })
  }

  lastTs = msg.ts
}

const startReplay = async () => {
  const rl = readline.createInterface({ input: process.stdin })

  for await (const line of rl) {
    try {
      const msg = JSON.parse(line)
      if (values.loop) messageBuffer.push(msg)
      await publishMessage(msg)
    } catch (err) {
      error('Invalid JSON line skipping...')
    }
  }

  if (values.loop) {
    log('LOOP', 'Stdin closed. Restarting from memory buffer...', 'yellow')
    while (true) {
      for (const msg of messageBuffer) {
        await publishMessage(msg)
      }
    }
  } else {
    log('DONE', 'Stream ended', 'yellow')
    if (!values['dry-run']) client.end()
  }
}

if (client) {
  client.on('connect', () => {
    success('CONNECTED', `Broker: ${getMqttOpts().host}`)
    startReplay()
  })
} else {
  log('DRY-RUN', 'Simulating replay...', 'magenta')
  startReplay()
}
