package com.schooldesk.server.service.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(name = "schooldesk.email.mode", havingValue = "gmail")
public class GmailApiEmailSender implements EmailSender {
    private final HttpClient http = HttpClient.newHttpClient();
    private final ObjectMapper mapper = new ObjectMapper();
    private final String clientId;
    private final String clientSecret;
    private final String refreshToken;
    private final String senderEmail;

    public GmailApiEmailSender(
            @Value("${schooldesk.email.gmail-client-id}") String clientId,
            @Value("${schooldesk.email.gmail-client-secret}") String clientSecret,
            @Value("${schooldesk.email.gmail-refresh-token}") String refreshToken,
            @Value("${schooldesk.email.gmail-sender}") String senderEmail
    ) {
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.refreshToken = refreshToken;
        this.senderEmail = senderEmail;
    }

    @Override
    public void send(String toEmail, String subject, String bodyText, String templateTag) {
        try {
            String accessToken = fetchAccessToken();
            String mime = "From: SchoolDesk <" + senderEmail + ">\r\n"
                    + "To: " + toEmail + "\r\n"
                    + "Subject: " + subject + "\r\n"
                    + "Content-Type: text/plain; charset=UTF-8\r\n\r\n"
                    + bodyText;
            String raw = Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(mime.getBytes(StandardCharsets.UTF_8));
            String payload = mapper.writeValueAsString(Map.of("raw", raw));

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://gmail.googleapis.com/gmail/v1/users/me/messages/send"))
                    .header("Authorization", "Bearer " + accessToken)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload))
                    .build();

            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                throw new IllegalStateException("Gmail API send failed with HTTP " + res.statusCode());
            }
        } catch (Exception e) {
            throw new IllegalStateException("Unable to send verification email via Gmail API.", e);
        }
    }

    private String fetchAccessToken() throws Exception {
        String form = "client_id=" + enc(clientId)
                + "&client_secret=" + enc(clientSecret)
                + "&refresh_token=" + enc(refreshToken)
                + "&grant_type=refresh_token";
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("https://oauth2.googleapis.com/token"))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form))
                .build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() != 200) {
            throw new IllegalStateException("Gmail OAuth token refresh failed with HTTP " + res.statusCode());
        }
        JsonNode json = mapper.readTree(res.body());
        return json.get("access_token").asText();
    }

    private String enc(String v) {
        return URLEncoder.encode(v == null ? "" : v, StandardCharsets.UTF_8);
    }

    @Override
    public String mode() {
        return "gmail";
    }
}
