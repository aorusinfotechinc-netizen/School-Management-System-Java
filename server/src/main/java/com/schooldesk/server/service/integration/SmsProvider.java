package com.schooldesk.server.service.integration;

public interface SmsProvider {
    void send(String phoneNumber, String templateName, String body);
}
