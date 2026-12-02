const { createServer } = require('node:http')
const { writeFileSync, renameSync } = require('node:fs')
const { SignallingServer } = require('@epicgames-ps/lib-pixelstreamingsignalling-ue5.6')

const [readyFile, token, origin] = process.argv.slice(2)
const player = createServer()
const streamer = createServer()
const matchesToken = info => info.req.url === '/' + token
new SignallingServer({
  httpServer: player,
  streamerPort: 0,
  maxSubscribers: 1,
  peerOptions: { iceServers: [] },
  streamerWsOptions: { server: streamer, port: undefined, verifyClient: matchesToken },
  playerWsOptions: { verifyClient: info => matchesToken(info) && info.origin === origin },
})
const listen = server => new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', () => resolve(server.address().port))
})
Promise.all([listen(player), listen(streamer)]).then(([playerPort, streamerPort]) => {
  writeFileSync(readyFile + '.tmp', JSON.stringify({ playerPort, streamerPort }))
  renameSync(readyFile + '.tmp', readyFile)
}).catch(error => {
  console.error(error)
  process.exit(1)
})
