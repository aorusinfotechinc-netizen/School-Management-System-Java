package com.schooldesk.server.service.integration;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(name = "schooldesk.email.mode", havingValue = "test", matchIfMissing = true)
public class TestEmailSender implements EmailSender {
    private static final Logger log = LoggerFactory.getLogger(TestEmailSender.class);

    @Override
    public void send(String toEmail, String subject, String bodyText, String templateTag) {
        log.info("\n=== [EMAIL_MODE=test] {} ===\nTo: {}\nSubject: {}\n{}\n================================\n",
                templateTag, toEmail, subject, bodyText);
    }

    @Override
    public String mode() {
        return "test";
    }
}
