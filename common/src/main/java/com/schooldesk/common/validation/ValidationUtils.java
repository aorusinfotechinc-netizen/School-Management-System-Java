package com.schooldesk.common.validation;

import java.net.URI;
import java.security.SecureRandom;
import java.util.regex.Pattern;

public final class ValidationUtils {
    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$");
    private static final Pattern SCHOLAR_NO_PATTERN =
            Pattern.compile("^[A-Z0-9-]{3,32}$");
    private static final String UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final String LOWER = "abcdefghijkmnopqrstuvwxyz";
    private static final String DIGITS = "23456789";
    private static final String SYMBOLS = "!@#$%^&*_-+=";
    private static final String ALL = UPPER + LOWER + DIGITS + SYMBOLS;
    private static final SecureRandom RANDOM = new SecureRandom();

    private ValidationUtils() {}

    public static String normalizeEmail(String raw) {
        return raw == null ? "" : raw.trim().toLowerCase();
    }

    public static boolean isValidEmail(String raw) {
        String email = normalizeEmail(raw);
        return !email.isEmpty() && email.length() <= 160 && EMAIL_PATTERN.matcher(email).matches();
    }

    public static boolean isValidScholarNo(String raw) {
        if (raw == null) return false;
        return SCHOLAR_NO_PATTERN.matcher(raw.trim().toUpperCase()).matches();
    }

    public static String validatePasswordStrength(String password) {
        if (password == null || password.length() < 10) {
            return "Password must be at least 10 characters long.";
        }
        boolean hasUpper = false, hasLower = false, hasDigit = false, hasSymbol = false;
        for (char c : password.toCharArray()) {
            if (Character.isUpperCase(c)) hasUpper = true;
            else if (Character.isLowerCase(c)) hasLower = true;
            else if (Character.isDigit(c)) hasDigit = true;
            else hasSymbol = true;
        }
        if (!hasUpper || !hasLower || !hasDigit || !hasSymbol) {
            return "Password must include uppercase, lowercase, a number, and a symbol.";
        }
        return null;
    }

    public static String generateStrongPassword(int length) {
        int safeLen = Math.max(12, Math.min(length, 24));
        char[] chars = new char[safeLen];
        chars[0] = UPPER.charAt(RANDOM.nextInt(UPPER.length()));
        chars[1] = LOWER.charAt(RANDOM.nextInt(LOWER.length()));
        chars[2] = DIGITS.charAt(RANDOM.nextInt(DIGITS.length()));
        chars[3] = SYMBOLS.charAt(RANDOM.nextInt(SYMBOLS.length()));
        for (int i = 4; i < safeLen; i++) {
            chars[i] = ALL.charAt(RANDOM.nextInt(ALL.length()));
        }
        for (int i = safeLen - 1; i > 0; i--) {
            int j = RANDOM.nextInt(i + 1);
            char tmp = chars[i];
            chars[i] = chars[j];
            chars[j] = tmp;
        }
        return new String(chars);
    }

    public static String validateServerUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return "Enter the SchoolDesk server address.";
        }
        try {
            URI uri = URI.create(rawUrl.trim());
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
            if (host.isEmpty()) {
                return "Server address must include a valid host name.";
            }
            boolean isLocal = host.equals("localhost") || host.equals("127.0.0.1") || host.equals("::1");
            if (!scheme.equals("https") && !(scheme.equals("http") && isLocal)) {
                return "HTTPS is required for all server addresses except localhost.";
            }
            return null;
        } catch (IllegalArgumentException e) {
            return "Enter a valid URL (for example https://schooldesk.onrender.com).";
        }
    }

    public static String maskEmail(String email) {
        if (email == null || !email.contains("@")) return "***";
        String[] parts = email.split("@", 2);
        String local = parts[0];
        String visible = local.length() <= 2 ? local.substring(0, 1) : local.substring(0, 2);
        return visible + "***@" + parts[1];
    }
}
