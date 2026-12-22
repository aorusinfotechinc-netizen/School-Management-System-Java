package com.schooldesk.server.security;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class CryptoTokenServiceTest {
    private static final String TEST_SECRET = "test-secret-key-with-at-least-32-characters-long!";

    @Test
    void hashesAndMatchesOtpCodesSafely() {
        CryptoTokenService svc = new CryptoTokenService(TEST_SECRET);
        String otp = svc.generateSixDigitOtp();
        assertTrue(otp.matches("\\d{6}"));
        String hash = svc.hash(otp);
        assertNotEquals(otp, hash);
        assertTrue(svc.matches(otp, hash));
        assertFalse(svc.matches("000000".equals(otp) ? "111111" : "000000", hash));
    }

    @Test
    void generatesFormattedOneTimeActivationCodes() {
        CryptoTokenService svc = new CryptoTokenService(TEST_SECRET);
        String code = svc.generateOneTimeActivationCode();
        assertTrue(code.matches("[A-Z2-9]{5}-[A-Z2-9]{5}"));
        assertTrue(svc.matches(code, svc.hash(code)));
    }

    @Test
    void rejectsShortJwtSecret() {
        assertThrows(IllegalStateException.class, () -> new CryptoTokenService("too-short"));
    }
}
