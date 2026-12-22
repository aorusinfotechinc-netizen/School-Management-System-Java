package com.schooldesk.server.repository;

import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.domain.OtpPurpose;
import com.schooldesk.server.entity.OtpCodeEntity;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface OtpCodeRepository extends JpaRepository<OtpCodeEntity, UUID> {
    List<OtpCodeEntity> findByEmailAndLoginTypeAndPurposeAndConsumedAtIsNull(
            String email, LoginType loginType, OtpPurpose purpose);
}
