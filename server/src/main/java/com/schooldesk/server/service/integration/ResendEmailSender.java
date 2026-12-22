package com.schooldesk.server.service.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(name = "schooldesk.email.mode", havingValue = "resend")
public class ResendEmailSender implements EmailSender {
    private static final String RESEND_API_URL = "https://api.resend.com/emails";

    private final HttpClient http = HttpClient.newHttpClient();
    private final ObjectMapper mapper = new ObjectMapper();
    private final String apiKey;
    private final String fromAddress;

    public ResendEmailSender(
            @Value("${schooldesk.email.resend-api-key}") String apiKey,
            @Value("${schooldesk.email.resend-from:SchoolDesk <onboarding@resend.dev>}") String fromAddress
    ) {
        this.apiKey = apiKey;
        this.fromAddress = fromAddress == null || fromAddress.isBlank()
                ? "SchoolDesk <onboarding@resend.dev>"
                : fromAddress.trim();
    }

    @Override
    public void send(String toEmail, String subject, String bodyText, String templateTag) {
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException("RESEND_API_KEY is missing while EMAIL_MODE=resend.");
        }
        try {
            String payload = mapper.writeValueAsString(Map.of(
                    "from", fromAddress,
                    "to", List.of(toEmail),
                    "subject", subject,
                    "text", bodyText
            ));

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(RESEND_API_URL))
                    .header("Authorization", "Bearer " + apiKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload))
                    .build();

            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                throw new IllegalStateException("Resend API send failed with HTTP " + res.statusCode());
            }
        } catch (Exception e) {
            throw new IllegalStateException("Unable to send verification email via Resend API.", e);
        }
    }

    @Override
    public String mode() {
        return "resend";
    }
}
