const url = process.env.WS_URL || "ws://localhost:8887";
const mode = process.argv[2];
const msgId = process.argv[3];

function makeWav() {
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

  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 12000);
    buffer.writeInt16LE(value, 44 + i * 2);
  }
  return buffer;
}

function waitFor(ws, predicate, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for event")), timeoutMs);
    const onMessage = (event) => {
      if (typeof event.data !== "string") return;
      const parsed = JSON.parse(event.data);
      console.log("EVENT", JSON.stringify(parsed));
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
  await waitFor(ws, (event) => event.event === "CONNECTED");
  ws.send(JSON.stringify({ action: "IDENTIFY", kind: "CLIENT" }));
  await waitFor(ws, (event) => event.event === "IDENTIFIED");
  return ws;
}

if (mode === "upload") {
  const ws = await connect();
  ws.send(makeWav());
  const saved = await waitFor(ws, (event) => event.event === "AUDIO_SAVED");
  console.log(`MSG_ID=${saved.msgId}`);
  ws.close();
} else if (mode === "transcribe") {
  if (!msgId) throw new Error("Usage: node ws-failure-capture.mjs transcribe MSG_ID");
  const ws = await connect();
  ws.send(JSON.stringify({ action: "TRANSCRIBE", msgId }));
  const result = await waitFor(
    ws,
    (event) => ["TRANSCRIPTION_READY", "ERROR", "PENDING"].includes(event.event),
    120000,
  );
  console.log(`RESULT=${JSON.stringify(result)}`);
  ws.close();
} else if (mode === "overload") {
  const count = Number.parseInt(process.argv[3] || "8", 10);
  const ws = await connect();
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    ws.send(makeWav());
    const saved = await waitFor(ws, (event) => event.event === "AUDIO_SAVED", 30000);
    ids.push(saved.msgId);
  }
  console.log(`OVERLOAD_IDS=${ids.join(",")}`);

  const results = [];
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for overload results")), 180000);
    const onMessage = (event) => {
      if (typeof event.data !== "string") return;
      const parsed = JSON.parse(event.data);
      if (parsed.event === "TRANSCRIPTION_READY" || parsed.event === "ERROR") {
        if (ids.includes(parsed.msgId)) {
          console.log("OVERLOAD_EVENT", JSON.stringify(parsed));
          results.push(parsed);
          if (results.length === ids.length) {
            clearTimeout(timeout);
            ws.removeEventListener("message", onMessage);
            resolve();
          }
        }
      }
    };
    ws.addEventListener("message", onMessage);
    for (const id of ids) {
      ws.send(JSON.stringify({ action: "TRANSCRIBE", msgId: id }));
    }
  });

  const rejected = results.filter((event) => String(event.transcription || event.detail || "").includes("503"));
  console.log(`OVERLOAD_SUMMARY total=${results.length} rejected_or_503=${rejected.length}`);
  ws.close();
} else {
  throw new Error("Usage: node ws-failure-capture.mjs upload|transcribe|overload [MSG_ID|COUNT]");
}
