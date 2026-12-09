[![ci](https://img.shields.io/github/actions/workflow/status/ivoputzer/mqtt-replay/ci.yml?style=flat-square&label=ci)](https://github.com/ivoputzer/mqtt-replay/actions/workflows/ci.yml)
[![cd](https://img.shields.io/github/actions/workflow/status/ivoputzer/mqtt-replay/cd.yml?style=flat-square&label=cd)](https://github.com/ivoputzer/mqtt-replay/actions/workflows/cd.yml)
[![dependencies](https://img.shields.io/badge/dependencies-1-blue.svg?style=flat-square&colorB=44CC11)](package.json)
[![linter](https://img.shields.io/badge/coding%20style-neostandard-brightgreen.svg?style=flat-square)](https://github.com/neostandard/neostandard)
[![semver](https://img.shields.io/badge/semver-testbump-brightgreen.svg?style=flat-square)](https://github.com/ivoputzer/testbump)
[![coverage](https://img.shields.io/coverallsCoverage/github/ivoputzer/mqtt-replay?branch=main&style=for-the-badge)](https://coveralls.io/github/ivoputzer/mqtt-replay?branch=main)


[![node](https://img.shields.io/badge/node-22.16%2B-blue.svg?style=flat-square)](https://nodejs.org/docs/latest-v22.x/api)
[![version](https://img.shields.io/npm/v/mqtt-replay.svg?style=flat-square&colorB=007EC6)](https://www.npmjs.com/package/mqtt-replay)
[![license](https://img.shields.io/badge/license-WTFNMFPL-blue.svg?style=flat-square&colorB=007EC6)](https://spdx.org/licenses/WTFNMFPL)


# mqtt-replay
A lightweight ES6 tool to capture and replay MQTT traffic using UNIX pipes and JSONL.

## features
- can subscribe to multiple topics at once
- preserves timestamps
- can replay preserving fidelity or by speeding up execution

## requirements
- Node.js >=20.12.0

### mqtt-capture

Subscribes to one or more MQTT topic filters (at QoS 2 so published `qos` `0`/`1`/`2` and `retain` flags are preserved) and streams one JSON object per message to `stdout`. Connection lifecycle, automatic reconnect/resubscribe events, and throughput meters are written exclusively to `stderr` (and silenced with `--silent` / `-s`). Exits cleanly on `SIGINT`, `SIGTERM`, or downstream pipe closure (e.g. `| head -n 10`).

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

  MQTT_URL, MQTT_HOST, MQTT_PORT, MQTT_PROTOCOL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID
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

Each captured line written to `stdout` (`dump.jsonl`) serializes the raw MQTT `Buffer` payload alongside metadata and capture timestamp (`epoch ms`):

```json
{"topic":"sensors/boot","qos":1,"retain":true,"payload":{"type":"Buffer","data":[98,111,111,116,45,111,107]},"time":1775102726910}
{"topic":"sensors/ecoflow","qos":2,"retain":false,"payload":{"type":"Buffer","data":[10,117,0,255]},"time":1775102726914}
{"topic":"home/kitchen","qos":0,"retain":false,"payload":{"type":"Buffer","data":[50,49,46,53,67]},"time":1775102726918}
```

### mqtt-replay
```
USAGE

  cat file.jsonl | mqtt-replay [options]


OPTIONS

  --url                MQTT broker URL (default: mqtt://localhost:1883 or env MQTT_URL)

  --speed <n>          Replay speed multiplier (e.g. 2 for 2x, 0.5 for half speed)

  --max-idle <ms>      Capping the maximum delay between messages in milliseconds

  --filter <topic>     Only replay messages matching this topic filter

  --loop               When stdin ends, loop the recorded messages from memory

  --dry-run            Log what would happen without actually publishing to MQTT

  --silent, -s         Suppress all logging to stderr

  --help, -h           Show this help screen



EXAMPLES

  cat dump.jsonl | mqtt-replay --speed 2 --max-idle 5000

  cat dump.jsonl | mqtt-replay --filter "ecoflow/status" --loop



ENVIRONMENT VARIABLES

  MQTT_URL, MQTT_HOST, MQTT_PORT, MQTT_PROTOCOL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID
```
