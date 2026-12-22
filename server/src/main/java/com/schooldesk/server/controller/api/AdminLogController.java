package com.schooldesk.server.controller.api;

import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.dto.AuthDtos.AuditLogEntry;
import com.schooldesk.server.service.log.AuditLogService;
import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/admin/logs")
@PreAuthorize("hasRole('SUPER_ADMIN')")
public class AdminLogController {
    private final AuditLogService auditLogService;

    public AdminLogController(AuditLogService auditLogService) {
        this.auditLogService = auditLogService;
    }

    @GetMapping
    public List<AuditLogEntry> list(
            @RequestParam(name = "category", required = false) LogCategory category,
            @RequestParam(name = "limit", defaultValue = "100") int limit
    ) {
        return auditLogService.list(category, limit);
    }
}
