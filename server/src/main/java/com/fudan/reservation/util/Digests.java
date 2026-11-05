package com.fudan.reservation.util;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

public final class Digests {
    private Digests() {}
    public static byte[] sha256(String input) {
        try { return MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8)); }
        catch (java.security.NoSuchAlgorithmException exception) { throw new IllegalStateException("SHA-256 unavailable"); }
    }
    public static String hex(String input) {
        StringBuilder result = new StringBuilder();
        for (byte value : sha256(input)) result.append(String.format("%02x", value & 255));
        return result.toString();
    }
}
