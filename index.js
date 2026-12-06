export const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

export const topicMatches = (filter, topic) => {
  if (filter === topic) return true

  const filterArray = filter.split('/')
  const topicArray = topic.split('/')

  for (let i = 0; i < filterArray.length; i++) {
    if (filterArray[i] === '#') return true
    if (filterArray[i] !== '+' && filterArray[i] !== topicArray[i]) return false
  }

  return filterArray.length === topicArray.length
}

export const calculateDelay = (currentTs, lastTs, speed, maxIdle) => {
  if (!lastTs) return 0
  let delta = (currentTs - lastTs) / speed
  if (maxIdle && delta > maxIdle / speed) {
    delta = maxIdle / speed
  }
  return Math.max(0, delta)
}

// import { Buffer } from 'node:buffer'

// // MQTT Topic Matcher (handles + and #)
// export const topicMatches = (filter, topic) => {
//   const filterArray = filter.split('/')
//   const topicArray = topic.split('/')
//   for (let i = 0; i < filterArray.length; i++) {
//     if (filterArray[i] === '#') return true
//     if (filterArray[i] !== '+' && filterArray[i] !== topicArray[i]) return false
//   }
//   return filterArray.length === topicArray.length
// }
