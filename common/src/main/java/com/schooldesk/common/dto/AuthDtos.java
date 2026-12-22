package com.schooldesk.common.dto;

import com.schooldesk.common.domain.AccessGroupCode;
import com.schooldesk.common.domain.InvitationStatus;
import com.schooldesk.common.domain.InvitationTarget;
import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.domain.RoleCode;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class AuthDtos {
    private AuthDtos() {}

    public record UserSession(
            UUID id,
            String email,
            LoginType loginType,
            String displayName,
            RoleCode role,
            List<AccessGroupCode> accessGroups,
            boolean mustChangePassword,
            UUID linkedStaffId,
            UUID linkedStudentId
    ) {}

    public record LoginRequest(LoginType loginType, String email, String password) {}

    public record OtpChallengeResponse(
            boolean otpRequired,
            UUID otpId,
            String maskedEmail,
            int expiresInSeconds,
            int resendAfterSeconds,
            String emailMode
    ) {}

    public record VerifyOtpRequest(UUID otpId, String code) {}

    public record ResendOtpRequest(UUID otpId) {}

    public record AuthTokenResponse(
            String accessToken,
            long expiresInSeconds,
            UserSession user
    ) {}

    public record ChangePasswordRequest(String currentPassword, String newPassword) {}

    public record CreateInvitationRequest(
            InvitationTarget targetType,
            String invitedEmail,
            String displayName,
            UUID studentId,
            String scholarNo,
            List<AccessGroupCode> accessGroups
    ) {}

    public record InvitationResponse(
            UUID id,
            InvitationTarget targetType,
            String invitedEmail,
            String displayName,
            String scholarNo,
            List<AccessGroupCode> accessGroups,
            InvitationStatus status,
            Instant expiresAt,
            Instant createdAt,
            String oneTimeActivationCode
    ) {}

    public record StaffActivationStartRequest(String invitedEmail) {}

    public record StaffActivationVerifyCodeRequest(UUID otpId, String code) {}

    public record StaffActivationSubmitFutureEmailRequest(
            String activationTicket,
            String futureEmail,
            String displayName
    ) {}

    public record StudentParentActivationStartRequest(
            LoginType loginType,
            String scholarNo,
            String activationCode,
            String email
    ) {}

    public record ActivationLinkResponse(
            UUID tokenId,
            String message,
            int expiresInSeconds
    ) {}

    public record ActivationStatusResponse(
            boolean confirmed,
            boolean expired,
            String setupTicket,
            String message
    ) {}

    public record CompleteActivationRequest(
            String setupTicket,
            String password
    ) {}

    public record RecoveryStartRequest(LoginType loginType, String email) {}

    public record RecoveryVerifyOtpRequest(UUID otpId, String code) {}

    public record RecoveryVerifyResponse(
            String recoveryTicket,
            String maskedEmail
    ) {}

    public record RecoveryChangePasswordRequest(
            String recoveryTicket,
            String newPassword
    ) {}

    public record RecoveryRequestNewEmailRequest(
            String recoveryTicket,
            String newEmail
    ) {}

    public record RecoveryConfirmNewEmailRequest(
            String recoveryTicket,
            UUID otpId,
            String code
    ) {}

    public record SimpleMessageResponse(boolean ok, String message) {}

    public record AuditLogEntry(
            UUID id,
            LogCategory category,
            String actorEmail,
            String actorRole,
            String action,
            String module,
            String recordRef,
            String severity,
            String details,
            Instant createdAt
    ) {}
}
