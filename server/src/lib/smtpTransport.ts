/**
 * Minimal SMTP client for provider notifications (#470).
 *
 * Speaks just enough SMTP to hand a plain-text message to a relay:
 * EHLO, optional STARTTLS, AUTH PLAIN/LOGIN, MAIL FROM, RCPT TO, DATA, QUIT.
 * It deliberately has no dependencies; anything fancier (HTML, attachments,
 * pooling) belongs in a dedicated mail library.
 */
import net from "node:net";
import tls from "node:tls";
import { randomBytes } from "node:crypto";

export interface SmtpOptions {
  host: string;
  port: number;
  /** Implicit TLS (usually port 465). When false, STARTTLS is used if offered. */
  secure: boolean;
  user?: string;
  password?: string;
  /** Envelope and header sender, e.g. `ZentrixPay <no-reply@example.com>`. */
  from: string;
  timeoutMs: number;
  /** Name sent in EHLO. */
  clientName?: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

interface Reply {
  code: number;
  lines: string[];
}

/** Bare address from `Name <addr>` or `addr`. */
export function envelopeAddress(value: string): string {
  const match = /<([^>]+)>/.exec(value);
  return (match ? match[1] : value).trim();
}

/** Reject CR/LF so a value cannot inject extra headers or SMTP commands. */
function headerSafe(value: string, field: string): string {
  if (/[\r\n]/.test(value)) throw new Error(`SMTP ${field} must not contain line breaks`);
  return value;
}

/** RFC 2047 encode non-ASCII header text. */
function encodeHeader(value: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

/** Build the RFC 5322 message, CRLF line endings and dot-stuffed for DATA. */
export function buildMessage(from: string, msg: MailMessage, now: Date = new Date()): string {
  const domain = envelopeAddress(from).split("@")[1] ?? "localhost";
  const headers = [
    `From: ${headerSafe(from, "from")}`,
    `To: ${headerSafe(msg.to, "to")}`,
    `Subject: ${encodeHeader(headerSafe(msg.subject, "subject"))}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString("hex")}@${domain}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  const body = msg.text
    .replace(/\r?\n/g, "\r\n")
    .split("\r\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
  return `${headers.join("\r\n")}\r\n\r\n${body}`;
}

class SmtpConnection {
  private buffer = "";
  private pending: Array<{ resolve: (r: Reply) => void; reject: (e: Error) => void }> = [];
  private replyLines: string[] = [];
  private failure: Error | null = null;

  constructor(private socket: net.Socket | tls.TLSSocket) {
    this.attach(socket);
  }

  private attach(socket: net.Socket | tls.TLSSocket): void {
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => this.onData(chunk));
    socket.on("error", (err) => this.fail(err));
    socket.on("close", () => this.fail(new Error("SMTP connection closed")));
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let idx: number;
    while ((idx = this.buffer.indexOf("\r\n")) !== -1) {
      const line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 2);
      this.replyLines.push(line);
      // "250-..." continues a multi-line reply; "250 ..." ends it.
      if (/^\d{3}(?: |$)/.test(line)) {
        const reply = { code: Number(line.slice(0, 3)), lines: this.replyLines };
        this.replyLines = [];
        this.pending.shift()?.resolve(reply);
      }
    }
  }

  private fail(err: Error): void {
    if (!this.failure) this.failure = err;
    for (const p of this.pending.splice(0)) p.reject(this.failure);
  }

  read(): Promise<Reply> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => this.pending.push({ resolve, reject }));
  }

  async command(line: string | null, expect: number[]): Promise<Reply> {
    const replyPromise = this.read();
    if (line !== null) this.socket.write(`${line}\r\n`);
    const reply = await replyPromise;
    if (!expect.includes(reply.code)) {
      const verb = line === null ? "greeting" : line.split(" ")[0];
      throw new Error(`SMTP ${verb} failed: ${reply.lines.join(" | ")}`);
    }
    return reply;
  }

  /** Upgrade the plain socket in place after a successful STARTTLS. */
  async startTls(host: string): Promise<void> {
    const plain = this.socket;
    plain.removeAllListeners("data");
    plain.removeAllListeners("error");
    plain.removeAllListeners("close");
    const secure = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const s = tls.connect({ socket: plain, servername: host }, () => resolve(s));
      s.once("error", reject);
    });
    this.socket = secure;
    this.buffer = "";
    this.attach(secure);
  }

  close(): void {
    this.socket.destroy();
  }
}

function connect(opts: SmtpOptions): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const socket = opts.secure
      ? tls.connect({ host: opts.host, port: opts.port, servername: opts.host })
      : net.connect({ host: opts.host, port: opts.port });
    const ready = opts.secure ? "secureConnect" : "connect";
    socket.once(ready, () => resolve(socket));
    socket.once("error", reject);
  });
}

/** Deliver one message. Throws on any protocol or network failure. */
export async function sendSmtpMail(opts: SmtpOptions, msg: MailMessage): Promise<void> {
  const socket = await connect(opts);
  socket.setTimeout(opts.timeoutMs, () => socket.destroy(new Error("SMTP timeout")));
  const conn = new SmtpConnection(socket);
  const name = opts.clientName ?? "zentrixpay";
  try {
    await conn.command(null, [220]);
    let ehlo = await conn.command(`EHLO ${name}`, [250]);
    const has = (ext: string) => ehlo.lines.some((l) => l.slice(4).toUpperCase().startsWith(ext));

    if (!opts.secure && has("STARTTLS")) {
      await conn.command("STARTTLS", [220]);
      await conn.startTls(opts.host);
      ehlo = await conn.command(`EHLO ${name}`, [250]);
    }

    if (opts.user) {
      const password = opts.password ?? "";
      const authLine = ehlo.lines.find((l) => l.slice(4).toUpperCase().startsWith("AUTH"));
      const mechanisms = authLine
        ? authLine
            .slice(4)
            .toUpperCase()
            .split(/[\s=]+/)
        : [];
      if (mechanisms.includes("PLAIN") || !mechanisms.includes("LOGIN")) {
        const token = Buffer.from(`\0${opts.user}\0${password}`, "utf8").toString("base64");
        await conn.command(`AUTH PLAIN ${token}`, [235]);
      } else {
        await conn.command("AUTH LOGIN", [334]);
        await conn.command(Buffer.from(opts.user, "utf8").toString("base64"), [334]);
        await conn.command(Buffer.from(password, "utf8").toString("base64"), [235]);
      }
    }

    const from = headerSafe(envelopeAddress(opts.from), "from");
    const to = headerSafe(envelopeAddress(msg.to), "to");
    await conn.command(`MAIL FROM:<${from}>`, [250]);
    await conn.command(`RCPT TO:<${to}>`, [250, 251]);
    await conn.command("DATA", [354]);
    await conn.command(`${buildMessage(opts.from, msg)}\r\n.`, [250]);
    await conn.command("QUIT", [221]).catch(() => undefined);
  } finally {
    conn.close();
  }
}
