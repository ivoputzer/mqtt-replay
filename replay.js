import mqtt from 'mqtt'
import readline from 'node:readline'
import { parseArgs } from 'node:util'
import { getMqttOpts, createLogger, topicMatches, sleep } from './lib/utils.js'

const { values } = parseArgs({
  options: {
    speed: { type: 'string', default: '1' },
    'max-idle': { type: 'string' },
    filter: { type: 'string' },
    loop: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    silent: { type: 'boolean', short: 's' }
  }
})

const log = createLogger(values.silent)
const speed = parseFloat(values.speed)
const maxIdle = values['max-idle'] ? parseInt(values['max-idle']) : Infinity
const messageBuffer = []
let lastTs = null

const client = values['dry-run'] ? null : mqtt.connect(getMqttOpts())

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
    } catch (e) {
      log('ERROR', 'Invalid JSON line skipping...', 'magenta')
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
    log('CONNECTED', `Broker: ${getMqttOpts().host}`, 'green')
    startReplay()
  })
} else {
  log('DRY-RUN', 'Simulating replay...', 'magenta')
  startReplay()
}
