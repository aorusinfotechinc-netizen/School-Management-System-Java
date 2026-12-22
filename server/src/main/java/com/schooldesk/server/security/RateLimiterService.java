package com.schooldesk.server.security;

import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

@Component
public class RateLimiterService {
    private record Bucket(int count, long windowEndMillis) {}
    private final Map<String, Bucket> buckets = new ConcurrentHashMap<>();

    public boolean allow(String key, int maxRequests, long windowSeconds) {
        long now = Instant.now().toEpochMilli();
        long windowMs = windowSeconds * 1000L;
        Bucket updated = buckets.compute(key, (k, existing) -> {
            if (existing == null || now > existing.windowEndMillis()) {
                return new Bucket(1, now + windowMs);
            }
            return new Bucket(existing.count() + 1, existing.windowEndMillis());
        });
        return updated.count() <= maxRequests;
    }
}
