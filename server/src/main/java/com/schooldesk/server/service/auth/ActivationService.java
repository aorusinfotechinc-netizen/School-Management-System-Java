package com.schooldesk.server.service.auth;

import com.schooldesk.common.domain.AccountStatus;
import com.schooldesk.common.domain.InvitationStatus;
import com.schooldesk.common.domain.InvitationTarget;
import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.domain.OtpPurpose;
import com.schooldesk.common.domain.VerificationPurpose;
import com.schooldesk.common.dto.AuthDtos.ActivationLinkResponse;
import com.schooldesk.common.dto.AuthDtos.ActivationStatusResponse;
import com.schooldesk.common.dto.AuthDtos.CompleteActivationRequest;
import com.schooldesk.common.dto.AuthDtos.OtpChallengeResponse;
import com.schooldesk.common.dto.AuthDtos.SimpleMessageResponse;
import com.schooldesk.common.dto.AuthDtos.StaffActivationStartRequest;
import com.schooldesk.common.dto.AuthDtos.StaffActivationSubmitFutureEmailRequest;
import com.schooldesk.common.dto.AuthDtos.StaffActivationVerifyCodeRequest;
import com.schooldesk.common.dto.AuthDtos.StudentParentActivationStartRequest;
import com.schooldesk.common.validation.ValidationUtils;
import com.schooldesk.server.entity.AccessGroupEntity;
import com.schooldesk.server.entity.InvitationEntity;
import com.schooldesk.server.entity.OtpCodeEntity;
import com.schooldesk.server.entity.RoleEntity;
import com.schooldesk.server.entity.UserEntity;
import com.schooldesk.server.entity.VerificationTokenEntity;
import com.schooldesk.server.repository.AccessGroupRepository;
import com.schooldesk.server.repository.InvitationRepository;
import com.schooldesk.server.repository.OtpCodeRepository;
import com.schooldesk.server.repository.RoleRepository;
import com.schooldesk.server.repository.UserRepository;
import com.schooldesk.server.repository.VerificationTokenRepository;
import com.schooldesk.server.security.CryptoTokenService;
import com.schooldesk.server.security.JwtService;
import com.schooldesk.server.security.RateLimiterService;
import com.schooldesk.server.service.integration.EmailSender;
import com.schooldesk.server.service.log.AuditLogService;
import io.jsonwebtoken.Claims;
import java.time.Instant;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ActivationService {
    private static final int LINK_EXPIRY_SECONDS = 1800; // 30 minutes

    private final InvitationRepository invitationRepository;
    private final OtpCodeRepository otpCodeRepository;
    private final VerificationTokenRepository tokenRepository;
    private final UserRepository userRepository;
    private final RoleRepository roleRepository;
    private final AccessGroupRepository accessGroupRepository;
    private final AuthService authService;
    private final CryptoTokenService cryptoTokenService;
    private final JwtService jwtService;
    private final PasswordEncoder passwordEncoder;
    private final RateLimiterService rateLimiter;
    private final EmailSender emailSender;
    private final AuditLogService auditLogService;
    private final String appBaseUrl;

    public ActivationService(
            InvitationRepository invitationRepository,
            OtpCodeRepository otpCodeRepository,
            VerificationTokenRepository tokenRepository,
            UserRepository userRepository,
            RoleRepository roleRepository,
            AccessGroupRepository accessGroupRepository,
            AuthService authService,
            CryptoTokenService cryptoTokenService,
            JwtService jwtService,
            PasswordEncoder passwordEncoder,
            RateLimiterService rateLimiter,
            EmailSender emailSender,
            AuditLogService auditLogService,
            @Value("${schooldesk.app-base-url}") String appBaseUrl
    ) {
        this.invitationRepository = invitationRepository;
        this.otpCodeRepository = otpCodeRepository;
        this.tokenRepository = tokenRepository;
        this.userRepository = userRepository;
        this.roleRepository = roleRepository;
        this.accessGroupRepository = accessGroupRepository;
        this.authService = authService;
        this.cryptoTokenService = cryptoTokenService;
        this.jwtService = jwtService;
        this.passwordEncoder = passwordEncoder;
        this.rateLimiter = rateLimiter;
        this.emailSender = emailSender;
        this.auditLogService = auditLogService;
        this.appBaseUrl = appBaseUrl.endsWith("/") ? appBaseUrl.substring(0, appBaseUrl.length() - 1) : appBaseUrl;
    }

    // Staff Step 1: verify invited Gmail via OTP (never reveals whether invitation exists)
    @Transactional
    public OtpChallengeResponse startStaffActivation(StaffActivationStartRequest req, String clientIp) {
        String email = ValidationUtils.normalizeEmail(req.invitedEmail());
        if (!ValidationUtils.isValidEmail(email)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid Gmail address.");
        }
        if (!rateLimiter.allow("act-staff:" + clientIp + ":" + email, 6, 60)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many attempts. Wait one minute.");
        }

        InvitationEntity inv = invitationRepository
                .findFirstByInvitedEmailAndStatusInOrderByCreatedAtDesc(
                        email, List.of(InvitationStatus.PENDING, InvitationStatus.EMAIL_VERIFIED, InvitationStatus.LINK_SENT))
                .filter(i -> i.getExpiresAt().isAfter(Instant.now()))
                .filter(i -> i.getTargetType() == InvitationTarget.PRINCIPAL || i.getTargetType() == InvitationTarget.STAFF)
                .orElse(null);

        if (inv == null) {
            return new OtpChallengeResponse(true, null, ValidationUtils.maskEmail(email),
                    AuthService.OTP_EXPIRY_SECONDS, AuthService.OTP_RESEND_COOLDOWN_SECONDS, emailSender.mode());
        }

        OtpCodeEntity otp = authService.issueOtp(null, inv.getId(), email, LoginType.TEACHER, OtpPurpose.STAFF_INVITE, inv.getDisplayName());
        return new OtpChallengeResponse(true, otp.getId(), ValidationUtils.maskEmail(email),
                AuthService.OTP_EXPIRY_SECONDS, AuthService.OTP_RESEND_COOLDOWN_SECONDS, emailSender.mode());
    }

    // Staff Step 2: verify OTP on invited Gmail -> issue short-lived activationTicket
    @Transactional
    public Map<String, String> verifyStaffInviteCode(StaffActivationVerifyCodeRequest req) {
        if (req.otpId() == null || req.code() == null || !req.code().matches("\\d{6}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the 6-digit code sent to the invited Gmail.");
        }
        OtpCodeEntity otp = otpCodeRepository.findById(req.otpId())
                .filter(o -> o.getPurpose() == OtpPurpose.STAFF_INVITE && o.getInvitationId() != null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired activation code."));

        authService.validateAndConsumeOtp(otp, req.code());

        InvitationEntity inv = invitationRepository.findById(otp.getInvitationId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invitation no longer valid."));
        inv.setStatus(InvitationStatus.EMAIL_VERIFIED);
        invitationRepository.save(inv);

        String ticket = jwtService.issueTicket("STAFF_ACTIVATION", inv.getId().toString(), Map.of());
        return Map.of("activationTicket", ticket, "displayName", inv.getDisplayName());
    }

    // Staff Step 3: submit future Gmail -> send verification link with Confirm button
    @Transactional
    public ActivationLinkResponse submitStaffFutureEmail(StaffActivationSubmitFutureEmailRequest req) {
        Claims claims;
        try {
            claims = jwtService.parseAndValidate(req.activationTicket(), "STAFF_ACTIVATION");
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Activation session expired. Verify your invited Gmail again.");
        }
        UUID invId = UUID.fromString(claims.getSubject());
        InvitationEntity inv = invitationRepository.findById(invId)
                .filter(i -> i.getStatus() == InvitationStatus.EMAIL_VERIFIED || i.getStatus() == InvitationStatus.LINK_SENT)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invitation is not eligible for verification."));

        String futureEmail = ValidationUtils.normalizeEmail(req.futureEmail());
        if (!ValidationUtils.isValidEmail(futureEmail)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid future Gmail address.");
        }
        if (userRepository.findByEmailAndLoginType(futureEmail, LoginType.TEACHER).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "That Gmail address is already linked to a teacher/staff account.");
        }

        if (req.displayName() != null && req.displayName().trim().length() >= 2) {
            inv.setDisplayName(req.displayName().trim());
        }
        inv.setStatus(InvitationStatus.LINK_SENT);
        invitationRepository.save(inv);

        VerificationTokenEntity token = createAndSendLink(VerificationPurpose.STAFF_NEW_EMAIL, null, inv.getId(), futureEmail, inv.getDisplayName());
        return new ActivationLinkResponse(token.getId(),
                "Verification link sent to your Gmail. Open it and click Confirm Gmail Address.", LINK_EXPIRY_SECONDS);
    }

    // Student / Parent Step 1: Scholar No + one-time office activation code -> send verification link
    @Transactional
    public ActivationLinkResponse startStudentOrParentActivation(StudentParentActivationStartRequest req, String clientIp) {
        if (req.loginType() != LoginType.STUDENT && req.loginType() != LoginType.PARENT) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use the Staff activation tab for teacher/staff accounts.");
        }
        if (!ValidationUtils.isValidScholarNo(req.scholarNo()) || req.activationCode() == null || req.activationCode().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter both Scholar Number and the one-time activation code from the office.");
        }
        String email = ValidationUtils.normalizeEmail(req.email());
        if (!ValidationUtils.isValidEmail(email)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid Gmail address.");
        }
        String scholarNo = req.scholarNo().trim().toUpperCase();
        if (!rateLimiter.allow("act-sp:" + clientIp + ":" + scholarNo, 6, 60)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many attempts. Wait one minute.");
        }

        InvitationTarget target = req.loginType() == LoginType.STUDENT ? InvitationTarget.STUDENT : InvitationTarget.PARENT;
        InvitationEntity inv = invitationRepository
                .findFirstByScholarNoAndTargetTypeAndStatusInOrderByCreatedAtDesc(
                        scholarNo, target, List.of(InvitationStatus.PENDING, InvitationStatus.LINK_SENT))
                .filter(i -> i.getExpiresAt().isAfter(Instant.now()))
                .orElse(null);

        // Generic failure message — never reveals whether Scholar No exists
        if (inv == null || inv.getAttempts() >= 5 || !cryptoTokenService.matches(req.activationCode().trim().toUpperCase(), inv.getCodeHash())) {
            if (inv != null) {
                inv.setAttempts(inv.getAttempts() + 1);
                invitationRepository.save(inv);
            }
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Scholar Number or activation code is invalid or expired.");
        }
        if (userRepository.findByEmailAndLoginType(email, req.loginType()).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "That Gmail address is already registered for this login type.");
        }

        inv.setStatus(InvitationStatus.LINK_SENT);
        invitationRepository.save(inv);
        VerificationPurpose purpose = req.loginType() == LoginType.STUDENT
                ? VerificationPurpose.STUDENT_EMAIL : VerificationPurpose.PARENT_EMAIL;
        VerificationTokenEntity token = createAndSendLink(purpose, null, inv.getId(), email, inv.getDisplayName());
        return new ActivationLinkResponse(token.getId(),
                "Verification link sent to your Gmail. Open it and click Confirm Gmail Address.", LINK_EXPIRY_SECONDS);
    }

    // Polled by Desktop app while user clicks Confirm on /verify?token=...
    public ActivationStatusResponse checkStatus(UUID tokenId) {
        VerificationTokenEntity tok = tokenRepository.findById(tokenId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Verification session not found."));
        if (tok.getConsumedAt() != null) {
            return new ActivationStatusResponse(false, true, null, "This verification link was already completed.");
        }
        if (tok.getExpiresAt().isBefore(Instant.now())) {
            return new ActivationStatusResponse(false, true, null, "Verification link expired. Start activation again.");
        }
        if (tok.getConfirmedAt() == null) {
            return new ActivationStatusResponse(false, false, null, "Waiting for you to click Confirm in the verification email...");
        }
        String setupTicket = jwtService.issueTicket("ACTIVATION_COMPLETE", tok.getId().toString(), Map.of());
        return new ActivationStatusResponse(true, false, setupTicket, "Gmail verified! Create your password now.");
    }

    // Final Step: Create password & activate account
    @Transactional
    public SimpleMessageResponse completeActivation(CompleteActivationRequest req) {
        Claims claims;
        try {
            claims = jwtService.parseAndValidate(req.setupTicket(), "ACTIVATION_COMPLETE");
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Setup session expired. Please verify your Gmail again.");
        }
        String weakReason = ValidationUtils.validatePasswordStrength(req.password());
        if (weakReason != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, weakReason);
        }

        UUID tokenId = UUID.fromString(claims.getSubject());
        VerificationTokenEntity tok = tokenRepository.findById(tokenId)
                .filter(t -> t.getConfirmedAt() != null && t.getConsumedAt() == null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Verification link is invalid or already used."));

        InvitationEntity inv = invitationRepository.findById(tok.getInvitationId())
                .filter(i -> i.getStatus() != InvitationStatus.REVOKED && i.getStatus() != InvitationStatus.COMPLETED)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invitation is no longer active."));

        LoginType loginType = switch (inv.getTargetType()) {
            case STUDENT -> LoginType.STUDENT;
            case PARENT -> LoginType.PARENT;
            case PRINCIPAL, STAFF -> LoginType.TEACHER;
        };
        String roleCode = switch (inv.getTargetType()) {
            case PRINCIPAL -> "PRINCIPAL";
            case STAFF -> "TEACHER";
            case STUDENT -> "STUDENT";
            case PARENT -> "PARENT";
        };
        RoleEntity role = roleRepository.findByCode(roleCode)
                .orElseThrow(() -> new IllegalStateException("Role missing: " + roleCode));

        UserEntity user = new UserEntity();
        user.setEmail(tok.getTargetEmail());
        user.setLoginType(loginType);
        user.setPasswordHash(passwordEncoder.encode(req.password()));
        user.setDisplayName(inv.getDisplayName());
        user.setRole(role);
        user.setStatus(AccountStatus.ACTIVE);
        user.setMustChangePassword(false);
        user.setLinkedStudentId(inv.getStudentId());

        if (inv.getTargetType() == InvitationTarget.STAFF && inv.getAccessGroups() != null && !inv.getAccessGroups().isBlank()) {
            List<String> codes = Arrays.stream(inv.getAccessGroups().split(","))
                    .map(String::trim).filter(s -> !s.isEmpty()).toList();
            List<AccessGroupEntity> groups = accessGroupRepository.findByCodeIn(codes);
            user.setAccessGroups(new HashSet<>(groups));
        }

        userRepository.save(user);
        tok.setConsumedAt(Instant.now());
        tokenRepository.save(tok);
        inv.setStatus(InvitationStatus.COMPLETED);
        invitationRepository.save(inv);

        auditLogService.recordSystem(LogCategory.ACTIVITY, user.getEmail(), roleCode,
                "ACCOUNT_ACTIVATED", "auth", inv.getTargetType().name(), "INFO", "Account activated via verified Gmail link.");
        return new SimpleMessageResponse(true, "Your account is now active. You can sign in with your Gmail and password.");
    }

    @Transactional
    public VerificationTokenEntity confirmRawToken(String rawToken) {
        String hash = cryptoTokenService.hash(rawToken);
        VerificationTokenEntity tok = tokenRepository.findByTokenHash(hash).orElse(null);
        if (tok == null || tok.getConsumedAt() != null || tok.getExpiresAt().isBefore(Instant.now())) {
            return null;
        }
        if (tok.getConfirmedAt() == null) {
            tok.setConfirmedAt(Instant.now());
            tokenRepository.save(tok);
        }
        return tok;
    }

    public VerificationTokenEntity peekRawToken(String rawToken) {
        String hash = cryptoTokenService.hash(rawToken);
        VerificationTokenEntity tok = tokenRepository.findByTokenHash(hash).orElse(null);
        if (tok == null || tok.getConsumedAt() != null || tok.getExpiresAt().isBefore(Instant.now())) {
            return null;
        }
        return tok;
    }

    private VerificationTokenEntity createAndSendLink(
            VerificationPurpose purpose, UUID userId, UUID invitationId, String email, String displayName
    ) {
        String raw = cryptoTokenService.generateUrlToken();
        VerificationTokenEntity entity = new VerificationTokenEntity();
        entity.setPurpose(purpose);
        entity.setUserId(userId);
        entity.setInvitationId(invitationId);
        entity.setTargetEmail(email);
        entity.setDisplayName(displayName);
        entity.setTokenHash(cryptoTokenService.hash(raw));
        entity.setExpiresAt(Instant.now().plusSeconds(LINK_EXPIRY_SECONDS));
        VerificationTokenEntity saved = tokenRepository.save(entity);

        String url = appBaseUrl + "/verify?token=" + raw;
        emailSender.send(
                email,
                "Verify Your Gmail Address — SchoolDesk",
                "Hello " + displayName + ",\n\n"
                        + "Open the link below and click Confirm Gmail Address to continue activating your SchoolDesk account:\n"
                        + url + "\n\nThis link expires in 30 minutes and can only be used once.",
                "VERIFY_LINK_" + purpose.name()
        );
        return saved;
    }
}
