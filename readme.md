[![ci](https://img.shields.io/github/actions/workflow/status/ivoputzer/mqtt-replay/ci.yml?branch=main&style=flat-square)](https://github.com/ivoputzer/mqtt-replay/actions)

[![dependencies](https://img.shields.io/badge/dynamic/json?url=https://raw.githubusercontent.com/ivoputzer/mqtt-replay/main/package.json&query=$.dependencies.length()&label=dependencies&color=44CC11&style=flat-square)](https://github.com/ivoputzer/mqtt-replay/blob/main/package.json)

[![style](https://img.shields.io/badge/code%20style-standard-brightgreen.svg?style=flat-square)](https://standardjs.com)

[![coverage](https://img.shields.io/coveralls/github/ivoputzer/mqtt-replay?style=flat-square)](https://coveralls.io/github/ivoputzer/mqtt-replay)

[![node](https://img.shields.io/badge/dynamic/json?url=https://raw.githubusercontent.com/ivoputzer/mqtt-replay/main/package.json&query=$.engines.node&label=node&color=blue&style=flat-square)](https://nodejs.org)

[![version](https://img.shields.io/npm/v/mqtt-replay.svg?style=flat-square&color=007EC6)](https://www.npmjs.com/package/mqtt-replay)

[![license](https://img.shields.io/npm/l/mqtt-replay.svg?style=flat-square&color=007EC6)](https://github.com/ivoputzer/mqtt-replay/blob/main/LICENSE)

# mqtt-replay
A lightweight ES6 tool to capture and replay MQTT traffic using UNIX pipes and JSONL.

## features
- can subscribe to multiple topics at once
- preserves timestamps
- can replay preserving fidelity or by speeding up execution

## requirements
- Node.js >=20.12.0

> [!TIP]
> If you need to capture a large amount of events and dont want to congest your terminal, use the following command:
> ```
> mqtt-capture topic/#  | tee -a file.jsonl > /dev/null
> ```
This makes sure you're seeing only the logs and not the entire buffer that is being written to file.

### mqtt-caputre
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
