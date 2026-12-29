import { styleText } from 'node:util'

const header = (text) => styleText(['bold', 'underline'], `\n${text.toUpperCase()}\n`)
const opt = (name, desc) => `  ${styleText('cyan', name.padEnd(20))} ${desc}\n`
const ex = (text) => `  ${styleText('italic', text)}\n`

export const capture = `${header('Usage')}
  mqtt-capture [options] <topic1> <topic2> | tee -a file.jsonl

${header('Arguments')}
  topic                One or more MQTT topics to subscribe to (supports wildcards + and #)

${header('Options')}
${opt('--url', 'MQTT broker URL (default: mqtt://localhost:1883 or env MQTT_URL)')}
${opt('--silent, -s', 'Suppress all logging to stderr (only JSONL to stdout)')}
${opt('--help,   -h', 'Show this help screen')}

${header('Examples')}
${ex('mqtt-capture "sensors/#" "home/+" | tee dump.jsonl')}
${ex('mqtt-capture --silent "#" > total_dump.jsonl')}

${header('Environment Variables')}
  MQTT_URL, MQTT_HOST, MQTT_PORT, MQTT_PROTOCOL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID, MQTT_KEEPALIVE

`

export const replay = `${header('Usage')}
  cat file.jsonl | mqtt-replay [options]

${header('Options')}
${opt('--url', 'MQTT broker URL (default: mqtt://localhost:1883 or env MQTT_URL)')}
${opt('--speed <n>', 'Replay speed multiplier (e.g. 2 for 2x, 0.5 for half speed)')}
${opt('--max-idle <ms>', 'Capping the maximum delay between messages in milliseconds')}
${opt('--filter <topic>', 'Only replay messages matching this topic filter')}
${opt('--remap <rule>', 'Prefix or remap published topics (e.g. sandbox/ or prod=staging)')}
${opt('--loop', 'When stdin ends, loop the recorded messages from memory')}
${opt('--dry-run', 'Log what would happen without actually publishing to MQTT')}
${opt('--silent, -s', 'Suppress all logging to stderr')}
${opt('--help, -h', 'Show this help screen')}

${header('Examples')}
${ex('cat dump.jsonl | mqtt-replay --speed 2 --max-idle 5000')}
${ex('cat dump.jsonl | mqtt-replay --filter "ecoflow/status" --loop')}

${header('Environment Variables')}
  MQTT_URL, MQTT_HOST, MQTT_PORT, MQTT_PROTOCOL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID, MQTT_KEEPALIVE

`
