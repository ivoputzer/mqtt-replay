import { env } from 'node:process'
import { randomUUID } from 'node:crypto'

export function mqttOptionsFor (values = {}, { MQTT_URL, MQTT_PROTOCOL, MQTT_HOST, MQTT_PORT, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID } = env) {
  const url = values.url ?? MQTT_URL
  if (url) return url
  return {
    protocol: MQTT_PROTOCOL || 'mqtt',
    host: MQTT_HOST || 'localhost',
    port: parseInt(MQTT_PORT || '1883', 10),
    username: MQTT_USERNAME,
    password: MQTT_PASSWORD,
    clientId: MQTT_CLIENT_ID || `mqtt-replay-${randomUUID().split('-')[0]}`,
    clean: true,
    connectTimeout: 5000
  }
}
