import { randomUUID } from 'node:crypto'
import { env } from 'node:process'

const DEFAULT_PORTS = {
  mqtt: 1883,
  mqtts: 8883,
  ws: 80,
  wss: 443
}

const TLS_KEYS = ['ca', 'cert', 'key', 'passphrase', 'servername', 'rejectUnauthorized', 'alpnProtocols']

export function mqttOptionsFor (values = {}, environment = env) {
  const {
    MQTT_URL,
    MQTT_PROTOCOL,
    MQTT_HOST,
    MQTT_PORT,
    MQTT_USERNAME,
    MQTT_PASSWORD,
    MQTT_CLIENT_ID,
    MQTT_KEEPALIVE
  } = environment

  if (values.url !== undefined && values.url.trim() === '') {
    throw new Error('--url cannot be empty')
  }

  const rawUrl = values.url ?? (MQTT_URL || undefined)
  let protocol
  let host
  let port
  let url
  let urlUsername
  let urlPassword

  if (rawUrl !== undefined) {
    let parsed
    try {
      parsed = new URL(rawUrl)
    } catch {
      throw new Error(`Invalid MQTT URL: ${rawUrl}`)
    }

    protocol = parsed.protocol.slice(0, -1).toLowerCase()
    if (!Object.hasOwn(DEFAULT_PORTS, protocol) || !parsed.hostname) {
      throw new Error(`Unsupported MQTT URL: ${rawUrl}`)
    }

    host = parsed.hostname.startsWith('[') ? parsed.hostname.slice(1, -1) : parsed.hostname
    port = parsed.port ? Number(parsed.port) : DEFAULT_PORTS[protocol]

    if (parsed.username) urlUsername = decodeURIComponent(parsed.username)
    if (parsed.password) urlPassword = decodeURIComponent(parsed.password)

    if (parsed.username || parsed.password) {
      parsed.username = ''
      parsed.password = ''
      url = parsed.toString()
    } else {
      url = rawUrl
    }
  } else {
    protocol = String(values.protocol ?? MQTT_PROTOCOL ?? 'mqtt').replace(/:$/, '').toLowerCase()
    if (!Object.hasOwn(DEFAULT_PORTS, protocol)) {
      throw new Error(`Unsupported MQTT protocol: ${protocol}`)
    }

    host = values.host ?? MQTT_HOST ?? 'localhost'
    const rawPort = values.port ?? MQTT_PORT
    port = rawPort !== undefined && rawPort !== '' ? Number(rawPort) : DEFAULT_PORTS[protocol]
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid MQTT port: ${rawPort}`)
    }

    const formattedHost = host.includes(':') ? `[${host}]` : host
    url = `${protocol}://${formattedHost}:${port}`
  }

  const rawKeepAlive = values.keepAlive ?? (MQTT_KEEPALIVE || undefined)
  const keepAlive = rawKeepAlive !== undefined ? Number(rawKeepAlive) : 60
  if (!Number.isInteger(keepAlive) || keepAlive < 0 || keepAlive > 65535) {
    throw new Error(`Invalid MQTT keepAlive: ${rawKeepAlive}`)
  }

  const options = {
    url,
    protocol,
    host,
    port,
    clientId: values.clientId ?? (MQTT_CLIENT_ID || `mqtt-replay-${randomUUID().split('-')[0]}`),
    cleanStart: values.cleanStart ?? values.clean ?? true,
    keepAlive
  }

  const username = values.username ?? MQTT_USERNAME ?? urlUsername
  if (username !== undefined) options.username = username

  const password = values.password ?? MQTT_PASSWORD ?? urlPassword
  if (password !== undefined) options.password = password

  const tlsOpts = typeof values.tls === 'object' && values.tls !== null ? { ...values.tls } : {}
  for (const key of TLS_KEYS) {
    if (values[key] !== undefined) tlsOpts[key] = values[key]
  }
  if (Object.keys(tlsOpts).length > 0) {
    options.tls = tlsOpts
  } else if (values.tls !== undefined) {
    options.tls = Boolean(values.tls)
  }

  if (values.properties !== undefined) {
    options.properties = values.properties
  }

  return options
}
