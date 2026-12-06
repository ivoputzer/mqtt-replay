import { stderr } from 'node:process'
import { EOL } from 'node:os'
import { format, styleText } from 'node:util'

function formatBytes (bytes) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + sizes[i]
}

function formatTime (date) {
  return date.toISOString().slice(11, -1)
}

export const createLogger = ({ silent }) => {
  const write = silent ? Function.prototype : console.error
  let lines = 0
  let size = 0
  return {
    write () {},
    error () {},
    meter (message, bytes) {
      size += bytes
      write('[%s][%s][%s] %s', formatTime(new Date()), ++lines, formatBytes(size), message)
    }
  }
  // const write = (...segments) => {
  //   if (silent) return
  //   const time = new Date().toISOString().slice(11, -1)
  //   stderr.write(`${time} ${segments.join(' ')}\n`)
  // }

  // return {
  //   log (...chunks) {
  //     // styleText('bgMagenta', `[${namespace.toUpperCase()}]`),
  //     write(
  //       [
  //         styleText('cyan', '[' + time() + '] '),
  //         chunks.map(chunk => Array.isArray(chunk)
  //           ? styleText(chunk[0], chunk[1])
  //           : chunk
  //         )
  //       ].join('')
  //     )
  //   },

  //   // success (label, message) {
  //   //   write(
  //   //     styleText('green', `[${label.toUpperCase()}]`),
  //   //     message
  //   //   )
  //   // },
  //   // debug (label, message) {
  //   //   write(
  //   //     format(styleText('yellow', '[%s]'), label.toUpperCase()),
  //   //     message
  //   //   )
  //   // },
  //   error (label, message) {
  //     write(styleText('red', '[ERROR]'), message)
  //   }
  //   // // debug (message) {
  //   // //   write(styleText('magenta', '[DEBUG]'), message)
  //   // // },
  //   // highlight (message) {
  //   //   write(styleText('bgBlue', message))
  //   // },
  //   // connected (host) {

  //   // },
  //   // log (type, message, color) {
  //   //   write(

  //   //   )
  //   // }
  // }
}
