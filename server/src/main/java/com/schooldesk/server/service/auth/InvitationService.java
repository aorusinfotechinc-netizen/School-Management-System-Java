package com.schooldesk.server.service.auth;

import com.schooldesk.common.domain.AccessGroupCode;
import com.schooldesk.common.domain.InvitationStatus;
import com.schooldesk.common.domain.InvitationTarget;
import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.domain.RoleCode;
import com.schooldesk.common.dto.AuthDtos.CreateInvitationRequest;
import com.schooldesk.common.dto.AuthDtos.InvitationResponse;
import com.schooldesk.common.validation.ValidationUtils;
import com.schooldesk.server.entity.InvitationEntity;
import com.schooldesk.server.repository.InvitationRepository;
import com.schooldesk.server.security.AuthenticatedUser;
import com.schooldesk.server.security.CryptoTokenService;
import com.schooldesk.server.service.integration.EmailSender;
import com.schooldesk.server.service.log.AuditLogService;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class InvitationService {
    private final InvitationRepository invitationRepository;
    private final CryptoTokenService cryptoTokenService;
    private final EmailSender emailSender;
    private final AuditLogService auditLogService;

    public InvitationService(
            InvitationRepository invitationRepository,
            CryptoTokenService cryptoTokenService,
            EmailSender emailSender,
            AuditLogService auditLogService
    ) {
        this.invitationRepository = invitationRepository;
        this.cryptoTokenService = cryptoTokenService;
        this.emailSender = emailSender;
        this.auditLogService = auditLogService;
    }

    @Transactional
    public InvitationResponse create(AuthenticatedUser actor, CreateInvitationRequest req) {
        if (req.displayName() == null || req.displayName().trim().length() < 2) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the recipient's full name.");
        }
        authorizeCreation(actor, req.targetType());

        InvitationEntity inv = new InvitationEntity();
        inv.setTargetType(req.targetType());
        inv.setDisplayName(req.displayName().trim());
        inv.setInvitedBy(actor.id());
        inv.setStatus(InvitationStatus.PENDING);
        inv.setExpiresAt(Instant.now().plus(Duration.ofDays(7)));

        String oneTimeCodeToPrint = null;
        if (req.targetType() == InvitationTarget.PRINCIPAL || req.targetType() == InvitationTarget.STAFF) {
            String email = ValidationUtils.normalizeEmail(req.invitedEmail());
            if (!ValidationUtils.isValidEmail(email)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid Gmail address for the staff invitation.");
            }
            inv.setInvitedEmail(email);
            if (req.targetType() == InvitationTarget.STAFF) {
                if (req.accessGroups() == null || req.accessGroups().isEmpty()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Assign at least one access group.");
                }
                inv.setAccessGroups(req.accessGroups().stream().map(Enum::name).collect(Collectors.joining(",")));
            }
            InvitationEntity saved = invitationRepository.save(inv);
            emailSender.send(
                    email,
                    "SchoolDesk Account Invitation",
                    "Hello " + saved.getDisplayName() + ",\n\n"
                            + "You have been invited to SchoolDesk (" + saved.getTargetType().name() + ").\n"
                            + "Open the SchoolDesk app, choose Activate Account -> Staff / Teacher, and enter this Gmail address to receive your verification code.",
                    "INVITE_" + saved.getTargetType().name()
            );
            auditLogService.record(LogCategory.ACTIVITY, actor, "INVITE_STAFF", "invitations",
                    ValidationUtils.maskEmail(email), "INFO", "Invited " + saved.getTargetType().name());
            return toResponse(saved, null);
        } else {
            if (!ValidationUtils.isValidScholarNo(req.scholarNo())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid Scholar Number.");
            }
            oneTimeCodeToPrint = cryptoTokenService.generateOneTimeActivationCode();
            inv.setScholarNo(req.scholarNo().trim().toUpperCase());
            inv.setStudentId(req.studentId());
            inv.setCodeHash(cryptoTokenService.hash(oneTimeCodeToPrint));
            InvitationEntity saved = invitationRepository.save(inv);
            auditLogService.record(LogCategory.ACTIVITY, actor, "INVITE_" + saved.getTargetType().name(), "invitations",
                    saved.getScholarNo(), "INFO", "Generated one-time activation code (raw code not logged).");
            return toResponse(saved, oneTimeCodeToPrint);
        }
    }

    public List<InvitationResponse> listForActor(AuthenticatedUser actor) {
        return invitationRepository.findAllByOrderByCreatedAtDesc().stream()
                .filter(inv -> {
                    if (actor.role() == RoleCode.SUPER_ADMIN || actor.role() == RoleCode.PRINCIPAL) return true;
                    return actor.hasGroup(AccessGroupCode.OFFICE_MANAGEMENT)
                            && (inv.getTargetType() == InvitationTarget.STUDENT || inv.getTargetType() == InvitationTarget.PARENT);
                })
                .map(inv -> toResponse(inv, null))
                .toList();
    }

    @Transactional
    public void revoke(AuthenticatedUser actor, UUID invitationId, String reason) {
        InvitationEntity inv = invitationRepository.findById(invitationId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Invitation not found."));
        authorizeCreation(actor, inv.getTargetType());
        inv.setStatus(InvitationStatus.REVOKED);
        inv.setRevokedBy(actor.id());
        inv.setRevokeReason(reason == null || reason.isBlank() ? "Revoked by administrator" : reason.trim());
        invitationRepository.save(inv);
        auditLogService.record(LogCategory.ACTIVITY, actor, "REVOKE_INVITATION", "invitations",
                inv.getId().toString(), "WARN", inv.getRevokeReason());
    }

    private void authorizeCreation(AuthenticatedUser actor, InvitationTarget target) {
        if (target == InvitationTarget.PRINCIPAL && actor.role() != RoleCode.SUPER_ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the Super Admin can invite the Principal.");
        }
        if (target == InvitationTarget.STAFF
                && actor.role() != RoleCode.SUPER_ADMIN && actor.role() != RoleCode.PRINCIPAL) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only Principal or Super Admin can invite teachers and staff.");
        }
        if ((target == InvitationTarget.STUDENT || target == InvitationTarget.PARENT)
                && actor.role() != RoleCode.SUPER_ADMIN
                && actor.role() != RoleCode.PRINCIPAL
                && !actor.hasGroup(AccessGroupCode.OFFICE_MANAGEMENT)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Office Management access is required to enable student/parent accounts.");
        }
    }

    private InvitationResponse toResponse(InvitationEntity inv, String oneTimeCode) {
        List<AccessGroupCode> groups = inv.getAccessGroups() == null || inv.getAccessGroups().isBlank()
                ? List.of()
                : Arrays.stream(inv.getAccessGroups().split(","))
                        .map(String::trim)
                        .filter(s -> !s.isEmpty())
                        .map(AccessGroupCode::valueOf)
                        .toList();
        return new InvitationResponse(
                inv.getId(), inv.getTargetType(), inv.getInvitedEmail(), inv.getDisplayName(),
                inv.getScholarNo(), groups, inv.getStatus(), inv.getExpiresAt(), inv.getCreatedAt(), oneTimeCode
        );
    }
}
