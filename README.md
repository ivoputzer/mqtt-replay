[![ci](https://img.shields.io/github/actions/workflow/status/ivoputzer/mqtt-replay/ci.yml?style=flat-square&label=ci)](https://github.com/ivoputzer/mqtt-replay/actions/workflows/ci.yml)
[![cd](https://img.shields.io/github/actions/workflow/status/ivoputzer/mqtt-replay/cd.yml?style=flat-square&label=cd)](https://github.com/ivoputzer/mqtt-replay/actions/workflows/cd.yml)
[![dependencies](https://img.shields.io/badge/dependencies-1%20(mqisdp)-blue.svg?style=flat-square&colorB=44CC11)](package.json)
[![linter](https://img.shields.io/badge/coding%20style-neostandard-brightgreen.svg?style=flat-square)](https://github.com/neostandard/neostandard)
[![coverage](https://img.shields.io/coverallsCoverage/github/ivoputzer/mqtt-replay?branch=main&style=flat-square)](https://coveralls.io/github/ivoputzer/mqtt-replay?branch=main)


[![node](https://img.shields.io/badge/node-24%2B-blue.svg?style=flat-square)](https://nodejs.org/docs/latest-v24.x/api)
[![version](https://img.shields.io/npm/v/mqtt-replay.svg?style=flat-square&colorB=007EC6)](https://www.npmjs.com/package/mqtt-replay)
[![license](https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square&colorB=007EC6)](https://spdx.org/licenses/MIT)


# mqtt-replay
A lightweight ES2026 tool to capture and replay MQTT 5.0 traffic using UNIX pipes and JSONL, powered by [`mqisdp`](https://github.com/codin-gg/mqisdp) with zero transitive runtime dependencies.

## features
- powered by `mqisdp` (1 direct runtime dependency, 0 transitive dependencies)
- supports `mqtt://`, `mqtts://`, `ws://`, and `wss://` transports
- can subscribe to multiple topic filters at once
- preserves binary payloads, `qos` `0`/`1`/`2`, `retain`, MQTT 5.0 message properties, and timestamps
- can replay preserving timing fidelity, scaling speed, filtering topics, or remapping topic namespaces

## requirements
- Node.js >=24.0.0

## install

```sh
npm install -g mqtt-replay
```

Or run directly via `npx` / install locally as an ES module:

```sh
npm install mqtt-replay
```

### mqtt-capture

Subscribes to one or more MQTT topic filters (at QoS 2 with `retainAsPublished` so published `qos` `0`/`1`/`2`, `retain` flags, and MQTT 5.0 application properties are preserved) and streams one JSON object per message to `stdout`. Connection lifecycle, automatic reconnect/resubscribe events, and throughput meters are written exclusively to `stderr` (and silenced with `--silent` / `-s`). Exits cleanly on `SIGINT`, `SIGTERM`, or downstream pipe closure (e.g. `| head -n 10`).

```
USAGE

  mqtt-capture [options] <topic1> <topic2> | tee -a file.jsonl


ARGUMENTS

  topic                One or more MQTT topics to subscribe to (supports wildcards + and #)


OPTIONS

  --url                MQTT broker URL (default: mqtt://localhost:1883 or env MQTT_URL)

  --silent, -s         Suppress all logging to stderr (only JSONL to stdout)

  --help,   -h         Show this help screen



EXAMPLES

  mqtt-capture "sensors/#" "home/+" | tee dump.jsonl

  mqtt-capture --silent "#" > total_dump.jsonl



ENVIRONMENT VARIABLES

  MQTT_URL, MQTT_HOST, MQTT_PORT, MQTT_PROTOCOL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID, MQTT_KEEPALIVE
```

> [!TIP]
> If you need to capture a large amount of events without printing the raw JSONL stream to your terminal, redirect `stdout` (or pipe through `tee -a file.jsonl > /dev/null`):
> ```sh
> mqtt-capture "sensors/#" "home/+" | tee -a dump.jsonl > /dev/null
> ```
> Because logs go to `stderr` and JSONL goes to `stdout`, your terminal only displays live progress (`[time][count][jsonl_bytes] <topic> (<payload_bytes>)`):
> ```text
> [14:00:00.404] Connected to localhost
> [14:00:00.406] Subscribed to sensors/#, home/+
> [14:00:00.407][1][131B] sensors/boot (7B)
> [14:00:00.407][2][253B] sensors/ecoflow (4B)
> [14:00:00.408][3][374B] home/kitchen (5B)
> ```

Each captured line written to `stdout` (`dump.jsonl`) serializes the raw MQTT `Buffer` payload alongside metadata, optional MQTT 5.0 `properties`, and capture timestamp (`epoch ms`):

```json
{"topic":"sensors/boot","qos":1,"retain":true,"payload":{"type":"Buffer","data":[98,111,111,116,45,111,107]},"time":1775102726910}
{"topic":"sensors/ecoflow","qos":2,"retain":false,"payload":{"type":"Buffer","data":[10,117,0,255]},"properties":{"contentType":"application/octet-stream","userProperties":[["device","delta"]]},"time":1775102726914}
{"topic":"home/kitchen","qos":0,"retain":false,"payload":{"type":"Buffer","data":[50,49,46,53,67]},"time":1775102726918}
```

### mqtt-replay

Reads `JSONL` records from `stdin`, reconstructs binary `Buffer` payloads (`{ type: 'Buffer', data: [...] }`, UTF-8 strings, `null` empty payloads, or plain JSON values), and publishes each message with MQTT 5.0 flow-control backpressure while preserving `qos`, `retain`, MQTT 5.0 properties (`payloadFormatIndicator`, `messageExpiryInterval`, `contentType`, `responseTopic`, `correlationData`, `userProperties`), and relative timing (`time`, `date`, or `ts`). Supports speed multipliers (`--speed`), idle-gap capping (`--max-idle`), MQTT wildcard filtering (`--filter` with `+` and `#`), topic prefixing/remapping (`--remap`), memory-buffered looping (`--loop`), and broker-free simulation (`--dry-run`). Malformed JSON lines are logged and skipped without aborting playback, and `SIGINT` / `SIGTERM` shuts down cleanly.

```
USAGE

  cat file.jsonl | mqtt-replay [options]


OPTIONS

  --url                MQTT broker URL (default: mqtt://localhost:1883 or env MQTT_URL)

  --speed <n>          Replay speed multiplier (e.g. 2 for 2x, 0.5 for half speed)

  --max-idle <ms>      Capping the maximum delay between messages in milliseconds

  --filter <topic>     Only replay messages matching this topic filter

  --remap <rule>       Prefix or remap published topics (e.g. sandbox/ or prod=staging)

  --loop               When stdin ends, loop the recorded messages from memory

  --dry-run            Log what would happen without actually publishing to MQTT

  --silent, -s         Suppress all logging to stderr

  --help, -h           Show this help screen



EXAMPLES

  cat dump.jsonl | mqtt-replay --speed 2 --max-idle 5000

  cat dump.jsonl | mqtt-replay --filter "ecoflow/status" --loop



ENVIRONMENT VARIABLES

  MQTT_URL, MQTT_HOST, MQTT_PORT, MQTT_PROTOCOL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID, MQTT_KEEPALIVE
```

Replaying the `dump.jsonl` capture above writes progress exclusively to `stderr` (`[time][count][payload_bytes] <topic> (<payload_bytes>, QoS <qos>)`):

```sh
cat dump.jsonl | mqtt-replay --speed 2 --max-idle 5000
```

```text
[14:05:12.102] Connected to localhost
[14:05:12.103][1][7B] sensors/boot (7B, QoS 1)
[14:05:12.105][2][11B] sensors/ecoflow (4B, QoS 2)
[14:05:12.108][3][16B] home/kitchen (5B, QoS 0)
[14:05:12.109] Replay complete (3 messages)
```

> [!TIP]
> Combine `--dry-run`, `--filter`, and `--remap` to preview matching topics and timing from a dump without connecting to a broker:
> ```sh
> cat dump.jsonl | mqtt-replay --dry-run --filter "sensors/+" --remap "sensors=staging/sensors" --speed 10
> ```
> ```text
> [14:06:00.010] Dry-run mode
> [14:06:00.011][1][7B] staging/sensors/boot (7B, QoS 1)
> [14:06:00.012][2][11B] staging/sensors/ecoflow (4B, QoS 2)
> [14:06:00.012] Replay complete (2 messages)
> ```

## api

```js
import {
  topicMatches,
  remapTopic,
  calculateDelay,
  normalizePayload,
  normalizeProperties,
  sleep
} from 'mqtt-replay'

topicMatches('sensors/+/temp', 'sensors/kitchen/temp') // true
remapTopic('sensors/kitchen/temp', 'sensors=staging/sensors') // 'staging/sensors/kitchen/temp'
calculateDelay(2000, 1000, 2, 500) // 250
normalizePayload({ type: 'Buffer', data: [10, 117, 0, 255] }) // <Buffer 0a 75 00 ff>
normalizeProperties({ contentType: 'application/json', topicAlias: 1 }) // { contentType: 'application/json' }
await sleep(100, { signal: AbortSignal.timeout(500) })
```

- `topicMatches(filter, topic)`: MQTT 5.0 topic filter matching (`+`, `#`, and `$`-prefix isolation).
- `remapTopic(topic, rule)`: prefixes (`'sandbox/'`) or remaps (`'from=to'`) topic namespaces on segment boundaries.
- `calculateDelay(currentTs, lastTs, speed = 1, maxIdle = null)`: computes scaled inter-frame delay in milliseconds.
- `normalizePayload(payload)`: reconstructs serialized `{ type: 'Buffer', data }` objects, `null` empty payloads, `Buffer`/UTF-8 values, or JSON objects.
- `normalizeProperties(input)`: extracts end-to-end MQTT 5.0 `PUBLISH` properties (`payloadFormatIndicator`, `messageExpiryInterval`, `contentType`, `responseTopic`, `correlationData`, `userProperties`) and strips hop-by-hop properties.
- `sleep(ms, options)`: promise-based timer supporting `{ signal }` (`AbortSignal`) cancellation.

## license

[MIT](./LICENSE)
