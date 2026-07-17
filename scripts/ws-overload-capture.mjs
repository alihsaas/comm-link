const url = process.env.WS_URL || "ws://localhost:8887";
const count = Number(process.env.OVERLOAD_COUNT || process.argv[2] || 6);

function makeWav(seed) {
  const sampleRate = 16000;
  const seconds = 1;
  const samples = sampleRate * seconds;
  const dataBytes = samples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataBytes, 40);

  const frequency = 330 + seed * 35;
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 12000);
    buffer.writeInt16LE(value, 44 + i * 2);
  }
  return buffer;
}

function waitFor(ws, predicate, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for event")), timeoutMs);
    const onMessage = (event) => {
      if (typeof event.data !== "string") return;
      const parsed = JSON.parse(event.data);
      if (predicate(parsed)) {
        clearTimeout(timer);
        ws.removeEventListener("message", onMessage);
        resolve(parsed);
      }
    };
    ws.addEventListener("message", onMessage);
  });
}

async function connect() {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  await waitFor(ws, (event) => event.event === "CONNECTED", 10000);
  ws.send(JSON.stringify({ action: "IDENTIFY", kind: "CLIENT" }));
  await waitFor(ws, (event) => event.event === "IDENTIFIED", 10000);
  return ws;
}

async function upload(index) {
  const ws = await connect();
  ws.send(makeWav(index));
  const saved = await waitFor(ws, (event) => event.event === "AUDIO_SAVED", 30000);
  ws.close();
  return saved.msgId;
}

async function transcribe(msgId) {
  const ws = await connect();
  ws.send(JSON.stringify({ action: "TRANSCRIBE", msgId }));
  const result = await waitFor(
    ws,
    (event) => event.msgId === msgId && ["TRANSCRIPTION_READY", "ERROR", "PENDING"].includes(event.event),
  );
  ws.close();
  return result;
}

console.log(`Uploading ${count} audio notes...`);
const msgIds = [];
for (let i = 0; i < count; i += 1) {
  const msgId = await upload(i + 1);
  msgIds.push(msgId);
  console.log(`UPLOADED ${msgId}`);
}

console.log(`Transcribing ${count} notes concurrently...`);
const results = await Promise.all(msgIds.map((msgId) => transcribe(msgId)));
let fallback = 0;
let completed = 0;
for (const result of results) {
  const unavailable = result.transcription === "[Transcription Unavailable]" || result.expiresAt === 0;
  if (unavailable) fallback += 1;
  else completed += 1;
  console.log(`RESULT ${result.msgId} event=${result.event} expiresAt=${result.expiresAt ?? "n/a"} text=${JSON.stringify(result.transcription ?? result.detail ?? "")}`);
}
console.log(`SUMMARY total=${results.length} completed=${completed} fallback_or_rejected=${fallback}`);
