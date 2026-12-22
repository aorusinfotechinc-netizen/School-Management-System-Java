package com.schooldesk.server.service.auth;

import com.schooldesk.common.domain.AccessGroupCode;
import com.schooldesk.common.domain.AccountStatus;
import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.domain.OtpPurpose;
import com.schooldesk.common.domain.RoleCode;
import com.schooldesk.common.dto.AuthDtos.AuthTokenResponse;
import com.schooldesk.common.dto.AuthDtos.ChangePasswordRequest;
import com.schooldesk.common.dto.AuthDtos.LoginRequest;
import com.schooldesk.common.dto.AuthDtos.OtpChallengeResponse;
import com.schooldesk.common.dto.AuthDtos.ResendOtpRequest;
import com.schooldesk.common.dto.AuthDtos.UserSession;
import com.schooldesk.common.dto.AuthDtos.VerifyOtpRequest;
import com.schooldesk.common.validation.ValidationUtils;
import com.schooldesk.server.entity.OtpCodeEntity;
import com.schooldesk.server.entity.UserEntity;
import com.schooldesk.server.repository.OtpCodeRepository;
import com.schooldesk.server.repository.UserRepository;
import com.schooldesk.server.security.AuthenticatedUser;
import com.schooldesk.server.security.CryptoTokenService;
import com.schooldesk.server.security.JwtService;
import com.schooldesk.server.security.RateLimiterService;
import com.schooldesk.server.service.integration.EmailSender;
import com.schooldesk.server.service.log.AuditLogService;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AuthService {
    public static final int OTP_EXPIRY_SECONDS = 300;
    public static final int OTP_RESEND_COOLDOWN_SECONDS = 60;
    public static final int OTP_MAX_ATTEMPTS = 5;
    public static final int MAX_FAILED_LOGINS = 5;
    public static final int LOCKOUT_MINUTES = 15;

    private final UserRepository userRepository;
    private final OtpCodeRepository otpCodeRepository;
    private final PasswordEncoder passwordEncoder;
    private final CryptoTokenService cryptoTokenService;
    private final JwtService jwtService;
    private final RateLimiterService rateLimiter;
    private final EmailSender emailSender;
    private final AuditLogService auditLogService;

    public AuthService(
            UserRepository userRepository,
            OtpCodeRepository otpCodeRepository,
            PasswordEncoder passwordEncoder,
            CryptoTokenService cryptoTokenService,
            JwtService jwtService,
            RateLimiterService rateLimiter,
            EmailSender emailSender,
            AuditLogService auditLogService
    ) {
        this.userRepository = userRepository;
        this.otpCodeRepository = otpCodeRepository;
        this.passwordEncoder = passwordEncoder;
        this.cryptoTokenService = cryptoTokenService;
        this.jwtService = jwtService;
        this.rateLimiter = rateLimiter;
        this.emailSender = emailSender;
        this.auditLogService = auditLogService;
    }

    @Transactional
    public AuthTokenResponse login(LoginRequest req, String clientIp) {
        String email = ValidationUtils.normalizeEmail(req.email());
        if (!ValidationUtils.isValidEmail(email) || req.password() == null || req.password().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid Gmail address and password.");
        }
        if (!rateLimiter.allow("login:" + clientIp + ":" + email, 10, 60)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many sign-in attempts. Wait one minute.");
        }

        UserEntity user = userRepository.findByEmailAndLoginType(email, req.loginType())
                .orElseThrow(() -> {
                    auditLogService.recordSystem(LogCategory.LOGIN, email, req.loginType().name(),
                            "LOGIN_FAILED", "auth", email, "WARN", "Unknown email or login type.");
                    return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid Gmail address or password.");
                });

        if (user.getStatus() == AccountStatus.REVOKED) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "This account has been revoked. Contact the school.");
        }
        if (user.getLockedUntil() != null && user.getLockedUntil().isAfter(Instant.now())) {
            long mins = Math.max(1, Duration.between(Instant.now(), user.getLockedUntil()).toMinutes() + 1);
            throw new ResponseStatusException(HttpStatus.LOCKED,
                    "Account locked after 5 failed attempts. Try again in " + mins + " minute(s).");
        }

        if (!passwordEncoder.matches(req.password(), user.getPasswordHash())) {
            int nextAttempts = user.getFailedAttempts() + 1;
            if (nextAttempts >= MAX_FAILED_LOGINS) {
                user.setFailedAttempts(0);
                user.setLockedUntil(Instant.now().plus(Duration.ofMinutes(LOCKOUT_MINUTES)));
                userRepository.save(user);
                auditLogService.recordSystem(LogCategory.LOGIN, email, user.getRole().getCode(),
                        "ACCOUNT_LOCKED", "auth", user.getId().toString(), "WARN", "Locked for 15 minutes after 5 failed logins.");
                throw new ResponseStatusException(HttpStatus.LOCKED, "Account locked for 15 minutes after 5 failed attempts.");
            }
            user.setFailedAttempts(nextAttempts);
            userRepository.save(user);
            auditLogService.recordSystem(LogCategory.LOGIN, email, user.getRole().getCode(),
                    "LOGIN_FAILED", "auth", user.getId().toString(), "WARN", "Incorrect password.");
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid Gmail address or password.");
        }

        user.setFailedAttempts(0);
        user.setLockedUntil(null);
        user.setMustChangePassword(false);
        userRepository.save(user);

        RoleCode role = RoleCode.valueOf(user.getRole().getCode());
        String token = jwtService.issueAccessToken(user.getId(), user.getEmail(), user.getLoginType(), role, user.getTokenVersion());
        UserSession session = toSession(user);

        auditLogService.recordSystem(LogCategory.LOGIN, user.getEmail(), role.name(),
                "LOGIN_SUCCESS", "auth", user.getLoginType().name(), "INFO", "Signed in directly with email and password.");
        return new AuthTokenResponse(token, jwtService.getAccessTtlSeconds(), session);
    }

    @Transactional
    public AuthTokenResponse verifyLoginOtp(VerifyOtpRequest req) {
        if (req.otpId() == null || req.code() == null || !req.code().matches("\\d{6}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the 6-digit verification code.");
        }
        OtpCodeEntity otp = otpCodeRepository.findById(req.otpId())
                .filter(o -> o.getPurpose() == OtpPurpose.LOGIN)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Verification session not found."));

        validateAndConsumeOtp(otp, req.code());

        UserEntity user = userRepository.findById(otp.getUserId())
                .filter(u -> u.getStatus() == AccountStatus.ACTIVE)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account is not active."));

        RoleCode role = RoleCode.valueOf(user.getRole().getCode());
        String token = jwtService.issueAccessToken(user.getId(), user.getEmail(), user.getLoginType(), role, user.getTokenVersion());
        UserSession session = toSession(user);

        auditLogService.recordSystem(LogCategory.LOGIN, user.getEmail(), role.name(),
                "LOGIN_SUCCESS", "auth", user.getLoginType().name(), "INFO", "Signed in via Gmail OTP.");
        return new AuthTokenResponse(token, jwtService.getAccessTtlSeconds(), session);
    }

    @Transactional
    public OtpChallengeResponse resendOtp(ResendOtpRequest req) {
        OtpCodeEntity existing = otpCodeRepository.findById(req.otpId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Verification session not found."));
        long elapsed = Duration.between(existing.getLastSentAt(), Instant.now()).toSeconds();
        if (elapsed < OTP_RESEND_COOLDOWN_SECONDS) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Please wait " + (OTP_RESEND_COOLDOWN_SECONDS - elapsed) + " second(s) before resending.");
        }
        String name = existing.getUserId() == null ? "SchoolDesk User"
                : userRepository.findById(existing.getUserId()).map(UserEntity::getDisplayName).orElse("SchoolDesk User");
        OtpCodeEntity fresh = issueOtp(existing.getUserId(), existing.getInvitationId(),
                existing.getEmail(), existing.getLoginType(), existing.getPurpose(), name);
        return new OtpChallengeResponse(
                true, fresh.getId(), ValidationUtils.maskEmail(fresh.getEmail()),
                OTP_EXPIRY_SECONDS, OTP_RESEND_COOLDOWN_SECONDS, emailSender.mode()
        );
    }

    @Transactional
    public AuthTokenResponse changePassword(AuthenticatedUser actor, ChangePasswordRequest req) {
        UserEntity user = userRepository.findById(actor.id())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found."));
        if (!passwordEncoder.matches(req.currentPassword(), user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Current password is incorrect.");
        }
        String weakReason = ValidationUtils.validatePasswordStrength(req.newPassword());
        if (weakReason != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, weakReason);
        }
        user.setPasswordHash(passwordEncoder.encode(req.newPassword()));
        user.setMustChangePassword(false);
        user.setTokenVersion(user.getTokenVersion() + 1);
        userRepository.save(user);

        auditLogService.record(LogCategory.ACTIVITY, actor, "CHANGE_PASSWORD", "auth",
                actor.email(), "INFO", "Password updated; all other active sessions ended.");

        String token = jwtService.issueAccessToken(
                user.getId(), user.getEmail(), user.getLoginType(), RoleCode.valueOf(user.getRole().getCode()), user.getTokenVersion());
        return new AuthTokenResponse(token, jwtService.getAccessTtlSeconds(), toSession(user));
    }

    public OtpCodeEntity issueOtp(
            UUID userId, UUID invitationId, String email, LoginType loginType, OtpPurpose purpose, String recipientName
    ) {
        List<OtpCodeEntity> open = otpCodeRepository.findByEmailAndLoginTypeAndPurposeAndConsumedAtIsNull(email, loginType, purpose);
        Instant now = Instant.now();
        for (OtpCodeEntity prev : open) {
            prev.setConsumedAt(now);
        }
        otpCodeRepository.saveAll(open);

        String rawCode = cryptoTokenService.generateSixDigitOtp();
        OtpCodeEntity entity = new OtpCodeEntity();
        entity.setUserId(userId);
        entity.setInvitationId(invitationId);
        entity.setEmail(email);
        entity.setLoginType(loginType);
        entity.setPurpose(purpose);
        entity.setCodeHash(cryptoTokenService.hash(rawCode));
        entity.setExpiresAt(now.plusSeconds(OTP_EXPIRY_SECONDS));
        entity.setAttempts(0);
        entity.setLastSentAt(now);
        OtpCodeEntity saved = otpCodeRepository.save(entity);

        String subject = switch (purpose) {
            case LOGIN -> "SchoolDesk Sign-In Code";
            case STAFF_INVITE -> "SchoolDesk Staff Invitation Verification Code";
            case RECOVERY -> "SchoolDesk Account Recovery Code";
        };
        String body = "Hello " + recipientName + ",\n\n"
                + "Your 6-digit SchoolDesk code is: " + rawCode + "\n\n"
                + "It expires in 5 minutes and can be used once. Do not share this code with anyone.";
        emailSender.send(email, subject, body, "OTP_" + purpose.name());
        return saved;
    }

    public void validateAndConsumeOtp(OtpCodeEntity otp, String rawCode) {
        if (otp.getConsumedAt() != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This verification code was already used.");
        }
        if (otp.getExpiresAt().isBefore(Instant.now())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This verification code has expired (5 minute limit).");
        }
        if (otp.getAttempts() >= OTP_MAX_ATTEMPTS) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many wrong attempts. Request a new code.");
        }
        if (!cryptoTokenService.matches(rawCode, otp.getCodeHash())) {
            int next = otp.getAttempts() + 1;
            otp.setAttempts(next);
            otpCodeRepository.save(otp);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Incorrect verification code. " + Math.max(0, OTP_MAX_ATTEMPTS - next) + " attempt(s) left.");
        }
        otp.setConsumedAt(Instant.now());
        otpCodeRepository.save(otp);
    }

    public UserSession toSession(UserEntity user) {
        List<AccessGroupCode> groups = user.getAccessGroups().stream()
                .map(g -> AccessGroupCode.valueOf(g.getCode()))
                .toList();
        return new UserSession(
                user.getId(),
                user.getEmail(),
                user.getLoginType(),
                user.getDisplayName(),
                RoleCode.valueOf(user.getRole().getCode()),
                groups,
                false,
                user.getLinkedStaffId(),
                user.getLinkedStudentId()
        );
    }
}
