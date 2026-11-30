import express, {type Express, type Request, type Response} from "express"
import http from "http"
import { WebSocketServer, WebSocket } from "ws"
import * as passwordHash from "./passwordHash.ts" // will be used later when logging in is created
import startBrowser, { proc } from "./browser.ts"
import * as cdp from "./cdp.ts"
import type { Duplex } from "node:stream"




const env = process.env


if (!env.BROWSER_USERNAME) {
    console.error("Missing process.env.BROWSER_USERNAME");
    process.exit(1)
}
if (!env.PASSWORD_HASH) {
    console.error("Missing process.env.PASSWORD_HASH");
    process.exit(1)
}
if (!env.SECRET) {
    console.error("Missing process.env.SECRET");
    process.exit(1)
}
if (!env.PORT) {
    console.warn("Missing process.env.PORT, deafaulting to 3000");
}
const port = env.PORT ? Number(env.PORT) : 3000
const host = env.HOST || "127.0.0.1"
const app: Express = express()
const server = http.createServer(app)
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })
const allowedOrigin = env.ALLOWED_ORIGIN ?? `http://localhost:${port}`
const sessions = new Map<string, number>()

app.use(express.json())
app.use(express.static('public'))
app.use(express.static('dist'))


const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000
const failures = new Map<string, { count: number, resetAt: number }>()

app.post("/login", async (req, res) => {
    const ip = req.ip ?? "unknown"
    const now = Date.now()

    const entry = failures.get(ip)
    if (entry && entry.resetAt > now && entry.count >= 5) {
        return res.status(429).json({ ok: false })
    }

    const { username, password } = req.body ?? {}
    if (typeof username !== "string" || typeof password !== "string") {
        return res.status(400).json({ ok: false })
    }

    // always verify, even for a wrong username, so timing doesn't leak which part was wrong
    const passwordOk = await passwordHash.verifyPassword(password, env.PASSWORD_HASH!)
    const userOk = username === env.BROWSER_USERNAME

    if (!userOk || !passwordOk) {
        if (entry && entry.resetAt > now) entry.count++
        else failures.set(ip, { count: 1, resetAt: now + 60_000 })
        return res.status(401).json({ ok: false })
    }

    failures.delete(ip)
    const token = passwordHash.generateSecret()
    sessions.set(token, now + SESSION_LIFETIME_MS)
    res.cookie("session", token, {
        httpOnly: true,
        sameSite: "strict",
        maxAge: SESSION_LIFETIME_MS,
    })
    res.json({ ok: true })
})

wss.on('connection', function connection(ws) {
    console.log('A new client connected!')
    ws.send('Welcome new client!')
    ws.on('message', function incoming(message) {
        console.log(`recieved: ${message}`)
    })
})
function reject(socket: Duplex, status: string) {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`)
    socket.destroy()
}
function getCookie(header: string | undefined, name: string): string | undefined {
    if (!header) return undefined
    for (const part of header.split(";")) {
        const [key, ...rest] = part.trim().split("=")
        if (key === name) return rest.join("=")
    }
    return undefined
}
server.on("upgrade", (req, socket, head) => {
    if (req.headers.origin !== allowedOrigin) {
        return reject(socket, "403 Forbidden")
    }

    const token = getCookie(req.headers.cookie, "session")
    const expiry = token ? sessions.get(token) : undefined
    if (expiry === undefined || expiry < Date.now()) {
        return reject(socket, "401 Unauthorized")
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req)
    })
})




async function startup() {
    let url 
    try {
        server.listen(port, host, () => console.log(`Listening on port ${port}`))
        url = await startBrowser()
        await cdp.connect(url)
        console.log("CDP connected")
    } catch (err) {
        console.error(err)
        proc?.kill()
        process.exit(1)
    }
    return url
}

const WebSocketURL = await startup()

await cdp.send("Page.enable")
await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
})
let latestFrame: Buffer
cdp.on("Page.screencastFrame", params => {
    cdp.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch(() => {})
    latestFrame = Buffer.from(params.data, "base64")
    wss.clients.forEach((client) => {
        if(client.readyState != WebSocket.OPEN) {
            return
        }
        client.send(latestFrame)

    })
})
await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 60,
    maxWidth: 1280,
    maxHeight: 800,
})


const handleShutdown = (signal: number | NodeJS.Signals) => {
    proc.kill(signal);
    process.exit(1)
};

process.on("SIGINT", () => handleShutdown("SIGINT"));
process.on("SIGTERM", () => handleShutdown("SIGTERM"));