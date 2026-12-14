# Ghost Snake

Multiplayer snake. Eat apples, grow longer, survive. Other players are see-through
ghosts, so snakes never collide with each other. Only walls (in some modes) and your
own tail can kill you.

## Run it

```
npm install
npm start
```

Open http://localhost:3000. Friends on your network can join with your local IP and port 3000.

## Game modes

- **Classic**: walls are deadly.
- **Wraparound**: no walls, you come out the other side.
- **Speed Rush**: every apple you eat makes you faster.
- **Shrinking Arena**: the edges turn to lava, then the arena resets.

## Servers

Servers are listed in the `SERVERS` array at the top of `server.js`. Add, remove or change
them (mode, arena size, apple count, max players) and restart. Each server is its own room
and runs in the same Node process.

## Put it online

GitHub Pages can't run Node, so host the whole repo on a Node host instead:

1. Push this folder to a GitHub repository.
2. Create a **Web Service** on a host such as Render, Railway or Fly.io and connect the repo.
3. Build command: `npm install`. Start command: `npm start`.
4. Open the URL the host gives you. WebSockets work on those hosts out of the box,
   and the game switches to `wss://` automatically on https.

The server reads the `PORT` environment variable, which hosts set for you.
Free plans may sleep when idle, so the first visit can take a moment.

## Files

- `server.js`: game rooms, rules and WebSocket server
- `public/index.html`: the game in the browser
- `package.json`: dependencies and start script
