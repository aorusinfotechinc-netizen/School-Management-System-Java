package com.schooldesk.common.validation;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class ValidationUtilsTest {
    @Test
    void enforcesHttpsExceptLocalhost() {
        assertNull(ValidationUtils.validateServerUrl("https://schooldesk.onrender.com"));
        assertNull(ValidationUtils.validateServerUrl("http://localhost:8080"));
        assertNull(ValidationUtils.validateServerUrl("http://127.0.0.1:8080"));
        assertNotNull(ValidationUtils.validateServerUrl("http://schooldesk.onrender.com"));
        assertNotNull(ValidationUtils.validateServerUrl(""));
    }

    @Test
    void validatesAndGeneratesStrongPasswords() {
        String generated = ValidationUtils.generateStrongPassword(14);
        assertEquals(14, generated.length());
        assertNull(ValidationUtils.validatePasswordStrength(generated));
        assertNotNull(ValidationUtils.validatePasswordStrength("short1!"));
        assertNotNull(ValidationUtils.validatePasswordStrength("onlylowercaseletters"));
    }

    @Test
    void masksEmailsProperly() {
        assertEquals("ao***@gmail.com", ValidationUtils.maskEmail("aorus.infotechinc@gmail.com"));
        assertEquals("a***@gmail.com", ValidationUtils.maskEmail("a@gmail.com"));
    }

    @Test
    void validatesScholarNumbers() {
        assertTrue(ValidationUtils.isValidScholarNo("SCH-2026-0001"));
        assertFalse(ValidationUtils.isValidScholarNo("x"));
    }
}
