package com.schooldesk.server.service.integration;

public interface EmailSender {
    void send(String toEmail, String subject, String bodyText, String templateTag);
    String mode();
}
