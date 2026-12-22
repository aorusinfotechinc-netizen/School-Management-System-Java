package com.schooldesk.server.service.auth;

import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.domain.OtpPurpose;
import com.schooldesk.common.dto.AuthDtos.OtpChallengeResponse;
import com.schooldesk.common.dto.AuthDtos.RecoveryChangePasswordRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryConfirmNewEmailRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryRequestNewEmailRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryStartRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryVerifyOtpRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryVerifyResponse;
import com.schooldesk.common.dto.AuthDtos.SimpleMessageResponse;
import com.schooldesk.common.validation.ValidationUtils;
import com.schooldesk.server.entity.OtpCodeEntity;
import com.schooldesk.server.entity.UserEntity;
import com.schooldesk.server.repository.OtpCodeRepository;
import com.schooldesk.server.repository.UserRepository;
import com.schooldesk.server.security.JwtService;
import com.schooldesk.server.security.RateLimiterService;
import com.schooldesk.server.service.integration.EmailSender;
import com.schooldesk.server.service.log.AuditLogService;
import io.jsonwebtoken.Claims;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class RecoveryService {
    private final UserRepository userRepository;
    private final OtpCodeRepository otpCodeRepository;
    private final AuthService authService;
    private final JwtService jwtService;
    private final PasswordEncoder passwordEncoder;
    private final RateLimiterService rateLimiter;
    private final EmailSender emailSender;
    private final AuditLogService auditLogService;

    public RecoveryService(
            UserRepository userRepository,
            OtpCodeRepository otpCodeRepository,
            AuthService authService,
            JwtService jwtService,
            PasswordEncoder passwordEncoder,
            RateLimiterService rateLimiter,
            EmailSender emailSender,
            AuditLogService auditLogService
    ) {
        this.userRepository = userRepository;
        this.otpCodeRepository = otpCodeRepository;
        this.authService = authService;
        this.jwtService = jwtService;
        this.passwordEncoder = passwordEncoder;
        this.rateLimiter = rateLimiter;
        this.emailSender = emailSender;
        this.auditLogService = auditLogService;
    }

    @Transactional
    public OtpChallengeResponse startRecovery(RecoveryStartRequest req, String clientIp) {
        String email = ValidationUtils.normalizeEmail(req.email());
        if (!ValidationUtils.isValidEmail(email)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid Gmail address.");
        }
        if (!rateLimiter.allow("rec:" + clientIp + ":" + email, 6, 60)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many recovery requests. Wait one minute.");
        }
        UserEntity user = userRepository.findByEmailAndLoginType(email, req.loginType()).orElse(null);
        if (user == null) {
            return new OtpChallengeResponse(true, null, ValidationUtils.maskEmail(email),
                    AuthService.OTP_EXPIRY_SECONDS, AuthService.OTP_RESEND_COOLDOWN_SECONDS, emailSender.mode());
        }
        OtpCodeEntity otp = authService.issueOtp(user.getId(), null, user.getEmail(), req.loginType(), OtpPurpose.RECOVERY, user.getDisplayName());
        return new OtpChallengeResponse(true, otp.getId(), ValidationUtils.maskEmail(user.getEmail()),
                AuthService.OTP_EXPIRY_SECONDS, AuthService.OTP_RESEND_COOLDOWN_SECONDS, emailSender.mode());
    }

    @Transactional
    public RecoveryVerifyResponse verifyRecoveryOtp(RecoveryVerifyOtpRequest req) {
        if (req.otpId() == null || req.code() == null || !req.code().matches("\\d{6}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the 6-digit code.");
        }
        OtpCodeEntity otp = otpCodeRepository.findById(req.otpId())
                .filter(o -> o.getPurpose() == OtpPurpose.RECOVERY && o.getUserId() != null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired recovery code."));
        authService.validateAndConsumeOtp(otp, req.code());

        String ticket = jwtService.issueTicket("RECOVERY", otp.getUserId().toString(), Map.of());
        return new RecoveryVerifyResponse(ticket, ValidationUtils.maskEmail(otp.getEmail()));
    }

    @Transactional
    public SimpleMessageResponse changePassword(RecoveryChangePasswordRequest req) {
        UUID userId = parseRecoveryUserId(req.recoveryTicket());
        String weakReason = ValidationUtils.validatePasswordStrength(req.newPassword());
        if (weakReason != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, weakReason);
        }
        UserEntity user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found."));
        user.setPasswordHash(passwordEncoder.encode(req.newPassword()));
        user.setMustChangePassword(false);
        user.setFailedAttempts(0);
        user.setLockedUntil(null);
        user.setTokenVersion(user.getTokenVersion() + 1);
        userRepository.save(user);

        emailSender.send(user.getEmail(), "Security Alert — Password Changed",
                "Your SchoolDesk password was changed. All other active sessions have been signed out.", "SECURITY_PWD_CHANGE");
        auditLogService.recordSystem(LogCategory.LOGIN, user.getEmail(), user.getRole().getCode(),
                "RECOVERY_CHANGE_PASSWORD", "auth", user.getId().toString(), "INFO", "Password reset via recovery; sessions revoked.");
        return new SimpleMessageResponse(true, "Password updated. All other sessions have been signed out.");
    }

    @Transactional
    public OtpChallengeResponse requestNewEmailOtp(RecoveryRequestNewEmailRequest req) {
        UUID userId = parseRecoveryUserId(req.recoveryTicket());
        UserEntity user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found."));
        String newEmail = ValidationUtils.normalizeEmail(req.newEmail());
        if (!ValidationUtils.isValidEmail(newEmail)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid new Gmail address.");
        }
        if (userRepository.findByEmailAndLoginType(newEmail, user.getLoginType()).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "That Gmail address is already registered for this login type.");
        }
        OtpCodeEntity otp = authService.issueOtp(user.getId(), null, newEmail, user.getLoginType(), OtpPurpose.RECOVERY, user.getDisplayName());
        return new OtpChallengeResponse(true, otp.getId(), ValidationUtils.maskEmail(newEmail),
                AuthService.OTP_EXPIRY_SECONDS, AuthService.OTP_RESEND_COOLDOWN_SECONDS, emailSender.mode());
    }

    @Transactional
    public SimpleMessageResponse confirmNewEmail(RecoveryConfirmNewEmailRequest req) {
        UUID userId = parseRecoveryUserId(req.recoveryTicket());
        OtpCodeEntity otp = otpCodeRepository.findById(req.otpId())
                .filter(o -> o.getPurpose() == OtpPurpose.RECOVERY && userId.equals(o.getUserId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired verification session."));
        authService.validateAndConsumeOtp(otp, req.code());

        UserEntity user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found."));
        String oldEmail = user.getEmail();
        String newEmail = otp.getEmail();
        user.setEmail(newEmail);
        user.setTokenVersion(user.getTokenVersion() + 1);
        userRepository.save(user);

        emailSender.send(oldEmail, "Security Alert — Gmail Address Changed",
                "Your SchoolDesk Gmail address was changed to " + ValidationUtils.maskEmail(newEmail)
                        + ". All active sessions have been signed out.", "SECURITY_EMAIL_CHANGE");
        auditLogService.recordSystem(LogCategory.LOGIN, oldEmail, user.getRole().getCode(),
                "RECOVERY_CHANGE_GMAIL", "auth", ValidationUtils.maskEmail(newEmail), "WARN",
                "Gmail changed via recovery; old Gmail alerted and sessions revoked.");
        return new SimpleMessageResponse(true, "Gmail updated. An alert was sent to your previous address.");
    }

    private UUID parseRecoveryUserId(String ticket) {
        try {
            Claims claims = jwtService.parseAndValidate(ticket, "RECOVERY");
            return UUID.fromString(claims.getSubject());
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Recovery session expired. Start again.");
        }
    }
}
