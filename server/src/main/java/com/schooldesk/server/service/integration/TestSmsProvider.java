package com.schooldesk.server.service.integration;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class TestSmsProvider implements SmsProvider {
    private static final Logger log = LoggerFactory.getLogger(TestSmsProvider.class);

    @Override
    public void send(String phoneNumber, String templateName, String body) {
        log.info("[SMS_MODE=test] template={} to={} len={}", templateName, phoneNumber, body == null ? 0 : body.length());
    }
}
