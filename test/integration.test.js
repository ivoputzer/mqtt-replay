import test from 'node:test'
import assert from 'node:assert'
import { createServer } from 'node:net'
import Aedes from 'aedes'
import mqtt from 'mqtt'
import { spawn } from 'node:child_process'

const PORT = 18833

const setupBroker = () => {
  const aedes = new Aedes()
  const server = createServer(aedes.handle)

  return new Promise((resolve) => {
    server.listen(PORT, (addr) => {
      resolve({ server, aedes })
    })
  })
}

test('Capture Binary Integration', async (t) => {
  const { server, aedes } = await setupBroker()

  await t.test('captures a message from broker to stdout', async () => {
    const cp = spawn('node', ['./bin/capture.js', 'test/topic'], {
      env: { ...process.env, MQTT_PORT: PORT, MQTT_HOST: 'localhost' }
    })

    // Wait for "Connected" log on stderr
    await new Promise((resolve) => {
      cp.stderr.on('data', (data) => {
        if (data.toString().includes('OK')) resolve()
      })
    })

    // Publish a message to the fake broker
    const client = mqtt.connect(`mqtt://localhost:${PORT}`)
    client.publish('test/topic', 'hello-world', { qos: 1 })

    // Verify stdout gets the JSONL
    const output = await new Promise((resolve) => {
      cp.stdout.on('data', (data) => {
        resolve(JSON.parse(data.toString()))
      })
    })

    assert.strictEqual(output.topic, 'test/topic')
    assert.strictEqual(output.payload, 'hello-world')

    cp.kill()
    client.end()
  })

  await new Promise(r => server.close(r))
})
