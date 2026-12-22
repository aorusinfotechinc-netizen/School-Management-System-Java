package com.schooldesk.server.security;

import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.domain.RoleCode;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.Map;
import java.util.UUID;
import javax.crypto.SecretKey;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class JwtService {
    private final SecretKey key;
    private final long accessTtlSeconds;
    private final long ticketTtlSeconds;

    public JwtService(
            @Value("${schooldesk.jwt.secret}") String secret,
            @Value("${schooldesk.jwt.access-ttl-seconds:28800}") long accessTtlSeconds,
            @Value("${schooldesk.jwt.ticket-ttl-seconds:900}") long ticketTtlSeconds
    ) {
        if (secret == null || secret.length() < 32) {
            throw new IllegalStateException("JWT_SECRET must be at least 32 characters long.");
        }
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.accessTtlSeconds = accessTtlSeconds;
        this.ticketTtlSeconds = ticketTtlSeconds;
    }

    public String issueAccessToken(UUID userId, String email, LoginType loginType, RoleCode role, long tokenVersion) {
        Instant now = Instant.now();
        return Jwts.builder()
                .subject(userId.toString())
                .claims(Map.of(
                        "purpose", "ACCESS",
                        "email", email,
                        "loginType", loginType.name(),
                        "role", role.name(),
                        "tv", tokenVersion
                ))
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(accessTtlSeconds)))
                .signWith(key)
                .compact();
    }

    public String issueTicket(String purpose, String subject, Map<String, Object> extraClaims) {
        Instant now = Instant.now();
        var builder = Jwts.builder()
                .subject(subject)
                .claim("purpose", purpose)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(ticketTtlSeconds)));
        extraClaims.forEach(builder::claim);
        return builder.signWith(key).compact();
    }

    public Claims parseAndValidate(String token, String expectedPurpose) {
        Claims claims = Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload();
        String purpose = claims.get("purpose", String.class);
        if (!expectedPurpose.equals(purpose)) {
            throw new IllegalArgumentException("Invalid token purpose.");
        }
        return claims;
    }

    public long getAccessTtlSeconds() {
        return accessTtlSeconds;
    }
}
