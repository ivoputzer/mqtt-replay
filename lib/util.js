import { Buffer } from 'node:buffer'

// MQTT Topic Matcher (handles + and #)
export const topicMatches = (filter, topic) => {
  const filterArray = filter.split('/')
  const topicArray = topic.split('/')
  for (let i = 0; i < filterArray.length; i++) {
    if (filterArray[i] === '#') return true
    if (filterArray[i] !== '+' && filterArray[i] !== topicArray[i]) return false
  }
  return filterArray.length === topicArray.length
}

// Fancy Logger
export const createLogger = (silent) => {
  const colors = {
    reset: '\x1b[0m',
    blue: '\x1b[34m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    magenta: '\x1b[35m',
    cyan: '\x1b[36m'
  }

  return (label, message, color = 'blue') => {
    if (silent) return
    const timestamp = new Date().toISOString().split('T')[1].split('Z')[0]
    process.stderr.write(
      `${colors.cyan}[${timestamp}]${colors.reset} ${colors[color]}[${label}]${colors.reset} ${message}\n`
    )
  }
}

export const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

export const getMqttOpts = () => ({
  host: process.env.MQTT_HOST || 'localhost',
  port: process.env.MQTT_PORT || 1883,
  protocol: process.env.MQTT_PROTOCOL || 'mqtt',
  username: process.env.MQTT_USERNAME,
  password: process.env.MQTT_PASSWORD,
  clientId: process.env.MQTT_CLIENT_ID
})
