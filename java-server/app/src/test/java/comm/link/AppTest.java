package comm.link;

import org.junit.jupiter.api.Test;
import java.net.InetSocketAddress;
import static org.junit.jupiter.api.Assertions.*;

class AppTest {
    @Test void appInstantiates() {
        try {
            App classUnderTest = new App(new InetSocketAddress("127.0.0.1", 18887));
            assertNotNull(classUnderTest);
            classUnderTest.close();
        } catch (Exception e) {
            fail("App failed to instantiate: " + e.getMessage());
        }
    }
}
