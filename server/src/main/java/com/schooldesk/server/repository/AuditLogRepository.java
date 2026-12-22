package com.schooldesk.server.repository;

import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.server.entity.AuditLogEntity;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AuditLogRepository extends JpaRepository<AuditLogEntity, UUID> {
    List<AuditLogEntity> findByLogCategoryOrderByCreatedAtDesc(LogCategory category, Pageable pageable);
    List<AuditLogEntity> findAllByOrderByCreatedAtDesc(Pageable pageable);
}
