import { Buffer } from 'node:buffer'

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function topicMatches (filter, topic) {
  if (typeof filter !== 'string' || typeof topic !== 'string' || !filter || !topic) {
    return false
  }

  const filterLevels = filter.split('/')
  const topicLevels = topic.split('/')

  if (topic.startsWith('$') && (filterLevels[0] === '+' || filterLevels[0] === '#')) {
    return false
  }

  for (let i = 0; i < filterLevels.length; i++) {
    const level = filterLevels[i]

    if (level === '#') {
      return i === filterLevels.length - 1
    }

    if (level.length > 1 && (level.includes('+') || level.includes('#'))) {
      return false
    }

    if (i >= topicLevels.length) {
      return false
    }

    if (level !== '+' && level !== topicLevels[i]) {
      return false
    }
  }

  return filterLevels.length === topicLevels.length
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

  if (typeof payload === 'object' && payload.type === 'Buffer' && Array.isArray(payload.data)) {
    return Buffer.from(payload.data)
  }

  return JSON.stringify(payload)
}
