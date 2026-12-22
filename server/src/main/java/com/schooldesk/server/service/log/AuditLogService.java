package com.schooldesk.server.service.log;

import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.dto.AuthDtos.AuditLogEntry;
import com.schooldesk.server.entity.AuditLogEntity;
import com.schooldesk.server.repository.AuditLogRepository;
import com.schooldesk.server.security.AuthenticatedUser;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

@Service
public class AuditLogService {
    private final AuditLogRepository auditLogRepository;

    public AuditLogService(AuditLogRepository auditLogRepository) {
        this.auditLogRepository = auditLogRepository;
    }

    public void record(
            LogCategory category,
            AuthenticatedUser actor,
            String action,
            String module,
            String recordRef,
            String severity,
            String details
    ) {
        AuditLogEntity entity = new AuditLogEntity();
        entity.setLogCategory(category);
        if (actor != null) {
            entity.setActorUserId(actor.id());
            entity.setActorEmail(actor.email());
            entity.setActorRole(actor.role().name());
        }
        entity.setAction(action);
        entity.setModule(module);
        entity.setRecordRef(recordRef == null ? "" : recordRef);
        entity.setSeverity(severity == null ? "INFO" : severity);
        entity.setDetails(sanitize(details));
        auditLogRepository.save(entity);
    }

    public void recordSystem(
            LogCategory category,
            String actorEmail,
            String actorRole,
            String action,
            String module,
            String recordRef,
            String severity,
            String details
    ) {
        AuditLogEntity entity = new AuditLogEntity();
        entity.setLogCategory(category);
        entity.setActorEmail(actorEmail == null ? "system" : actorEmail);
        entity.setActorRole(actorRole == null ? "SYSTEM" : actorRole);
        entity.setAction(action);
        entity.setModule(module);
        entity.setRecordRef(recordRef == null ? "" : recordRef);
        entity.setSeverity(severity == null ? "INFO" : severity);
        entity.setDetails(sanitize(details));
        auditLogRepository.save(entity);
    }

    public List<AuditLogEntry> list(LogCategory category, int limit) {
        int capped = Math.max(10, Math.min(limit, 250));
        PageRequest page = PageRequest.of(0, capped);
        List<AuditLogEntity> rows = category == null
                ? auditLogRepository.findAllByOrderByCreatedAtDesc(page)
                : auditLogRepository.findByLogCategoryOrderByCreatedAtDesc(category, page);
        return rows.stream()
                .map(r -> new AuditLogEntry(
                        r.getId(),
                        r.getLogCategory(),
                        r.getActorEmail(),
                        r.getActorRole(),
                        r.getAction(),
                        r.getModule(),
                        r.getRecordRef(),
                        r.getSeverity(),
                        r.getDetails(),
                        r.getCreatedAt()
                ))
                .toList();
    }

    private String sanitize(String input) {
        if (input == null) return "";
        return input.replaceAll("(?i)(password|otp|token|secret)\\s*[:=]\\s*\\S+", "$1=[REDACTED]");
    }
}
