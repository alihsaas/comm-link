package comm.link;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Unit tests for the audio communication WebSocket server.
 * 
 * <p>Verifies server instantiation, JSON parsing, and admin token validation.</p>
 */
class AppTest {
    private static final ObjectMapper MAPPER = new ObjectMapper();

    /**
     * Ensures the server can be instantiated and started without errors.
     */
    @Test
    void appInstantiates() {
        try {
            App classUnderTest = new App(new InetSocketAddress("127.0.0.1", 18887));
            assertNotNull(classUnderTest);
            classUnderTest.close();
        } catch (Exception e) {
            fail("App failed to instantiate: " + e.getMessage());
        }
    }

    /**
     * Plain text messages should return null when parsed as JSON.
     */
    @Test
    void parseJsonOrNullReturnsNullForPlainText() throws Exception {
        App app = new App(new InetSocketAddress("127.0.0.1", 18888));
        try {
            assertNull(app.parseJsonOrNull("plain chat message"));
        } finally {
            app.close();
        }
    }

    /**
     * Valid JSON strings should return a parseable JsonNode.
     */
    @Test
    void parseJsonOrNullReturnsNodeForValidJson() throws Exception {
        App app = new App(new InetSocketAddress("127.0.0.1", 18889));
        try {
            JsonNode node = app.parseJsonOrNull("{\"action\":\"GET_MESSAGES\"}");
            assertNotNull(node);
            assertEquals("GET_MESSAGES", node.path("action").asText());
        } finally {
            app.close();
        }
    }

    /**
     * When no admin token is configured, any token (including null/empty) should be accepted.
     */
    @Test
    void adminTokenValidationAllowsAdminWhenNoTokenConfigured() throws Exception {
        JsonNode node = MAPPER.readTree("{}");

        assertTrue(App.isAdminTokenValid(null, node));
        assertTrue(App.isAdminTokenValid("", node));
    }

    /**
     * When an admin token is configured, only the exact matching token should be accepted.
     */
    @Test
    void adminTokenValidationRequiresMatchWhenTokenConfigured() throws Exception {
        JsonNode node = MAPPER.readTree("{\"adminToken\":\"secret\"}");

        assertFalse(App.isAdminTokenValid("different", node));
        assertTrue(App.isAdminTokenValid("secret", node));
    }
}