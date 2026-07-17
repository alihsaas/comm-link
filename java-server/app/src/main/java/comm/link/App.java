package comm.link;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import org.java_websocket.server.WebSocketServer;
import org.java_websocket.WebSocket;
import org.java_websocket.handshake.ClientHandshake;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * WebSocket server for real-time audio communication with transcription and LLM bot features.
 * 
 * <p>Provides audio file storage, transcription via external ML worker, and chat messaging with
 * a built-in LLM-powered bot (Mir). Uses SQLite for persistence and implements backpressure
 * handling for high-load scenarios.</p>
 * 
 * <h3>Threading Model</h3>
 * <ul>
 *   <li><b>decodeExecutor</b> - CPU-bound pool for ffmpeg audio decoding</li>
 *   <li><b>dispatchExecutor</b> - I/O pool for HTTP calls and database operations</li>
 *   <li><b>ioExecutor</b> - I/O pool for file writes to prevent blocking network thread</li>
 *   <li><b>streamReadExecutor</b> - Dedicated pool for reading ffmpeg process streams</li>
 * </ul>
 * 
 * <p>All WebSocket callbacks run on network threads; database and compute work is offloaded
 * to avoid stalling the server during heavy load.</p>
 */
public class App extends WebSocketServer implements AutoCloseable {

    private static final Logger logger = LoggerFactory.getLogger(App.class);

    private static final String PYTHON_WORKER_URL = System.getenv().getOrDefault(
            "PYTHON_WORKER_URL", "http://localhost:8000/process-audio");

    // LLM worker for "Mir" bot responses
    private static final String LLM_WORKER_URL = System.getenv().getOrDefault(
            "LLM_WORKER_URL", "http://localhost:8001/generate-text");

    // Name of the default LLM bot member
    private static final String MIR_BOT_NAME = "Mir";

    private static final String FFMPEG_PATH = System.getenv().getOrDefault("FFMPEG_PATH", "ffmpeg");
    private static final String ADMIN_TOKEN = System.getenv("ADMIN_TOKEN");

     private static final int MAX_AUDIO_BYTES = 10 * 1024 * 1024;
     private static final String MAX_DECODE_SECONDS = "120";
     private static final Duration DECODE_TIMEOUT = Duration.ofSeconds(15);
     // Limit PCM output size (16000 Hz * 2 bytes * 120 seconds = 384KB max)
     private static final int MAX_PCM_BYTES = 16000 * 2 * 120;
    // Generous HTTP timeout for slow workers
    private static final Duration HTTP_TIMEOUT = Duration.ofMinutes(5);

    static final String WORKER_AUDIO_CODEC = "PCM16/16000/1/LE";

    private static final Path AUDIO_DIR = Paths.get("./data/audio/");
    private static final String DB_URL = "jdbc:sqlite:./data/transcriptions.db";

    // Cache duration of 30 seconds
    private static final long CACHE_TTL_MS = 30_000;
    private static final long USER_TYPING_TTL_MS = 6_000;
    private static final long BOT_TYPING_TTL_MS = 120_000;

    record ClientSession(String clientId, String declaredKind) { }

    record TypingState(String name, boolean isBot, long updatedAt) { }

    /**
     * Applies short bounded backpressure without parking WebSocket callbacks indefinitely.
     */
    private static final class BoundedBackpressurePolicy implements RejectedExecutionHandler {
        private final AtomicInteger delayedWork;

        BoundedBackpressurePolicy(AtomicInteger delayedWork) {
            this.delayedWork = delayedWork;
        }

        @Override
        public void rejectedExecution(Runnable task, ThreadPoolExecutor executor) {
            if (executor.isShutdown()) {
                throw new RejectedExecutionException("Executor shut down, cannot queue task");
            }
            try {
                delayedWork.incrementAndGet();
                if (!executor.getQueue().offer(task, 250, TimeUnit.MILLISECONDS)) {
                    throw new RejectedExecutionException("Executor queue saturated");
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new RejectedExecutionException("Interrupted while queueing task", e);
            }
        }
    }

    private final AtomicInteger delayedExecutorWork = new AtomicInteger(0);

    private final ThreadPoolExecutor decodeExecutor = new ThreadPoolExecutor(
            Math.max(2, Runtime.getRuntime().availableProcessors()),
            Math.max(2, Runtime.getRuntime().availableProcessors()),
            0L, TimeUnit.MILLISECONDS,
            new LinkedBlockingQueue<>(200),
            new BoundedBackpressurePolicy(delayedExecutorWork));

    private final ThreadPoolExecutor dispatchExecutor = new ThreadPoolExecutor(
            4, 8, 60L, TimeUnit.SECONDS,
            new LinkedBlockingQueue<>(500),
            new BoundedBackpressurePolicy(delayedExecutorWork));

    private final ThreadPoolExecutor ioExecutor = new ThreadPoolExecutor(
            2, 4, 60L, TimeUnit.SECONDS,
            new LinkedBlockingQueue<>(500),
            new BoundedBackpressurePolicy(delayedExecutorWork));

    private final AtomicInteger sequentialThreadNumber = new AtomicInteger(0);

    // Bounded pool for reading ffmpeg process output streams - prevents unbounded thread creation
    private final ExecutorService streamReadExecutor = Executors.newFixedThreadPool(
            Math.max(2, Runtime.getRuntime().availableProcessors()),
            r -> {
                Thread t = new Thread(r, "stream-reader-" + sequentialThreadNumber.incrementAndGet());
                t.setDaemon(true);
                return t;
            });

    private final ScheduledExecutorService expiryScheduler = Executors.newSingleThreadScheduledExecutor();

    private final AtomicInteger sequenceTracker = new AtomicInteger(0);
    private final HttpClient httpClient;
    private final ObjectMapper mapper;
    private final Database db;

    private final ConcurrentHashMap<String, Boolean> inFlight = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, TypingState> activeTyping = new ConcurrentHashMap<>();

    // Metrics for real-time dashboard
    private final AtomicInteger cacheHits = new AtomicInteger(0);
    private final AtomicInteger cacheMisses = new AtomicInteger(0);
    private final AtomicInteger totalVoiceNotes = new AtomicInteger(0);
    private final AtomicInteger activeTranscriptions = new AtomicInteger(0);
    private final AtomicInteger totalTranscriptions = new AtomicInteger(0);
    private final AtomicInteger activeMirRequests = new AtomicInteger(0);
    private final AtomicInteger totalMirResponses = new AtomicInteger(0);
    private final AtomicInteger failedWork = new AtomicInteger(0);
    private volatile double lastInferenceLatencyMs = 0.0;
    private volatile double lastWorkerLatencyMs = 0.0;
    private volatile double lastLlmLatencyMs = 0.0;
    private volatile double lastMirRoundTripLatencyMs = 0.0;

    /**
     * Creates and initializes a new WebSocket server instance.
     *
     * @param address the bind address and port for the WebSocket server
     * @throws IOException if the audio storage directory cannot be created
     * @throws SQLException if the database schema cannot be initialized
     */
    public App(InetSocketAddress address) throws IOException, SQLException {
        super(address);
        this.httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_2)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        this.mapper = new ObjectMapper();
        Files.createDirectories(AUDIO_DIR);
        this.db = new Database(DB_URL);

        setConnectionLostTimeout(60);

        setTcpNoDelay(true);
        // Schedule transcription cache expiration checker
        this.expiryScheduler.scheduleAtFixedRate(this::checkExpiredTranscriptions, 15, 15, TimeUnit.SECONDS);
    }

    // Embedded SQLite state store with expires_at support

    record MessageRecord(String msgId, String filePath, String status, String transcription, long expiresAt) { }

record ChatRecord(String msgId, String from, String text, long timestamp) { }

    /**
     * Embedded SQLite state store for message persistence with cache expiration support.
     * 
     * <p>Uses WAL mode for concurrent read/write performance and synchronized methods
     * for thread-safe access from multiple executor threads.</p>
     */
    private static final class Database implements AutoCloseable {
        private final Connection conn;

        /**
         * Initializes the database schema with message and chat tables.
         *
         * @param url the JDBC connection URL for SQLite
         * @throws SQLException if schema initialization fails
         */
        Database(String url) throws SQLException {
            conn = DriverManager.getConnection(url);
            try (Statement st = conn.createStatement()) {
                // WAL mode enables concurrent readers with a single writer
                st.execute("PRAGMA journal_mode=WAL;");
                // Retry for up to 5 seconds on locked database
                st.execute("PRAGMA busy_timeout=5000;");
                st.execute("CREATE TABLE IF NOT EXISTS messages (" +
                        "msg_id TEXT PRIMARY KEY, " +
                        "file_path TEXT, " +
                        "status TEXT, " +
                        "transcription TEXT, " +
                        "expires_at INTEGER DEFAULT 0)");

                // Add expires_at column if database already existed without it
                try {
                    st.execute("ALTER TABLE messages ADD COLUMN expires_at INTEGER DEFAULT 0");
                } catch (SQLException ignored) { }
                // Composite index for efficient expiration sweeps
                st.execute("CREATE INDEX IF NOT EXISTS idx_msg_status_expiry ON messages (status, expires_at);");

                // Chat messages table
                st.execute("CREATE TABLE IF NOT EXISTS chat_messages (" +
                        "msg_id TEXT PRIMARY KEY, " +
                        "from_client TEXT, " +
                        "text TEXT, " +
                        "timestamp INTEGER)");
                st.execute("CREATE INDEX IF NOT EXISTS idx_chat_timestamp ON chat_messages (timestamp DESC)");
            }
        }

        // Insert chat message
        synchronized void insertChat(String msgId, String from, String text, long timestamp) throws SQLException {
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT OR REPLACE INTO chat_messages (msg_id, from_client, text, timestamp) VALUES (?, ?, ?, ?)")) {
                ps.setString(1, msgId);
                ps.setString(2, from);
                ps.setString(3, text);
                ps.setLong(4, timestamp);
                ps.executeUpdate();
            }
        }

        // Get all chat messages
        synchronized java.util.List<ChatRecord> findAllChats() throws SQLException {
            java.util.List<ChatRecord> list = new java.util.ArrayList<>();
            try (Statement st = conn.createStatement();
                 ResultSet rs = st.executeQuery("SELECT msg_id, from_client, text, timestamp FROM chat_messages ORDER BY timestamp ASC")) {
                while (rs.next()) {
                    list.add(new ChatRecord(
                            rs.getString("msg_id"),
                            rs.getString("from_client"),
                            rs.getString("text"),
                            rs.getLong("timestamp")));
                }
            }
            return list;
        }

        // 'SAVED' = audio on disk, not yet transcribed. Distinct from 'PENDING'
        // which is the *in-progress* state set by the frontend when the user
        // clicks Transcribe. Using the same token for both caused the Transcribe
        // button to be hidden immediately after every recording.
        synchronized void insertSaved(String msgId, String filePath) throws SQLException {
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO messages (msg_id, file_path, status, transcription, expires_at) VALUES (?, ?, 'SAVED', NULL, 0)")) {
                ps.setString(1, msgId);
                ps.setString(2, filePath);
                ps.executeUpdate();
            }
        }

        synchronized MessageRecord find(String msgId) throws SQLException {
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT file_path, status, transcription, expires_at FROM messages WHERE msg_id = ?")) {
                ps.setString(1, msgId);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) return null;
                    return new MessageRecord(msgId, rs.getString("file_path"),
                            rs.getString("status"), rs.getString("transcription"), rs.getLong("expires_at"));
                }
            }
        }

        synchronized void markCompleted(String msgId, String transcription, long expiresAt) throws SQLException {
            try (PreparedStatement ps = conn.prepareStatement(
                    "UPDATE messages SET status = 'COMPLETED', transcription = ?, expires_at = ? WHERE msg_id = ?")) {
                ps.setString(1, transcription);
                ps.setLong(2, expiresAt);
                ps.setString(3, msgId);
                ps.executeUpdate();
            }
        }

        synchronized void markFailed(String msgId) throws SQLException {
            try (PreparedStatement ps = conn.prepareStatement(
                    "UPDATE messages SET status = 'FAILED', transcription = NULL, expires_at = 0 WHERE msg_id = ?")) {
                ps.setString(1, msgId);
                ps.executeUpdate();
            }
        }

        synchronized void markExpired(String msgId) throws SQLException {
            try (PreparedStatement ps = conn.prepareStatement(
                    "UPDATE messages SET status = 'EXPIRED', transcription = NULL, expires_at = 0 WHERE msg_id = ?")) {
                ps.setString(1, msgId);
                ps.executeUpdate();
            }
        }

        synchronized java.util.List<String> findExpired(long now) throws SQLException {
            java.util.List<String> expired = new java.util.ArrayList<>();
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT msg_id FROM messages WHERE status = 'COMPLETED' AND expires_at > 0 AND expires_at < ?")) {
                ps.setLong(1, now);
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        expired.add(rs.getString("msg_id"));
                    }
                }
            }
            return expired;
        }

        synchronized java.util.List<ObjectNode> findAll() throws SQLException {
            java.util.List<ObjectNode> list = new java.util.ArrayList<>();
            try (Statement st = conn.createStatement();
                 ResultSet rs = st.executeQuery("SELECT msg_id, file_path, status, transcription, expires_at FROM messages ORDER BY msg_id DESC LIMIT 100")) {
                ObjectMapper localMapper = new ObjectMapper();
                while (rs.next()) {
                    ObjectNode node = localMapper.createObjectNode();
                    node.put("msgId", rs.getString("msg_id"));
                    node.put("filePath", rs.getString("file_path"));
                    node.put("status", rs.getString("status"));
                    node.put("transcription", rs.getString("transcription"));
                    node.put("expiresAt", rs.getLong("expires_at"));
                    list.add(node);
                }
            }
            return list;
        }

        synchronized int getCachedCount() throws SQLException {
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT COUNT(*) FROM messages WHERE status = 'COMPLETED' AND expires_at > ?")) {
                ps.setLong(1, System.currentTimeMillis());
                try (ResultSet rs = ps.executeQuery()) {
                    if (rs.next()) return rs.getInt(1);
                }
            }
            return 0;
        }

        @Override
        public void close() throws SQLException {
            conn.close();
        }
    }

    private String json(String event, Object... keyValuePairs) {
        ObjectNode root = mapper.createObjectNode();
        root.put("event", event);
        for (int i = 0; i < keyValuePairs.length; i += 2) {
            String key = keyValuePairs[i].toString();
            Object val = keyValuePairs[i + 1];
            if (val instanceof Double d) {
                root.put(key, d);
            } else if (val instanceof Float f) {
                root.put(key, f);
            } else if (val instanceof Integer n) {
                root.put(key, n);
            } else if (val instanceof Long n) {
                root.put(key, n);
            } else if (val instanceof Boolean b) {
                root.put(key, b.booleanValue());
            } else {
                root.put(key, val.toString());
            }
        }
        try {
            return mapper.writeValueAsString(root);
        } catch (JsonProcessingException e) {
            logger.error("Failed to serialize JSON: {}", e.getMessage());
            return "{\"event\":\"" + event + "\"}";
        }
    }

    private String extractTranscription(String rawJson) {
        if (rawJson == null || rawJson.isBlank()) {
            return "[Unrecognized/Silent Audio]";
        }
        try {
            return mapper.readTree(rawJson).path("transcription").asText("[Unrecognized/Silent Audio]");
        } catch (IOException e) {
            logger.warn("Failed to parse ML worker response JSON: {}", e.getMessage());
            return "[Unrecognized/Silent Audio]";
        }
    }
    /**
     * Safely parses a JSON string without throwing exceptions.
     *
     * @param message the raw string to parse as JSON
     * @return the parsed JsonNode, or null if parsing fails
     */
    JsonNode parseJsonOrNull(String message) {
        try {
            return mapper.readTree(message);
        } catch (IOException e) {
            return null;
        }
    }

    /**
     * Validates admin authentication token.
     * 
     * <p>When no token is configured via ADMIN_TOKEN environment variable, all admin
     * authentications are accepted. This allows for development without strict auth,
     * while maintaining security in production when a token is set.</p>
     *
     * @param configuredToken the expected token from environment, or null/empty to allow all
     * @param node the JSON message containing the adminToken claim
     * @return true if the token matches or no token is required, false otherwise
     */
    static boolean isAdminTokenValid(String configuredToken, JsonNode node) {
        if (configuredToken == null || configuredToken.isBlank()) {
            return true;
        }
        return configuredToken.equals(node.path("adminToken").asText(null));
    }

    private boolean isAdminSession(WebSocket conn) {
        ClientSession session = attachmentOf(conn);
        return session != null && "ADMIN".equals(session.declaredKind());
    }

    private void safeSend(WebSocket conn, String message) {
        try {
            conn.send(message);
        } catch (Exception e) {
            logger.debug("Failed to send to client (likely disconnected): {}", e.getMessage());
        }
    }

    private void safeSend(WebSocket conn, java.nio.ByteBuffer message) {
        try {
            conn.send(message);
        } catch (Exception e) {
            logger.debug("Failed to send binary to client (likely disconnected): {}", e.getMessage());
        }
    }

    private boolean submitTask(ThreadPoolExecutor executor, Runnable task, WebSocket conn, String failureDetail) {
        try {
            executor.submit(task);
            return true;
        } catch (RejectedExecutionException e) {
            failedWork.incrementAndGet();
            logger.warn("Rejected async task: {}", failureDetail, e);
            if (conn != null) {
                safeSend(conn, json("ERROR", "detail", failureDetail));
            }
            broadcastStats();
            return false;
        }
    }

    private void transcriptionRejected(String msgId, String detail) {
        activeTranscriptions.decrementAndGet();
        inFlight.remove(msgId);
        failedWork.incrementAndGet();
        broadcast(json("ERROR", "msgId", msgId, "detail", detail));
        broadcastStats();
    }

// WebSocket lifecycle

    @Override
    public void onOpen(WebSocket conn, ClientHandshake handshake) {
        String clientId = "client-" + UUID.randomUUID().toString().substring(0, 8);
        String declaredKind = handshake.getFieldValue("X-Audio-Kind");
        if (declaredKind == null || declaredKind.isEmpty() || "ADMIN".equals(declaredKind)) {
            declaredKind = "AUDIO_FILE";
        }

        conn.setAttachment(new ClientSession(clientId, declaredKind));
        logger.info("Client {} connected, declared audio kind: {}", clientId, declaredKind);
        safeSend(conn, json("CONNECTED", "clientId", clientId));
        // Offload broadcast operations to avoid blocking WebSocket network thread during connection storm
        // Note: declaredKind is effectively final after the if block, so we create a final copy for the lambda
        String declaredKindFinal = declaredKind;
        submitTask(ioExecutor, () -> {
            logSystemEvent("Client " + clientId + " connected (declared: " + declaredKindFinal + ")");
            broadcastStats();
            broadcastActiveUsers();
        }, null, "System broadcast service overloaded");
    }

    @Override
    public void onClose(WebSocket conn, int code, String reason, boolean remote) {
        ClientSession session = attachmentOf(conn);
        String id = session != null ? session.clientId() : "unknown";
        logger.info("{} disconnected: {}", id, reason);
        logSystemEvent("Client " + id + " disconnected: " + reason);
        broadcastTyping(id, id, false, false);
        broadcastStats();
        broadcastActiveUsers();
    }

    @Override
    public void onMessage(WebSocket conn, String message) {
        ClientSession session = attachmentOf(conn);
        String from = session != null ? session.clientId() : "unknown";

        JsonNode node = parseJsonOrNull(message);

        if (node == null) {
            broadcast(json("CHAT_MESSAGE", "from", from, "text", message));
            return;
        }

        if (node.hasNonNull("action")) {
            String action = node.path("action").asText("");
            if ("IDENTIFY".equals(action)) {
                String kind = node.path("kind").asText("AUDIO_FILE");
                if ("ADMIN".equals(kind) && !isAdminTokenValid(ADMIN_TOKEN, node)) {
                    logger.warn("Rejected ADMIN identification for {}", from);
                    safeSend(conn, json("ERROR", "detail", "ADMIN identification requires a valid adminToken"));
                    return;
                }
                conn.setAttachment(new ClientSession(from, kind));
                logSystemEvent("Client " + from + " identified as " + kind);
                safeSend(conn, json("IDENTIFIED", "clientId", from, "kind", kind));
                sendTypingSnapshotTo(conn);

                if ("ADMIN".equals(kind)) {
                    sendStatsTo(conn);
                }
                // Broadcast active users when a client identifies as CLIENT
                if ("CLIENT".equals(kind)) {
                    broadcastActiveUsers();
                }
                return;
            }
            if ("GET_MESSAGES".equals(action)) {
                sendMessagesList(conn);
                return;
            }
            if ("GET_STATS".equals(action)) {
                if (!isAdminSession(conn)) {
                    safeSend(conn, json("ERROR", "detail", "GET_STATS requires ADMIN identification"));
                    return;
                }
                sendStatsTo(conn);
                return;
            }
            if ("GET_AUDIO".equals(action)) {
                String msgId = node.path("msgId").asText(null);
                if (msgId != null && !msgId.isBlank()) {
                    handleGetAudioRequest(conn, msgId);
                }
                return;
            }
            if ("TRANSCRIBE".equals(action)) {
                String msgId = node.path("msgId").asText(null);
                if (msgId == null || msgId.isBlank()) {
                    safeSend(conn, json("ERROR", "detail", "TRANSCRIBE command missing msgId"));
                    return;
                }
                handleTranscribeRequest(conn, msgId, from);
                return;
            }
            if ("TYPING".equals(action)) {
                boolean typing = node.path("typing").asBoolean(false);
                broadcastTyping(from, from, typing, false);
                return;
            }
            if ("SEND_CHAT".equals(action)) {
                String text = node.path("text").asText(null);
                if (text != null && !text.isBlank()) {
                    handleSendChat(conn, from, text);
                }
                return;
            }
            safeSend(conn, json("ERROR", "detail", "Unknown action: " + action));
            return;
        }

        // For unrecognized messages that aren't actions, treat as chat
        if (!node.hasNonNull("action")) {
            broadcast(json("CHAT_MESSAGE", "from", from, "text", message));
        }
    }

    private void handleSendChat(WebSocket conn, String from, String text) {
        broadcastTyping(from, from, false, false);
        String msgId = "CHAT-" + from + "-" + sequenceTracker.incrementAndGet();
        long timestamp = System.currentTimeMillis();
        String mirPrompt = text.contains("@" + MIR_BOT_NAME) ? extractMirPrompt(text) : null;

        submitTask(dispatchExecutor, () -> {
            try {
                db.insertChat(msgId, from, text, timestamp);
            } catch (SQLException e) {
                failedWork.incrementAndGet();
                logger.error("[{}] Failed to persist chat message", msgId, e);
                safeSend(conn, json("ERROR", "msgId", msgId, "detail", "Failed to save chat message"));
                broadcastStats();
                return;
            }

            broadcast(json("CHAT_MESSAGE", "msgId", msgId, "from", from, "text", text, "timestamp", timestamp));
            if (mirPrompt != null) {
                queryMirBot(mirPrompt, from, timestamp);
            }
        }, conn, "Chat service is overloaded");
    }
    @Override
    public void onMessage(WebSocket conn, ByteBuffer blob) {
        if (blob.remaining() > MAX_AUDIO_BYTES) {
            safeSend(conn, json("ERROR", "detail", "Voice note too large"));
            return;
        }

        ClientSession session = attachmentOf(conn);
        if (session == null) {
            conn.close(4002, "Session metadata missing");
            return;
        }

        byte[] fileBytes = new byte[blob.remaining()];
        blob.get(fileBytes);

        String msgId = "MSG-" + session.clientId() + "-F" + sequenceTracker.incrementAndGet();
        Path filePath = AUDIO_DIR.resolve(msgId + ".bin");

        submitTask(ioExecutor, () -> {
            try {
                Files.write(filePath, fileBytes);
                db.insertSaved(msgId, filePath.toString());
                totalVoiceNotes.incrementAndGet();
            } catch (IOException | SQLException e) {
                logger.error("[{}] Failed to persist voice note", msgId, e);
                safeSend(conn, json("ERROR", "msgId", msgId, "detail", "Failed to save audio"));
                try {
                    Files.deleteIfExists(filePath);
                } catch (IOException ignored) { }
                return;
            }

            logSystemEvent("Audio saved: " + msgId + " from " + session.clientId() + " (Size: " + fileBytes.length + " bytes)");
            broadcast(json("AUDIO_SAVED", "msgId", msgId, "from", session.clientId()));
            broadcastStats();
        }, conn, "Audio service is overloaded");
    }

    // On-demand transcription pipeline

    private void handleTranscribeRequest(WebSocket conn, String msgId, String clientId) {
        submitTask(dispatchExecutor, () -> {
            MessageRecord record;
            try {
                record = db.find(msgId);
            } catch (SQLException e) {
                logger.error("[{}] DB lookup failed", msgId, e);
                safeSend(conn, json("ERROR", "msgId", msgId, "detail", "Lookup failed"));
                return;
            }

            if (record == null) {
                safeSend(conn, json("ERROR", "msgId", msgId, "detail", "Unknown msgId"));
                return;
            }

            if ("COMPLETED".equals(record.status())) {
                long now = System.currentTimeMillis();
                if (record.expiresAt() > 0 && now > record.expiresAt()) {
                    logSystemEvent("Cache miss (expired) for " + msgId + " requested by " + clientId);
                    cacheMisses.incrementAndGet();
                    try {
                        db.markExpired(msgId);
                    } catch (SQLException e) {
                        logger.error("Failed to mark expired in DB", e);
                    }
                    // proceed to re-transcribe since cache is expired
                } else {
                    logSystemEvent("Cache HIT for " + msgId + " requested by " + clientId);
                    cacheHits.incrementAndGet();
                    broadcast(json("TRANSCRIPTION_READY",
                            "msgId", msgId, "from", clientId, "transcription", record.transcription(), "expiresAt", record.expiresAt()));
                    broadcastStats();
                    return;
                }
            } else {
                logSystemEvent("Cache MISS (first run) for " + msgId + " requested by " + clientId);
                cacheMisses.incrementAndGet();
            }

            if (inFlight.putIfAbsent(msgId, Boolean.TRUE) != null) {
                safeSend(conn, json("PENDING", "msgId", msgId, "detail", "Transcription already in progress"));
                return;
            }

            byte[] compressed;
            try {
                compressed = Files.readAllBytes(Path.of(record.filePath()));
            } catch (IOException e) {
                logger.error("[{}] Failed to read stored audio at {}", msgId, record.filePath(), e);
                inFlight.remove(msgId);
                safeSend(conn, json("ERROR", "msgId", msgId, "detail", "Stored audio unreadable"));
                return;
            }

            activeTranscriptions.incrementAndGet();
            broadcastStats();

            // Step B: lazy decode on the CPU-bound pool.
            if (!submitTask(decodeExecutor, () -> {
                byte[] pcmBytes;
                try {
                    pcmBytes = decodeToPcm16Mono16k(compressed, msgId);
                } catch (Exception e) {
                    logger.error("[{}] Failed to decode voice note", msgId, e);
                    activeTranscriptions.decrementAndGet();
                    inFlight.remove(msgId);
                    broadcastStats();
                    broadcast(json("ERROR", "msgId", msgId, "detail", "Failed to decode audio"));
                    return;
                }

                double rms = computeRms(pcmBytes);
                broadcast(json("AUDIO_DECODED", "msgId", msgId, "from", clientId, "dsp_rms", rms));

                // Step C: back onto dispatchExecutor for network inference call + DB finalization.
                if (!submitTask(dispatchExecutor, () -> transcribeAndFinalize(msgId, clientId, pcmBytes, record.filePath()),
                        null, "Transcription finalization service is overloaded")) {
                    transcriptionRejected(msgId, "Transcription finalization service is overloaded");
                }
            }, conn, "Transcription decode service is overloaded")) {
                transcriptionRejected(msgId, "Transcription decode service is overloaded");
            }
        }, conn, "Transcription lookup service is overloaded");
    }

    // Audio processing

    /**
     * Decodes arbitrary audio format to PCM 16-bit mono at 16kHz using ffmpeg.
     * 
     * <p>Spawns an ffmpeg process that reads from stdin and writes raw PCM to stdout.
     * Uses the soxr resampler for high-quality conversion. Output is bounded to prevent
     * memory exhaustion from malformed input files.</p>
     *
     * @param fileBytes the raw audio bytes to decode
     * @param msgId used for logging and thread naming
     * @return decoded PCM audio as 16-bit little-endian mono samples
     * @throws IOException if ffmpeg process fails or times out
     * @throws InterruptedException if the calling thread is interrupted
     */
    private byte[] decodeToPcm16Mono16k(byte[] fileBytes, String msgId) throws IOException, InterruptedException {
        ProcessBuilder pb = new ProcessBuilder(
                FFMPEG_PATH,
                "-nostdin",
                "-loglevel", "error",
                "-y",
                "-i", "pipe:0",
                "-t", MAX_DECODE_SECONDS,
                // High-quality resample to 16 kHz mono using soxr engine
                "-af", "aresample=resampler=soxr:precision=28",
                "-f", "s16le",
                "-acodec", "pcm_s16le",
                "-ar", "16000",
                "-ac", "1",
                "pipe:1");
        pb.redirectErrorStream(false);

        Process process = pb.start();

        Thread writerThread = new Thread(() -> {
            try (OutputStream stdin = process.getOutputStream()) {
                stdin.write(fileBytes);
                stdin.flush();
            } catch (IOException e) {
                logger.debug("[{}] ffmpeg stdin write ended early: {}", msgId, e.getMessage());
            }
        }, "ffmpeg-stdin-" + msgId);
        writerThread.setDaemon(true);
        writerThread.start();

        InputStream stdout = process.getInputStream();
        InputStream stderr = process.getErrorStream();
        CompletableFuture<byte[]> stdoutFuture = readProcessStreamAsync(stdout, "stdout", msgId);
        CompletableFuture<byte[]> stderrFuture = readProcessStreamAsync(stderr, "stderr", msgId);
        try {
            boolean finished = process.waitFor(DECODE_TIMEOUT.toSeconds(), TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                closeQuietly(stdout);
                closeQuietly(stderr);
                writerThread.interrupt();
                throw new IOException("ffmpeg timed out decoding " + msgId);
            }

            byte[] pcmOut = getProcessOutput(stdoutFuture, "stdout", msgId);
            byte[] stderrOut = getProcessOutput(stderrFuture, "stderr", msgId);
            writerThread.join(1000);

            if (process.exitValue() != 0) {
                throw new IOException("ffmpeg exited " + process.exitValue() + ": "
                        + new String(stderrOut).trim());
            }

            return pcmOut;
        } finally {
            closeQuietly(stdout);
            closeQuietly(stderr);
            if (process.isAlive()) {
                process.destroyForcibly();
            }
        }
    }

    private CompletableFuture<byte[]> readProcessStreamAsync(InputStream stream, String streamName, String msgId) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                byte[] result = stream.readAllBytes();
                // Safety check: limit PCM output size to prevent memory explosion
                // from malformed/corrupt input files
                if (result.length > MAX_PCM_BYTES) {
                    logger.warn("[{}] pcm output {} truncated to {} bytes (was {})", msgId, streamName, MAX_PCM_BYTES, result.length);
                    return java.util.Arrays.copyOf(result, MAX_PCM_BYTES);
                }
                return result;
            } catch (IOException e) {
                throw new CompletionException(
                        new IOException("Failed to read ffmpeg " + streamName + " for " + msgId, e));
            }
        }, streamReadExecutor);
    }

    private byte[] getProcessOutput(CompletableFuture<byte[]> outputFuture, String streamName, String msgId)
            throws IOException, InterruptedException {
        try {
            return outputFuture.get(1, TimeUnit.SECONDS);
        } catch (ExecutionException e) {
            Throwable cause = e.getCause();
            if (cause instanceof IOException ioException) {
                throw ioException;
            }
            throw new IOException("Failed to read ffmpeg " + streamName + " for " + msgId, cause);
        } catch (TimeoutException e) {
            throw new IOException("Timed out reading ffmpeg " + streamName + " for " + msgId, e);
        }
    }

    private void closeQuietly(InputStream stream) {
        try {
            stream.close();
        } catch (IOException ignored) {
        }
    }

    /**
     * Computes root-mean-square amplitude for audio signal analysis.
     * 
     * <p>Interprets PCM bytes as 16-bit little-endian samples and calculates
     * the RMS value, useful for detecting silence or signal level in audio.</p>
     *
     * @param pcmBytes 16-bit PCM audio data in little-endian format
     * @return the RMS amplitude, or 0.0 for empty input
     */
    private double computeRms(byte[] pcmBytes) {
        int samples = pcmBytes.length / 2;
        if (samples == 0)
            return 0.0;
        double sumSquares = 0.0;
        for (int i = 0; i < samples; i++) {
            // Little-endian byte order: low byte first, high byte second
            int low = pcmBytes[i * 2] & 0xFF;
            int high = pcmBytes[i * 2 + 1] & 0xFF;
            short sample = (short) (low | (high << 8));
            sumSquares += (double) sample * sample;
        }
        return Math.sqrt(sumSquares / samples);
    }

    private void transcribeAndFinalize(String msgId, String clientId, byte[] pcmBytes, String filePath) {
        try {
            String boundary = "Boundary-" + UUID.randomUUID();
            byte[] head = ("--" + boundary + "\r\n"
                    + "Content-Disposition: form-data; name=\"audio_file\"; filename=\"stream.pcm\"\r\n"
                    + "Content-Type: application/octet-stream\r\n\r\n").getBytes();
            byte[] tail = ("\r\n--" + boundary + "--\r\n").getBytes();

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(PYTHON_WORKER_URL))
                    .version(HttpClient.Version.HTTP_2)
                    .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                    .header("X-Trace-ID", msgId)
                    .header("X-Audio-Codec", WORKER_AUDIO_CODEC)
                    .POST(BodyPublishers.concat(
                            BodyPublishers.ofByteArray(head),
                            BodyPublishers.ofByteArray(pcmBytes),
                            BodyPublishers.ofByteArray(tail)))
                    .build();

            httpClient.sendAsync(request, HttpResponse.BodyHandlers.ofString())
                    .orTimeout(HTTP_TIMEOUT.toSeconds(), TimeUnit.SECONDS)
                    .handle((response, exception) -> {
                        String text;
                        boolean success = false;
                        if (exception != null) {
                            logger.error("[{}] ML worker call failed: {}", msgId, exception.toString());
                            text = "[Transcription Unavailable]";
                        } else if (response.statusCode() != 200) {
                            text = "[Error: worker returned " + response.statusCode() + "]";
                        } else {
                            text = extractTranscription(response.body());
                            success = true;

                            // Extract latency metrics
                            try {
                                JsonNode responseNode = mapper.readTree(response.body());
                                JsonNode tel = responseNode.path("telemetry");
                                if (tel.isObject()) {
                                    lastInferenceLatencyMs = tel.path("inference_latency_ms").asDouble(0.0);
                                    lastWorkerLatencyMs = tel.path("worker_latency_ms").asDouble(0.0);
                                }
                            } catch (Exception e) {
                                logger.warn("Failed to parse telemetry latency data", e);
                            }
                        }

                        activeTranscriptions.decrementAndGet();
                        totalTranscriptions.incrementAndGet();
                        inFlight.remove(msgId);

                        long expiresAt = System.currentTimeMillis() + CACHE_TTL_MS;
                        try {
                            if (success) {
                                db.markCompleted(msgId, text, expiresAt);
                                logSystemEvent("Transcription READY for " + msgId + " (Inference: " + lastInferenceLatencyMs + "ms, Total: " + lastWorkerLatencyMs + "ms). Cached for 30s.");
                            } else {
                                failedWork.incrementAndGet();
                                db.markFailed(msgId);
                                logSystemEvent("Transcription failed/unavailable for " + msgId + " - will retry on next request");
                            }
                            // Keep the file on-disk in `./data/audio/` so that it can be re-transcribed on cache expiration.
                        } catch (SQLException e) {
                            logger.error("[{}] Failed to persist completed transcription", msgId, e);
                        }

                        broadcast(json("TRANSCRIPTION_READY",
                                "msgId", msgId, "from", clientId, "transcription", text, "expiresAt", success ? expiresAt : 0));
                        broadcastStats();
                        return null;
                    })
                    .exceptionally(ex -> {
                        activeTranscriptions.decrementAndGet();
                        inFlight.remove(msgId);
                        broadcastStats();
                        failedWork.incrementAndGet();

                        logger.error("[{}] Unhandled error finalizing transcription", msgId, ex);
                        return null;
                    });
        } catch (Exception e) {
            activeTranscriptions.decrementAndGet();
            inFlight.remove(msgId);
            broadcastStats();
            failedWork.incrementAndGet();

            logger.error("[{}] Failed to dispatch to ML worker", msgId, e);
            broadcast(json("ERROR", "msgId", msgId, "detail", "Dispatch failed"));
        }
    }

    private void handleGetAudioRequest(WebSocket conn, String msgId) {
        submitTask(dispatchExecutor, () -> {
            try {
                MessageRecord record = db.find(msgId);
                if (record == null) {
                    safeSend(conn, json("ERROR", "detail", "Audio message not found"));
                    return;
                }
                Path path = Path.of(record.filePath());
                if (!Files.exists(path)) {
                    safeSend(conn, json("ERROR", "detail", "Audio file missing on server"));
                    return;
                }
                logSystemEvent("Binary audio download requested for " + msgId);
                byte[] audioBytes = Files.readAllBytes(path);
                byte[] msgIdBytes = msgId.getBytes(java.nio.charset.StandardCharsets.UTF_8);

                // custom binary layout:
                // 1 byte: msgId length
                // N bytes: msgId string bytes
                // Remaining: raw audio file bytes
                byte[] payload = new byte[1 + msgIdBytes.length + audioBytes.length];
                payload[0] = (byte) msgIdBytes.length;
                System.arraycopy(msgIdBytes, 0, payload, 1, msgIdBytes.length);
                System.arraycopy(audioBytes, 0, payload, 1 + msgIdBytes.length, audioBytes.length);

                safeSend(conn, java.nio.ByteBuffer.wrap(payload));
            } catch (Exception e) {
                logger.error("Failed to read audio for msgId: {}", msgId, e);
                safeSend(conn, json("ERROR", "detail", "Failed to retrieve audio data"));
            }
        }, conn, "Audio retrieval service is overloaded");
    }

    private void sendMessagesList(WebSocket conn) {
        submitTask(dispatchExecutor, () -> {
            try {
                java.util.List<ObjectNode> voiceList = db.findAll();
                java.util.List<ChatRecord> chatList = db.findAllChats();

                ObjectNode response = mapper.createObjectNode();
                response.put("event", "MESSAGE_LIST");
                response.set("messages", mapper.valueToTree(voiceList));

                // Add chat messages
                ArrayNode chatArray = mapper.createArrayNode();
                for (ChatRecord chat : chatList) {
                    ObjectNode chatNode = mapper.createObjectNode();
                    chatNode.put("msgId", chat.msgId());
                    chatNode.put("from", chat.from());
                    chatNode.put("text", chat.text());
                    chatNode.put("timestamp", chat.timestamp());
                    chatArray.add(chatNode);
                }
                response.set("chatMessages", chatArray);

                // Include active users (CLIENTs only) + Mir as default member
                ArrayNode usersArray = mapper.createArrayNode();
                // Add Mir as a default member (always online)
                ObjectNode mirNode = mapper.createObjectNode();
                mirNode.put("id", MIR_BOT_NAME);
                mirNode.put("name", MIR_BOT_NAME);
                mirNode.put("online", true);
                usersArray.add(mirNode);

                for (WebSocket otherConn : getConnections()) {
                    ClientSession session = attachmentOf(otherConn);
                    if (session != null && "CLIENT".equals(session.declaredKind())) {
                        ObjectNode userNode = mapper.createObjectNode();
                        userNode.put("id", session.clientId());
                        userNode.put("name", session.clientId());
                        userNode.put("online", true);
                        usersArray.add(userNode);
                    }
                }
                response.set("activeUsers", usersArray);

                safeSend(conn, mapper.writeValueAsString(response));
            } catch (Exception e) {
                logger.error("Failed to query messages list", e);
                safeSend(conn, json("ERROR", "detail", "Failed to retrieve messages"));
            }
        }, conn, "Message list service is overloaded");
    }

    private void sendStatsTo(WebSocket conn) {
        submitTask(dispatchExecutor, () -> {
            try {
                ObjectNode statsNode = mapper.createObjectNode();
                statsNode.put("event", "STATS_UPDATE");
                statsNode.put("activeConnections", getConnections().size());
                statsNode.put("totalVoiceNotes", totalVoiceNotes.get());
                statsNode.put("cacheHits", cacheHits.get());
                statsNode.put("cacheMisses", cacheMisses.get());
                statsNode.put("totalTranscriptions", totalTranscriptions.get());
                statsNode.put("activeTranscriptions", activeTranscriptions.get());
                statsNode.put("lastInferenceLatencyMs", lastInferenceLatencyMs);
                statsNode.put("lastWorkerLatencyMs", lastWorkerLatencyMs);
                statsNode.put("lastLlmLatencyMs", lastLlmLatencyMs);
                statsNode.put("lastMirRoundTripLatencyMs", lastMirRoundTripLatencyMs);
                statsNode.put("activeMirRequests", activeMirRequests.get());
                statsNode.put("totalMirResponses", totalMirResponses.get());
                statsNode.put("cachedItemsCount", db.getCachedCount());
                statsNode.put("decodeQueueDepth", decodeExecutor.getQueue().size());
                statsNode.put("dispatchQueueDepth", dispatchExecutor.getQueue().size());
                statsNode.put("ioQueueDepth", ioExecutor.getQueue().size());
                statsNode.put("delayedExecutorWork", delayedExecutorWork.get());
                statsNode.put("failedWork", failedWork.get());
                statsNode.put("inFlightTranscriptions", inFlight.size());
                safeSend(conn, mapper.writeValueAsString(statsNode));
            } catch (Exception e) {
                logger.error("Failed to compile stats", e);
            }
        }, conn, "Stats service is overloaded");
    }

    private void broadcastActiveUsers() {
        try {
            ArrayNode usersArray = mapper.createArrayNode();
            // Add Mir as a default member (always online)
            ObjectNode mirNode = mapper.createObjectNode();
            mirNode.put("id", MIR_BOT_NAME);
            mirNode.put("name", MIR_BOT_NAME);
            mirNode.put("online", true);
            usersArray.add(mirNode);

            for (WebSocket conn : getConnections()) {
                ClientSession session = attachmentOf(conn);
                if (session != null && "CLIENT".equals(session.declaredKind())) {
                    ObjectNode userNode = mapper.createObjectNode();
                    userNode.put("id", session.clientId());
                    userNode.put("name", session.clientId());
                    userNode.put("online", true);
                    usersArray.add(userNode);
                }
            }
            ObjectNode root = mapper.createObjectNode();
            root.put("event", "ACTIVE_USERS");
            root.set("users", usersArray);
            String eventJson = mapper.writeValueAsString(root);
            broadcast(eventJson);
        } catch (Exception e) {
            logger.error("Failed to broadcast active users", e);
        }
    }

    private void broadcastStats() {
        for (WebSocket conn : getConnections()) {
            ClientSession session = attachmentOf(conn);
            if (session != null && "ADMIN".equals(session.declaredKind())) {
                sendStatsTo(conn);
            }
        }
    }

    private void broadcastTyping(String clientId, String name, boolean typing, boolean isBot) {
        if (typing) {
            activeTyping.put(clientId, new TypingState(name, isBot, System.currentTimeMillis()));
        } else {
            activeTyping.remove(clientId);
        }

        broadcast(json("TYPING_UPDATE",
                "clientId", clientId,
                "name", name,
                "typing", typing,
                "isBot", isBot));
    }

    private void sendTypingSnapshotTo(WebSocket conn) {
        long now = System.currentTimeMillis();
        activeTyping.forEach((clientId, state) -> {
            long ttl = state.isBot() ? BOT_TYPING_TTL_MS : USER_TYPING_TTL_MS;
            if (now - state.updatedAt() > ttl) {
                activeTyping.remove(clientId, state);
                return;
            }

            safeSend(conn, json("TYPING_UPDATE",
                    "clientId", clientId,
                    "name", state.name(),
                    "typing", true,
                    "isBot", state.isBot()));
        });
    }

    private void logSystemEvent(String message) {
        logger.info("[System Event] {}", message);
        String eventJson = json("SYSTEM_LOG", "message", message, "timestamp", System.currentTimeMillis());
        for (WebSocket conn : getConnections()) {
            ClientSession session = attachmentOf(conn);
            if (session != null && "ADMIN".equals(session.declaredKind())) {
                safeSend(conn, eventJson);
            }
        }
    }

    private void checkExpiredTranscriptions() {
        try {
            long now = System.currentTimeMillis();
            java.util.List<String> expiredIds = db.findExpired(now);
            for (String msgId : expiredIds) {
                db.markExpired(msgId);
                logSystemEvent("Transcription cache expired and evicted: " + msgId);
                broadcast(json("TRANSCRIPTION_EXPIRED", "msgId", msgId));
                broadcastStats();
            }
        } catch (Exception e) {
            logger.error("Error checking expired transcriptions", e);
        }
    }

    // Mir bot integration - extract prompt text after @Mir mention
    private String extractMirPrompt(String text) {
        // Pattern: @Mir <prompt> or @Mir<prompt>
        String pattern = "@" + MIR_BOT_NAME;
        int idx = text.indexOf(pattern);
        if (idx == -1) return text;
        int start = idx + pattern.length();
        if (start < text.length() && text.charAt(start) == ' ') {
            start++; // Skip leading space after mention
        }
        return text.substring(start).trim();
    }

    // Query the LLM worker and broadcast response as Mir
    private void queryMirBot(String prompt, String triggeringClientId, long timestamp) {
        activeMirRequests.incrementAndGet();
        broadcastTyping(MIR_BOT_NAME, MIR_BOT_NAME, true, true);
        broadcastStats();

        submitTask(dispatchExecutor, () -> {
            long startedNanos = System.nanoTime();
            try {
                ObjectNode requestBody = mapper.createObjectNode();
                requestBody.put("prompt", prompt);
                requestBody.put("max_tokens", 512);

                HttpRequest request = HttpRequest.newBuilder()
                        .uri(URI.create(LLM_WORKER_URL))
                        .version(HttpClient.Version.HTTP_2)
                        .header("Content-Type", "application/json")
                        .POST(BodyPublishers.ofString(mapper.writeValueAsString(requestBody)))
                        .build();

                httpClient.sendAsync(request, HttpResponse.BodyHandlers.ofString())
                        .orTimeout(HTTP_TIMEOUT.toSeconds(), TimeUnit.SECONDS)
                        .handle((response, exception) -> {
                            String llmResponse;
                            if (exception != null) {
                                failedWork.incrementAndGet();
                                logger.error("[Mir] LLM worker call failed: {}", exception.toString());
                                llmResponse = "[Mir is unavailable - try again later]";
                            } else if (response.statusCode() != 200) {
                                failedWork.incrementAndGet();
                                llmResponse = "[Mir error: worker returned " + response.statusCode() + "]";
                            } else {
                                llmResponse = extractLLMResponse(response.body());
                                lastLlmLatencyMs = extractLlmLatencyMs(response.body());
                            }

                            lastMirRoundTripLatencyMs = (System.nanoTime() - startedNanos) / 1_000_000.0;
                            activeMirRequests.decrementAndGet();
                            totalMirResponses.incrementAndGet();

                            long responseTimestamp = System.currentTimeMillis();
                            String mirMsgId = "MIR-" + sequenceTracker.incrementAndGet();

                            // Persist Mir's response to chat messages
                            try {
                                db.insertChat(mirMsgId, MIR_BOT_NAME, llmResponse, responseTimestamp);
                            } catch (SQLException e) {
                                failedWork.incrementAndGet();
                                logger.error("[Mir] Failed to persist response", e);
                            }

                            String latencySummary = String.format("LLM %.0fms, round trip %.0fms", lastLlmLatencyMs, lastMirRoundTripLatencyMs);
                            logSystemEvent("Mir responded to " + triggeringClientId + " (" + latencySummary + "): " + llmResponse);

                            // Broadcast Mir's response to all clients
                            broadcastTyping(MIR_BOT_NAME, MIR_BOT_NAME, false, true);
                            broadcast(json("CHAT_MESSAGE", "msgId", mirMsgId, "from", MIR_BOT_NAME, "text", llmResponse, "timestamp", responseTimestamp));
                            broadcastStats();
                            return null;
                        })
                        .exceptionally(ex -> {
                            logger.error("[Mir] Unhandled error calling LLM worker", ex);
                            failedWork.incrementAndGet();
                            activeMirRequests.decrementAndGet();
                            lastMirRoundTripLatencyMs = (System.nanoTime() - startedNanos) / 1_000_000.0;
                            String mirMsgId = "MIR-" + sequenceTracker.incrementAndGet();
                            long responseTimestamp = System.currentTimeMillis();
                            try {
                                db.insertChat(mirMsgId, MIR_BOT_NAME, "[Mir error - try again]", responseTimestamp);
                            } catch (SQLException ignored) {}
                            broadcastTyping(MIR_BOT_NAME, MIR_BOT_NAME, false, true);
                            broadcast(json("CHAT_MESSAGE", "msgId", mirMsgId, "from", MIR_BOT_NAME, "text", "[Mir error - try again]", "timestamp", responseTimestamp));
                            broadcastStats();
                            return null;
                        });
            } catch (Exception e) {
                logger.error("[Mir] Failed to dispatch to LLM worker", e);
                failedWork.incrementAndGet();
                activeMirRequests.decrementAndGet();
                lastMirRoundTripLatencyMs = (System.nanoTime() - startedNanos) / 1_000_000.0;
                broadcastTyping(MIR_BOT_NAME, MIR_BOT_NAME, false, true);
                broadcastStats();
            }
        }, null, "Mir service is overloaded");
    }
    // Extract the response text from LLM worker JSON
    private String extractLLMResponse(String rawJson) {
        if (rawJson == null || rawJson.isBlank()) {
            return "[No response from Mir]";
        }
        try {
            JsonNode responseNode = mapper.readTree(rawJson);
            String response = responseNode.path("response").asText("");
            if (response == null || response.isBlank()) {
                // Try fallback to "text" field for backwards compatibility
                response = responseNode.path("text").asText("[No response]");
            }
            return response;
        } catch (IOException e) {
            logger.warn("[Mir] Failed to parse LLM worker response JSON: {}", e.getMessage());
            return "[Mir response error]";
        }
    }

    private double extractLlmLatencyMs(String rawJson) {
        if (rawJson == null || rawJson.isBlank()) {
            return 0.0;
        }
        try {
            return mapper.readTree(rawJson).path("latency_ms").asDouble(0.0);
        } catch (IOException e) {
            logger.warn("[Mir] Failed to parse LLM latency JSON: {}", e.getMessage());
            return 0.0;
        }
    }
    private ClientSession attachmentOf(WebSocket conn) {
        Object a = conn.getAttachment();
        return a instanceof ClientSession s ? s : null;
    }

    @Override
    public void onStart() {
        logger.info("Listening on port {} -> ML worker at {}", getPort(), PYTHON_WORKER_URL);
    }

    @Override
    public void onError(WebSocket conn, Exception ex) {
        ClientSession session = attachmentOf(conn);
        String id = session != null ? session.clientId() : "unknown";
        logger.error("Server error on {}: ", id, ex);
    }

    /**
     * Gracefully shuts down all resources including thread pools, HTTP client, and database.
     * 
     * <p>Waits up to the configured timeout for each executor to terminate gracefully before
     * forcing shutdown. Ensures complete cleanup to prevent resource leaks on restart.</p>
     *
     * @throws Exception if any resource fails to close properly
     */
    @Override
    public void close() throws Exception {
        decodeExecutor.shutdown();
        dispatchExecutor.shutdown();
        ioExecutor.shutdown();
        streamReadExecutor.shutdown();
        expiryScheduler.shutdown();
        if (!decodeExecutor.awaitTermination(10, TimeUnit.SECONDS)) {
            decodeExecutor.shutdownNow();
        }
        if (!dispatchExecutor.awaitTermination(10, TimeUnit.SECONDS)) {
            dispatchExecutor.shutdownNow();
        }
        if (!ioExecutor.awaitTermination(10, TimeUnit.SECONDS)) {
            ioExecutor.shutdownNow();
        }
        if (!streamReadExecutor.awaitTermination(5, TimeUnit.SECONDS)) {
            streamReadExecutor.shutdownNow();
        }
        if (!expiryScheduler.awaitTermination(2, TimeUnit.SECONDS)) {
            expiryScheduler.shutdownNow();
        }
        httpClient.close();
        db.close();
        this.stop(2000);
    }

    /**
     * Entry point that starts the WebSocket server on port 8887.
     * 
     * <p>Installs a JVM shutdown hook that ensures graceful cleanup on SIGTERM/SIGINT.</p>
     *
     * @param args ignored
     * @throws Exception if server initialization or startup fails
     */
    public static void main(String[] args) throws Exception {
        App server = new App(new InetSocketAddress("0.0.0.0", 8887));
        server.setReuseAddr(true);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            try {
                server.close();
            } catch (Exception e) {
                logger.error("Shutdown error", e);
            }
        }));
        server.start();
    }
}
