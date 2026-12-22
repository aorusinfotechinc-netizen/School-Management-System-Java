package com.schooldesk.server.repository;

import com.schooldesk.common.domain.LoginType;
import com.schooldesk.server.entity.UserEntity;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<UserEntity, UUID> {
    Optional<UserEntity> findByEmailAndLoginType(String email, LoginType loginType);
    boolean existsByRoleCode(String roleCode);
    Optional<UserEntity> findFirstByRoleCode(String roleCode);
}
