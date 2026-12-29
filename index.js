import { Buffer } from 'node:buffer'
import { setTimeout as delay } from 'node:timers/promises'

import { matchTopic } from 'mqisdp'

const PUBLISH_SCALAR_PROPS = [
  'payloadFormatIndicator',
  'messageExpiryInterval',
  'contentType',
  'responseTopic'
]

function isSerializedBuffer (value) {
  return typeof value === 'object' && value !== null && value.type === 'Buffer' && Array.isArray(value.data)
}

export const sleep = (ms, options) => delay(ms, undefined, options)

export const topicMatches = matchTopic

export function remapTopic (topic, rule) {
  if (rule === undefined || rule === null) return topic
  if (typeof rule !== 'string' || rule.trim() === '' || rule.endsWith('=')) {
    throw new RangeError('remap rule must be a non-empty prefix or from=to mapping')
  }

  const eq = rule.indexOf('=')
  if (eq === -1) {
    const prefix = rule.endsWith('/') ? rule.slice(0, -1) : rule
    return `${prefix}/${topic}`
  }

  const from = rule.slice(0, eq)
  const to = rule.slice(eq + 1)

  if (from.endsWith('/')) {
    return topic.startsWith(from) ? `${to}${topic.slice(from.length)}` : topic
  }

  if (topic === from) return to
  if (topic.startsWith(`${from}/`)) return `${to}${topic.slice(from.length)}`
  return topic
}

export function calculateDelay (currentTs, lastTs, speed = 1, maxIdle = null) {
  if (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0) {
    throw new RangeError('speed must be a positive finite number')
  }

  if (maxIdle !== null && maxIdle !== undefined) {
    if (typeof maxIdle !== 'number' || Number.isNaN(maxIdle) || maxIdle < 0) {
      throw new RangeError('maxIdle must be a non-negative number')
    }
  }

  if (typeof currentTs !== 'number' || typeof lastTs !== 'number' || !Number.isFinite(currentTs) || !Number.isFinite(lastTs)) {
    return 0
  }

  let gap = Math.max(0, currentTs - lastTs)
  if (maxIdle !== null && maxIdle !== undefined && gap > maxIdle) {
    gap = maxIdle
  }

  return gap / speed
}

export function normalizePayload (payload) {
  if (Buffer.isBuffer(payload) || typeof payload === 'string') {
    return payload
  }

  if (payload === null || payload === undefined) {
    return Buffer.alloc(0)
  }

  if (isSerializedBuffer(payload)) {
    return Buffer.from(payload.data)
  }

  return JSON.stringify(payload)
}

export function normalizeProperties (input) {
  if (!input || typeof input !== 'object') return undefined

  const out = {}
  let count = 0

  for (const key of PUBLISH_SCALAR_PROPS) {
    if (input[key] !== undefined) {
      out[key] = input[key]
      count++
    }
  }

  if (input.correlationData !== undefined && input.correlationData !== null) {
    const cd = input.correlationData
    out.correlationData = isSerializedBuffer(cd) ? Buffer.from(cd.data) : cd
    count++
  }

  if (input.userProperties !== undefined && input.userProperties !== null) {
    const pairs = Array.isArray(input.userProperties)
      ? input.userProperties.map(([k, v]) => [String(k), String(v)])
      : Object.entries(input.userProperties).flatMap(([k, v]) =>
        Array.isArray(v) ? v.map((item) => [k, String(item)]) : [[k, String(v)]]
      )
    if (pairs.length > 0) {
      out.userProperties = pairs
      count++
    }
  }

  return count > 0 ? out : undefined
}
