package com.schooldesk.desktop.api;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.schooldesk.desktop.config.ServerConfigStore;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;

public class ApiClient {
    private final ServerConfigStore configStore;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    private final ObjectMapper mapper = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    private volatile String accessToken;

    public ApiClient(ServerConfigStore configStore) {
        this.configStore = configStore;
    }

    public void setAccessToken(String token) {
        this.accessToken = token;
    }

    public void clearAccessToken() {
        this.accessToken = null;
    }

    public CompletableFuture<Boolean> checkHealth(String baseUrl) {
        String clean = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(clean + "/actuator/health"))
                .timeout(Duration.ofSeconds(8))
                .GET()
                .build();
        return http.sendAsync(req, HttpResponse.BodyHandlers.ofString())
                .thenApply(res -> res.statusCode() == 200 && res.body().contains("UP"))
                .exceptionally(ex -> false);
    }

    public <T> CompletableFuture<T> get(String path, Class<T> responseType) {
        HttpRequest.Builder b = baseRequest(path).GET();
        return execute(b.build(), responseType);
    }

    public <T> CompletableFuture<T> getList(String path, TypeReference<T> typeRef) {
        HttpRequest req = baseRequest(path).GET().build();
        return http.sendAsync(req, HttpResponse.BodyHandlers.ofString())
                .thenApply(res -> {
                    ensureOk(res);
                    try {
                        return mapper.readValue(res.body(), typeRef);
                    } catch (Exception e) {
                        throw new RuntimeException("Could not read server response.", e);
                    }
                });
    }

    public <T> CompletableFuture<T> post(String path, Object body, Class<T> responseType) {
        try {
            String json = mapper.writeValueAsString(body);
            HttpRequest req = baseRequest(path)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json))
                    .build();
            return execute(req, responseType);
        } catch (Exception e) {
            return CompletableFuture.failedFuture(new RuntimeException("Could not prepare request.", e));
        }
    }

    private HttpRequest.Builder baseRequest(String path) {
        String base = configStore.getServerUrl();
        if (base.isBlank()) {
            throw new IllegalStateException("Server URL is not configured yet.");
        }
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(base + path))
                .timeout(Duration.ofSeconds(20));
        if (accessToken != null && !accessToken.isBlank()) {
            builder.header("Authorization", "Bearer " + accessToken);
        }
        return builder;
    }

    private <T> CompletableFuture<T> execute(HttpRequest req, Class<T> type) {
        return http.sendAsync(req, HttpResponse.BodyHandlers.ofString())
                .thenApply(res -> {
                    ensureOk(res);
                    try {
                        return mapper.readValue(res.body(), type);
                    } catch (Exception e) {
                        throw new RuntimeException("Could not read server response.", e);
                    }
                });
    }

    private void ensureOk(HttpResponse<String> res) {
        if (res.statusCode() >= 200 && res.statusCode() < 300) return;
        String msg = "Server returned error " + res.statusCode() + ".";
        try {
            JsonNode node = mapper.readTree(res.body());
            if (node.hasNonNull("message")) {
                msg = node.get("message").asText();
            }
        } catch (Exception ignored) {
        }
        throw new ApiException(res.statusCode(), msg);
    }

    public static class ApiException extends RuntimeException {
        private final int status;
        public ApiException(int status, String message) {
            super(message);
            this.status = status;
        }
        public int getStatus() {
            return status;
        }
    }
}
