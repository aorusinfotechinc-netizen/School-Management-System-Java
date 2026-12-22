package com.schooldesk.server.repository;

import com.schooldesk.common.domain.InvitationStatus;
import com.schooldesk.common.domain.InvitationTarget;
import com.schooldesk.server.entity.InvitationEntity;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvitationRepository extends JpaRepository<InvitationEntity, UUID> {
    Optional<InvitationEntity> findFirstByInvitedEmailAndStatusInOrderByCreatedAtDesc(
            String invitedEmail, Collection<InvitationStatus> statuses);

    Optional<InvitationEntity> findFirstByScholarNoAndTargetTypeAndStatusInOrderByCreatedAtDesc(
            String scholarNo, InvitationTarget targetType, Collection<InvitationStatus> statuses);

    List<InvitationEntity> findAllByOrderByCreatedAtDesc();
}
