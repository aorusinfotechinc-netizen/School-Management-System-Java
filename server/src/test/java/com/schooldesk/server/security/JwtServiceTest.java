package com.schooldesk.server.security;

import static org.junit.jupiter.api.Assertions.*;

import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.domain.RoleCode;
import io.jsonwebtoken.Claims;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class JwtServiceTest {
    private static final String TEST_SECRET = "another-long-jwt-test-secret-at-least-32-chars!";

    @Test
    void issuesAndValidatesScopedAccessTokens() {
        JwtService jwt = new JwtService(TEST_SECRET, 300, 120);
        UUID userId = UUID.randomUUID();
        String token = jwt.issueAccessToken(userId, "principal@gmail.com", LoginType.TEACHER, RoleCode.PRINCIPAL, 3L);

        Claims claims = jwt.parseAndValidate(token, "ACCESS");
        assertEquals(userId.toString(), claims.getSubject());
        assertEquals(3L, claims.get("tv", Number.class).longValue());
        assertThrows(IllegalArgumentException.class, () -> jwt.parseAndValidate(token, "RECOVERY"));
    }

    @Test
    void isolatesTicketPurposes() {
        JwtService jwt = new JwtService(TEST_SECRET, 300, 120);
        String ticket = jwt.issueTicket("STAFF_ACTIVATION", UUID.randomUUID().toString(), Map.of());
        assertDoesNotThrow(() -> jwt.parseAndValidate(ticket, "STAFF_ACTIVATION"));
        assertThrows(IllegalArgumentException.class, () -> jwt.parseAndValidate(ticket, "ACCESS"));
    }
}
