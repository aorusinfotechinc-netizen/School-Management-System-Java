package com.schooldesk.server.repository;

import com.schooldesk.server.entity.AccessGroupEntity;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AccessGroupRepository extends JpaRepository<AccessGroupEntity, UUID> {
    Optional<AccessGroupEntity> findByCode(String code);
    List<AccessGroupEntity> findByCodeIn(Collection<String> codes);
}
